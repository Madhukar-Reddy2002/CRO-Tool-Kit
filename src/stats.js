// stats.js — all statistics for the A/B Test Analyzer. Pure functions, no dependencies.

export const CONFIDENCE_LEVELS = [80, 85, 90, 95, 99];

/* -------------------------------------------------------------------------- */
/* Input parsing                                                              */
/* -------------------------------------------------------------------------- */

/** Whole number, or NaN when empty or not a whole number. */
export function parseWholeNumber(value) {
  if (value === null || value === undefined) return NaN;
  const text = String(value).trim();
  if (text === '') return NaN;
  const n = Number(text);
  return Number.isInteger(n) ? n : NaN;
}

/** Finite number, or NaN when empty or not a number. */
export function parseDecimal(value) {
  if (value === null || value === undefined) return NaN;
  const text = String(value).trim();
  if (text === '') return NaN;
  const n = Number(text);
  return Number.isFinite(n) ? n : NaN;
}

/* -------------------------------------------------------------------------- */
/* Math primitives                                                            */
/* -------------------------------------------------------------------------- */

const LANCZOS = [
  0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
  -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6,
  1.5056327351493116e-7,
];

function lnGamma(z) {
  if (z < 0.5) return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * z))) - lnGamma(1 - z);
  const x0 = z - 1;
  let sum = LANCZOS[0];
  for (let i = 1; i < LANCZOS.length; i += 1) sum += LANCZOS[i] / (x0 + i);
  const t = x0 + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (x0 + 0.5) * Math.log(t) - t + Math.log(sum);
}

/** Regularised upper incomplete gamma function Q(a, x). */
function gammaQ(a, x) {
  if (x <= 0) return 1;
  const lnPrefix = -x + a * Math.log(x) - lnGamma(a);

  if (x < a + 1) {
    let ap = a;
    let sum = 1 / a;
    let term = sum;
    for (let n = 0; n < 500; n += 1) {
      ap += 1;
      term *= x / ap;
      sum += term;
      if (Math.abs(term) < Math.abs(sum) * 1e-15) break;
    }
    return Math.max(0, 1 - sum * Math.exp(lnPrefix));
  }

  const tiny = 1e-300;
  let b = x + 1 - a;
  let c = 1 / tiny;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i < 500; i += 1) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < tiny) d = tiny;
    c = b + an / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    const delta = d * c;
    h *= delta;
    if (Math.abs(delta - 1) < 1e-15) break;
  }
  return Math.exp(lnPrefix) * h;
}

const erfcPositive = (y) => (y === 0 ? 1 : gammaQ(0.5, y * y));

/** Upper tail of the standard normal: P(Z > z). */
export function normalSf(z) {
  if (z >= 0) return 0.5 * erfcPositive(z / Math.SQRT2);
  return 1 - 0.5 * erfcPositive(-z / Math.SQRT2);
}

/** Standard normal CDF: P(Z <= z). */
export function normalCdf(z) {
  return normalSf(-z);
}

const normalPdf = (z) => Math.exp(-0.5 * z * z) / Math.sqrt(2 * Math.PI);

