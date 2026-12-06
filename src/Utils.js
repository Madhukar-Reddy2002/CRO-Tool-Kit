/* Formatting, import/export and decision helpers for the A/B Test Analyzer. */

export const formatSigned = (n, digits = 2) => `${n < 0 ? '−' : '+'}${Math.abs(n).toFixed(digits)}`;
export const defaultName = (i) => (i === 0 ? 'Control (A)' : `Variant ${String.fromCharCode(65 + i)}`);

export const CURRENCIES = {
  INR: { symbol: '₹', locale: 'en-IN' },
  USD: { symbol: '$', locale: 'en-US' },
  EUR: { symbol: '€', locale: 'en-IE' },
  GBP: { symbol: '£', locale: 'en-GB' },
};

export function formatMoney(value, currency = 'INR', { signed = false } = {}) {
  const { locale } = CURRENCIES[currency] ?? CURRENCIES.INR;
  const abs = Math.abs(value);
  const compact = abs >= 100000;
  const text = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    notation: compact ? 'compact' : 'standard',
    maximumFractionDigits: compact ? 1 : 0,
  }).format(abs);
  if (!signed) return value < 0 ? `−${text}` : text;
  return `${value < 0 ? '−' : '+'}${text}`;
}

export function endDateLabel(startDate, days) {
  if (!startDate) return null;
  const [y, m, d] = startDate.split('-').map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d + days - 1).toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/* ------------------------------ Share links ------------------------------ */