/** Inverse standard normal CDF (Acklam's algorithm + one Halley refinement). */
export function invNormalCdf(p) {
  if (!(p > 0)) return -Infinity;
  if (!(p < 1)) return Infinity;

  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const pLow = 0.02425;

  let x;
  if (p < pLow) {
    const q = Math.sqrt(-2 * Math.log(p));
    x = (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
        ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  } else if (p <= 1 - pLow) {
    const q = p - 0.5;
    const r = q * q;
    x = ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) /
        (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  } else {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    x = -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
         ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }

  const err = normalCdf(x) - p;
  const u = err * Math.sqrt(2 * Math.PI) * Math.exp((x * x) / 2);
  return x - u / (1 + (x * u) / 2);
}

const round2 = (n) => Math.round(n * 100) / 100;

function zFromAlpha(alpha, testType) {
  return invNormalCdf(testType === 'one_tailed' ? 1 - alpha : 1 - alpha / 2);
}

/* -------------------------------------------------------------------------- */
/* Test duration / sample size / power                                        */
/* -------------------------------------------------------------------------- */

function planConstants({ numVariants, confidenceLevel, power, testType, correct = false }) {
  const comparisons = correct ? Math.max(1, numVariants - 1) : 1;
  const alpha = (1 - confidenceLevel / 100) / comparisons;
  const zAlpha = zFromAlpha(alpha, testType);
  const zBeta = invNormalCdf(power / 100);
  return { comparisons, alpha, zAlpha, zBeta, confidenceConstant: 2 * (zAlpha + zBeta) ** 2 };
}

function perVariantSample(constant, baseline, relativeUplift) {
  return Math.ceil((constant * baseline * (1 - baseline)) / (baseline * relativeUplift) ** 2);
}

export function validateDurationInputs({ numVariants, conversionRate, expectedUplift, dailyVisitors }) {
  const errors = [];
  if (!Number.isFinite(dailyVisitors) || dailyVisitors <= 0) {
    errors.push('Daily visitors must be a number greater than 0.');
  }
  const rateOk = Number.isFinite(conversionRate) && conversionRate > 0 && conversionRate < 100;
  if (!rateOk) errors.push('Baseline conversion rate must be greater than 0% and less than 100%.');
  if (!Number.isFinite(expectedUplift) || expectedUplift <= 0) {
    errors.push('Minimum detectable effect must be greater than 0%.');
  } else if (rateOk && conversionRate * (1 + expectedUplift / 100) >= 100) {
    errors.push('The baseline rate plus this uplift would pass 100% conversion. Lower the uplift or the baseline.');
  }
  if (!Number.isInteger(numVariants) || numVariants < 2) {
    errors.push('You need at least 2 variants (control plus one test).');
  }
  return errors;
}

export function calculateTestDuration(params) {
  const { numVariants, conversionRate, expectedUplift, dailyVisitors } = params;
  const baseline = conversionRate / 100;
  const constants = planConstants(params);
  const { zAlpha, zBeta, confidenceConstant, comparisons } = constants;

  const daysFor = (upliftPct) =>
    Math.ceil((perVariantSample(confidenceConstant, baseline, upliftPct / 100) * numVariants) / dailyVisitors);

  const samplesPerVariant = perVariantSample(confidenceConstant, baseline, expectedUplift / 100);
  const samplesNeeded = samplesPerVariant * numVariants;
  const duration = Math.ceil(samplesNeeded / dailyVisitors);

  const seen = new Set();
  const chartData = [0.5, 0.75, 1, 1.25, 1.5, 2, 3]
    .map((m) => round2(Math.min(100, expectedUplift * m)))
    .filter((u) => u > 0 && !seen.has(u) && seen.add(u))
    .map((uplift) => ({ uplift, days: daysFor(uplift) }));

  return {
    duration,
    fullWeeks: Math.max(1, Math.ceil(duration / 7)),
    samplesNeeded,
    samplesPerVariant,
    zAlpha,
    zBeta,
    confidenceConstant,
    comparisons,
    chartData,
  };
}

export function durationByConfidence(params) {
  return CONFIDENCE_LEVELS.map((confidenceLevel) => ({
    confidenceLevel,
    duration: calculateTestDuration({ ...params, confidenceLevel }).duration,
  }));
}

/** Smallest relative uplift (%) detectable if the test runs for `days` days. */
export function detectableUplift({ days, ...params }) {
  const baseline = params.conversionRate / 100;
  const { confidenceConstant } = planConstants(params);
  const perVariant = (days * params.dailyVisitors) / params.numVariants;
  const absoluteEffect = Math.sqrt((confidenceConstant * baseline * (1 - baseline)) / perVariant);
  return (absoluteEffect / baseline) * 100;
}

/** Statistical power (0–1) of a test with `perVariant` visitors per group. */
export function powerForSample({ perVariant, baseline, relativeUplift, confidenceLevel, testType, comparisons = 1 }) {
  const alpha = (1 - confidenceLevel / 100) / comparisons;
  const zAlpha = zFromAlpha(alpha, testType);
  const delta = baseline * relativeUplift;
  const zBeta = (delta * Math.sqrt(perVariant)) / Math.sqrt(2 * baseline * (1 - baseline)) - zAlpha;
  return normalCdf(zBeta);
}

/** Power (%) by day of the test, for the planner's power curve. */
export function powerCurve(params, { maxDays, extraDays = [], points = 40 }) {
  const baseline = params.conversionRate / 100;
  const comparisons = params.correct ? Math.max(1, params.numVariants - 1) : 1;
  const step = Math.max(1, Math.ceil(maxDays / points));
  const days = new Set(extraDays);
  for (let d = step; d <= maxDays; d += step) days.add(d);
  days.add(0);
  return [...days]
    .sort((a, b) => a - b)
    .map((day) => ({
      day,
      power:
        day === 0
          ? 0
          : powerForSample({
              perVariant: (day * params.dailyVisitors) / params.numVariants,
              baseline,
              relativeUplift: params.expectedUplift / 100,
              confidenceLevel: params.confidenceLevel,
              testType: params.testType,
              comparisons,
            }) * 100,
    }));
}

/* -------------------------------------------------------------------------- */
/* Significance testing                                                       */
/* -------------------------------------------------------------------------- */

export function validateTestData(groups) {
  const errors = [];
  groups.forEach(({ label, visitors, conversions }) => {
    const visitorsOk = Number.isInteger(visitors) && visitors >= 1;
    const conversionsOk = Number.isInteger(conversions) && conversions >= 0;
    if (!visitorsOk) errors.push(`${label}: visitors must be a whole number of at least 1.`);
    if (!conversionsOk) errors.push(`${label}: conversions must be a whole number of 0 or more.`);
    if (visitorsOk && conversionsOk && conversions > visitors) {
      errors.push(`${label}: conversions cannot be higher than visitors.`);
    }
  });
  return errors;
}

export function sampleWarnings(groups) {
  return groups
    .filter((g) => g.conversions < 5 || g.visitors - g.conversions < 5)
    .map((g) => `${g.label} has fewer than 5 conversions or non-conversions, so the z-test approximation may be unreliable.`);
}

export function familyWiseErrorRate(confidenceLevel, comparisons) {
  return 1 - (confidenceLevel / 100) ** comparisons;
}

/** Pooled two-proportion z-test of variant B against control A (optional Bonferroni via `comparisons`). */
export function calculateSignificance({
  convA, nA, convB, nB,
  testType = 'one_tailed',
  confidenceLevel = 95,
  comparisons = 1,
}) {
  const rateA = convA / nA;
  const rateB = convB / nB;
  const pooled = (convA + convB) / (nA + nB);
  const pooledSe = Math.sqrt(pooled * (1 - pooled) * (1 / nA + 1 / nB));
  const z = pooledSe > 0 ? (rateB - rateA) / pooledSe : 0;

  const pValue = testType === 'one_tailed' ? normalSf(z) : Math.min(1, 2 * normalSf(Math.abs(z)));
  const adjustedPValue = Math.min(1, pValue * comparisons);
  const alpha = 1 - confidenceLevel / 100;
  const isSignificant = adjustedPValue < alpha;

  const unpooledSe = Math.sqrt((rateA * (1 - rateA)) / nA + (rateB * (1 - rateB)) / nB);
  const zCritical = invNormalCdf(1 - alpha / comparisons / 2);
  const diffPp = (rateB - rateA) * 100;
  const halfWidth = zCritical * unpooledSe * 100;

  return {
    variantRate: rateB * 100,
    controlRate: rateA * 100,
    uplift: rateA === 0 ? null : ((rateB - rateA) / rateA) * 100,
    z,
    pValue,
    adjustedPValue,
    confidence: (1 - adjustedPValue) * 100,
    isSignificant,
    isWinner: isSignificant && rateB > rateA,
    isLoser: isSignificant && rateB < rateA,
    ci: { lower: diffPp - halfWidth, upper: diffPp + halfWidth },
  };
}

/** Fewest conversions the variant needs to be significant, or null if impossible. */
export function requiredConversions({ convA, nA, nB, confidenceLevel, testType, comparisons = 1 }) {
  const significantAt = (convB) =>
    calculateSignificance({ convA, nA, convB, nB, testType, confidenceLevel, comparisons }).isSignificant;

  if (!significantAt(nB)) return null;
  let low = 0;
  let high = nB;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (significantAt(mid)) high = mid;
    else low = mid + 1;
  }
  return low;
}

/**
 * Visitors per group needed for today's observed rates to reach significance with the given power.
 * Returns null when there is no observed difference in a testable direction.
 */
export function projectedVisitorsPerVariant({ convA, nA, convB, nB, confidenceLevel, power, testType, comparisons = 1 }) {
  const rateA = convA / nA;
  const rateB = convB / nB;
  const diff = rateB - rateA;
  if (diff === 0) return null;
  if (testType === 'one_tailed' && diff < 0) return null;
  const alpha = (1 - confidenceLevel / 100) / comparisons;
  const zAlpha = zFromAlpha(alpha, testType);
  const zBeta = invNormalCdf(power / 100);
  return Math.ceil(((zAlpha + zBeta) ** 2 * (rateA * (1 - rateA) + rateB * (1 - rateB))) / diff ** 2);
}

/** Wilson score interval for a single conversion rate, in percent. */
export function wilsonInterval(conversions, visitors, confidenceLevel = 95) {
  const z = invNormalCdf(1 - (1 - confidenceLevel / 100) / 2);
  const p = conversions / visitors;
  const denominator = 1 + (z * z) / visitors;
  const center = (p + (z * z) / (2 * visitors)) / denominator;
  const half = (z * Math.sqrt((p * (1 - p)) / visitors + (z * z) / (4 * visitors * visitors))) / denominator;
  return { lower: (center - half) * 100, upper: (center + half) * 100 };
}