export function encodeShare(obj) {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  let binary = '';
  bytes.forEach((b) => { binary += String.fromCharCode(b); });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeShare(text) {
  try {
    const padded = text.replace(/-/g, '+').replace(/_/g, '/');
    const binary = atob(padded + '='.repeat((4 - (padded.length % 4)) % 4));
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}

/* --------------------------- Spreadsheet paste --------------------------- */

/**
 * Parses rows copied from Sheets, Excel or an analytics export:
 *   name <tab|comma> visitors <tab|comma> conversions
 * The control goes first. A header row is skipped automatically.
 */
export function parsePasted(text) {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const rows = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    let tokens;
    if (line.includes('\t')) tokens = line.split('\t');
    else {
      const byComma = line.split(/[;,]/);
      tokens = byComma.length >= 3 ? byComma : line.split(/\s+/);
    }
    tokens = tokens.map((t) => t.trim()).filter((t) => t !== '');
    const toNumber = (t) => Number(t.replace(/,/g, ''));
    const conversions = tokens.length >= 2 ? toNumber(tokens[tokens.length - 1]) : NaN;
    const visitors = tokens.length >= 2 ? toNumber(tokens[tokens.length - 2]) : NaN;
    if (!Number.isInteger(visitors) || !Number.isInteger(conversions)) {
      if (index === 0 && rows.length === 0) continue; // header row
      return { error: `Line ${index + 1}: expected a name, then visitors, then conversions.` };
    }
    rows.push({ name: tokens.slice(0, -2).join(' '), visitors, conversions });
  }
  if (rows.length < 2 || rows.length > 5) {
    return { error: 'Paste 2 to 5 rows: the control first, then each variant.' };
  }
  return { rows };
}

/* -------------------------------- Decision -------------------------------- */

export function getDecision({ rows, srm, progress }) {
  const variants = rows.filter((r) => !r.isControl);
  const winners = variants
    .filter((r) => r.status === 'winner')
    .sort((a, b) => (b.uplift ?? -Infinity) - (a.uplift ?? -Infinity));
  const losers = variants.filter((r) => r.status === 'loser');
  const percent = progress === null ? null : Math.round(progress * 100);

  if (srm.hasMismatch) {
    return {
      kind: 'invalid',
      title: 'Check your setup before trusting this',
      detail: 'Visitors are split unevenly beyond what chance explains (a sample ratio mismatch). Fix traffic allocation or tracking, then re-check.',
    };
  }
  if (winners.length) {
    const w = winners[0];
    const up = w.uplift === null ? '' : ` (${formatSigned(w.uplift)}% uplift)`;
    if (progress !== null && progress < 1) {
      return {
        kind: 'caution',
        title: `${w.label} looks like a winner, but it is early`,
        detail: `It is significant${up}, but only ${percent}% of the planned sample is in. Stopping early overstates wins, so run to the planned size before shipping.`,
      };
    }
    return {
      kind: 'ship',
      title: `Ship ${w.label}`,
      detail: `Significant improvement${up} with ${w.confidence.toFixed(1)}% confidence${progress !== null ? ' at the planned sample size' : ''}.`,
    };
  }
  if (losers.length) {
    return {
      kind: 'stop',
      title: `Do not ship ${losers.map((l) => l.label).join(', ')}`,
      detail: 'Significantly worse than control. Keep control or try a new idea.',
    };
  }
  if (progress !== null && progress < 1) {
    return {
      kind: 'keep',
      title: 'Keep running',
      detail: `No significant difference yet, and only ${percent}% of the planned sample is in. Let it reach 100% before calling it.`,
    };
  }
  return {
    kind: 'flat',
    title: 'No significant difference',
    detail: progress !== null
      ? 'The planned sample is in and no variant beat control. Any real effect is smaller than the minimum you planned for.'
      : 'No variant has reached the target confidence. If you have not reached your planned sample size, keep running.',
  };
}

/* ----------------------------- Revenue impact ----------------------------- */

/** Annualised value of each variant's change if shipped to all traffic, with the interval's low and high ends. */
export function revenueImpact(rows, { monthlyVisitors, valuePerConversion }) {
  if (!(monthlyVisitors > 0) || !(valuePerConversion > 0)) return null;
  const control = rows[0];
  const annual = (diffPp) => (diffPp / 100) * monthlyVisitors * valuePerConversion * 12;
  return rows
    .filter((r) => !r.isControl)
    .map((r) => ({
      key: r.key,
      label: r.label,
      status: r.status,
      annual: annual(r.rate - control.rate),
      annualLow: annual(r.ci.lower),
      annualHigh: annual(r.ci.upper),
    }));
}

/* --------------------------------- Exports -------------------------------- */

export function buildSummary({ analysis, decision, revenue, currency }) {
  const s = analysis.settings;
  const lines = [
    `A/B test results — ${s.testType === 'one_tailed' ? 'one' : 'two'}-tailed, ${s.significanceLevel}% target confidence${
      s.corrected ? `, Bonferroni-corrected for ${s.comparisons} comparisons` : ''
    }`,
    `${decision.title}. ${decision.detail}`,
    '',
  ];
  analysis.rows.forEach((row) => {
    let line = `${row.label}: ${row.rate.toFixed(2)}% (${row.conversions}/${row.visitors})`;
    if (!row.isControl) {
      line += `, uplift ${row.uplift === null ? 'n/a' : `${formatSigned(row.uplift)}%`}, confidence ${row.confidence.toFixed(1)}%`;
      line += `, ${s.significanceLevel}% CI ${formatSigned(row.ci.lower)} to ${formatSigned(row.ci.upper)} pp`;
      line += `, P(beats control) ${(row.bayes.probBeatControl * 100).toFixed(1)}%`;
    }
    lines.push(line);
  });
  if (revenue?.length) {
    lines.push('', 'Estimated annual impact if shipped to all traffic:');
    revenue.forEach((r) => {
      lines.push(`${r.label}: ${formatMoney(r.annual, currency, { signed: true })} (range ${formatMoney(r.annualLow, currency, { signed: true })} to ${formatMoney(r.annualHigh, currency, { signed: true })})`);
    });
  }
  return lines.join('\n');
}

export function buildCsv(analysis) {
  const quote = (v) => `"${String(v).replace(/"/g, '""')}"`;
  const head = [
    'Variant', 'Visitors', 'Conversions', 'Conversion rate %', 'Uplift %', 'Confidence %', 'Adjusted p-value',
    'CI lower (pp)', 'CI upper (pp)', 'P(beats control) %', 'P(best) %', 'Expected loss (pp)', 'Significant',
  ];
  const body = analysis.rows.map((row) => {
    if (row.isControl) {
      return [quote(row.label), row.visitors, row.conversions, row.rate.toFixed(4), '', '', '', '', '', '', (row.bayes.probBest * 100).toFixed(2), '', ''];
    }
    return [
      quote(row.label), row.visitors, row.conversions, row.rate.toFixed(4),
      row.uplift === null ? '' : row.uplift.toFixed(4),
      row.confidence.toFixed(4), row.adjustedPValue.toFixed(6),
      row.ci.lower.toFixed(4), row.ci.upper.toFixed(4),
      (row.bayes.probBeatControl * 100).toFixed(2), (row.bayes.probBest * 100).toFixed(2),
      row.bayes.expectedLoss.toFixed(4),
      row.status === 'winner' ? 'Yes' : row.status === 'loser' ? 'Yes (worse)' : 'No',
    ];
  });
  return [head.join(','), ...body.map((line) => line.join(','))].join('\n');
}

export function downloadFile(name, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}