/** Sample ratio mismatch: chi-square test that visitors were split evenly (alert at p < 0.001). */
export function sampleRatioCheck(visitorCounts) {
  const k = visitorCounts.length;
  const total = visitorCounts.reduce((sum, n) => sum + n, 0);
  if (k < 2 || total === 0) return { hasMismatch: false, pValue: 1, chiSquare: 0 };
  const expected = total / k;
  const chiSquare = visitorCounts.reduce((sum, n) => sum + (n - expected) ** 2 / expected, 0);
  const pValue = gammaQ((k - 1) / 2, chiSquare / 2);
  return { hasMismatch: pValue < 0.001, pValue, chiSquare };
}

/* -------------------------------------------------------------------------- */
/* Bayesian summary                                                           */
/* -------------------------------------------------------------------------- */

function mulberry32(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Flat-prior posteriors summarised with a normal approximation. groups[0] is the control.
 * Per group: probBest (seeded Monte Carlo), probBeatControl, expectedLoss (pp, null for control).
 */
export function bayesianSummary(groups, { draws = 20000, seed = 20240601 } = {}) {
  const posteriors = groups.map(({ conversions, visitors }) => {
    const a = 1 + conversions;
    const b = 1 + visitors - conversions;
    return { mean: a / (a + b), sd: Math.sqrt((a * b) / ((a + b) ** 2 * (a + b + 1))) };
  });

  const random = mulberry32(seed);
  let spare = null;
  const gaussian = () => {
    if (spare !== null) {
      const value = spare;
      spare = null;
      return value;
    }
    let u = 0;
    while (u === 0) u = random();
    const v = random();
    const radius = Math.sqrt(-2 * Math.log(u));
    spare = radius * Math.sin(2 * Math.PI * v);
    return radius * Math.cos(2 * Math.PI * v);
  };

  const wins = new Array(groups.length).fill(0);
  for (let draw = 0; draw < draws; draw += 1) {
    let bestValue = -Infinity;
    let bestIndex = 0;
    for (let i = 0; i < posteriors.length; i += 1) {
      const value = posteriors[i].mean + posteriors[i].sd * gaussian();
      if (value > bestValue) {
        bestValue = value;
        bestIndex = i;
      }
    }
    wins[bestIndex] += 1;
  }

  return posteriors.map((posterior, i) => {
    const probBest = wins[i] / draws;
    if (i === 0) return { probBest, probBeatControl: null, expectedLoss: null };
    const mu = posterior.mean - posteriors[0].mean;
    const sigma = Math.sqrt(posterior.sd ** 2 + posteriors[0].sd ** 2);
    const ratio = mu / sigma;
    const loss = sigma * normalPdf(ratio) - mu * normalSf(ratio);
    return { probBest, probBeatControl: normalCdf(ratio), expectedLoss: Math.max(0, loss) * 100 };
  });
}