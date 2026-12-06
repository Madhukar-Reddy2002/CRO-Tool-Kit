import { useEffect, useMemo, useState } from 'react';
import {
  AreaChart,
  Area,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  ReferenceDot,
  ReferenceLine,
} from 'recharts';
import {
  CONFIDENCE_LEVELS,
  calculateTestDuration,
  durationByConfidence,
  detectableUplift,
  powerCurve,
  validateDurationInputs,
  calculateSignificance,
  requiredConversions,
  projectedVisitorsPerVariant,
  sampleRatioCheck,
  sampleWarnings,
  validateTestData,
  bayesianSummary,
  wilsonInterval,
  familyWiseErrorRate,
  parseWholeNumber,
  parseDecimal,
} from './stats';
import { useToasts } from './Hooks.js';
import {
  AnimatedNumber,
  Banner,
  CheckField,
  Details,
  ForestPlot,
  Formula,
  InputField,
  Panel,
  ProbBar,
  ProgressBar,
  Segmented,
  SliderInput,
  Stat,
  Stepper,
  STATUS_COLORS,
  Toasts,
  WeekTimeline,
  primaryBtn,
  secondaryBtn,
  inputCls,
  labelCls,
} from './Ui';
import {
  CURRENCIES,
  buildCsv,
  buildSummary,
  decodeShare,
  defaultName,
  downloadFile,
  encodeShare,
  endDateLabel,
  formatMoney,
  formatSigned,
  getDecision,
  parsePasted,
  revenueImpact,
} from './Utils.js';

/* -------------------------------------------------------------------------- */
/* Constants                                                                  */
/* -------------------------------------------------------------------------- */

const MIN_VARIANTS = 2;
const MAX_VARIANTS = 5;
const STORAGE_KEY = 'ab-test-analyzer:v3';
const SAVED_KEY = 'ab-test-analyzer:saved';
const WEEK_OPTIONS = [1, 2, 3, 4, 6, 8];
const PROJECTION_POWER = 80;
const DEFAULT_VARIANT = { visitors: '1000', conversions: '150' };

const DEFAULTS = {
  tab: 'plan',
  numVariants: 2,
  conversionRate: '15',
  expectedUplift: '10',
  dailyVisitors: '350',
  confidenceLevel: 80,
  power: 80,
  testType: 'one_tailed',
  correctPlan: false,
  startDate: '',
  significanceLevel: 95,
  useBonferroni: false,
  controlData: { visitors: '1000', conversions: '150' },
  variantData: [
    { visitors: '1000', conversions: '180' },
    { visitors: '1000', conversions: '165' },
    { visitors: '1000', conversions: '155' },
    { ...DEFAULT_VARIANT },
  ],
  names: ['', '', '', '', ''],
  monthlyVisitors: '100000',
  valuePerConversion: '2000',
  currency: 'INR',
};

const SAMPLE = {
  numVariants: 3,
  testType: 'two_tailed',
  significanceLevel: 95,
  controlData: { visitors: '12000', conversions: '480' },
  variantData: [
    { visitors: '12040', conversions: '562' },
    { visitors: '11960', conversions: '471' },
    { ...DEFAULT_VARIANT },
    { ...DEFAULT_VARIANT },
  ],
  names: ['Current page', 'Short form', 'Trust badges', '', ''],
};

const PRESETS = [
  { label: 'E-commerce', rate: '2.5', uplift: '10' },
  { label: 'Lead generation', rate: '8', uplift: '15' },
  { label: 'SaaS sign-up', rate: '12', uplift: '12' },
  { label: 'Financial services lead', rate: '4', uplift: '15' },
];

const TEST_TYPE_OPTIONS = (withIds) => [
  { value: 'one_tailed', label: 'One-tailed', id: withIds ? 'one-tailed-test' : undefined },
  { value: 'two_tailed', label: 'Two-tailed', id: withIds ? 'twotailed-test' : undefined },
];
const levelOptions = (prefix) =>
  CONFIDENCE_LEVELS.map((level) => ({ value: level, label: `${level}%`, id: `${prefix}-${level}` }));

const DECISION_STYLE = {
  ship: { tone: 'success', icon: '✓' },
  caution: { tone: 'warn', icon: '!' },
  stop: { tone: 'danger', icon: '✕' },
  keep: { tone: 'neutral', icon: '…' },
  flat: { tone: 'neutral', icon: '=' },
  invalid: { tone: 'danger', icon: '!' },
};
const DECISION_TONE_CLS = {
  success: 'border-emerald-300 bg-emerald-50 text-emerald-900',
  warn: 'border-amber-300 bg-amber-50 text-amber-900',
  danger: 'border-rose-300 bg-rose-50 text-rose-900',
  neutral: 'border-slate-300 bg-white text-slate-900',
};
const DECISION_ICON_CLS = {
  success: 'bg-emerald-600',
  warn: 'bg-amber-500',
  danger: 'bg-rose-600',
  neutral: 'bg-slate-500',
};

const nameOf = (names, i) => names[i]?.trim() || defaultName(i);

/* -------------------------------------------------------------------------- */
/* State helpers                                                              */
/* -------------------------------------------------------------------------- */

function normalize(saved) {
  const merged = { ...DEFAULTS, ...saved };
  merged.tab = merged.tab === 'analyze' ? 'analyze' : 'plan';
  merged.numVariants = Math.min(MAX_VARIANTS, Math.max(MIN_VARIANTS, parseInt(merged.numVariants, 10) || 2));
  merged.testType = merged.testType === 'two_tailed' ? 'two_tailed' : 'one_tailed';
  ['confidenceLevel', 'power', 'significanceLevel'].forEach((key) => {
    if (!CONFIDENCE_LEVELS.includes(merged[key])) merged[key] = DEFAULTS[key];
  });
  if (!CURRENCIES[merged.currency]) merged.currency = 'INR';
  const variants = Array.isArray(merged.variantData) ? merged.variantData.slice(0, MAX_VARIANTS - 1) : [];
  while (variants.length < MAX_VARIANTS - 1) variants.push({ ...DEFAULT_VARIANT });
  merged.variantData = variants;
  merged.names = Array.from({ length: MAX_VARIANTS }, (_, i) => String(merged.names?.[i] ?? ''));
  return merged;
}

function loadInitial() {
  try {
    const hash = window.location.hash;
    if (hash.startsWith('#s=')) {
      const shared = decodeShare(hash.slice(3));
      if (shared) return normalize(shared);
    }
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return normalize(raw ? JSON.parse(raw) : {});
  } catch {
    return normalize({});
  }
}

function loadSavedTests() {
  try {
    const list = JSON.parse(window.localStorage.getItem(SAVED_KEY) || '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/* -------------------------------------------------------------------------- */
/* Small components that belong to this screen                                */
/* -------------------------------------------------------------------------- */

function DecisionCard({ decision }) {
  const style = DECISION_STYLE[decision.kind];
  return (
    <div className={`flex items-start gap-4 rounded-lg border p-5 ${DECISION_TONE_CLS[style.tone]}`}>
      <span
        key={decision.kind}
        aria-hidden="true"
        className={`animate-pop flex h-10 w-10 flex-none items-center justify-center rounded-full text-lg font-bold text-white ${DECISION_ICON_CLS[style.tone]}`}
      >
        {style.icon}
      </span>
      <div>
        <p className="font-display text-xl font-semibold">{decision.title}</p>
        <p className="mt-1 max-w-prose text-sm leading-relaxed">{decision.detail}</p>
      </div>
    </div>
  );
}

function VariantDetail({ row, settings, minVisitors, dailyVisitors }) {
  const { testType, significanceLevel: level } = settings;
  const trailing = row.status === 'none' && row.uplift !== null && row.uplift < 0;
  const extraVisitors = row.projectedVisitors === null ? null : Math.max(0, row.projectedVisitors - minVisitors);
  const extraDays = extraVisitors !== null && dailyVisitors > 0 ? Math.ceil((extraVisitors * settings.groupCount) / dailyVisitors) : null;

  let message;
  if (row.status === 'winner') message = `Significant improvement with ${row.confidence.toFixed(2)}% confidence (target ${level}%).`;
  else if (row.status === 'loser') message = `Significant decline versus control with ${row.confidence.toFixed(2)}% confidence (target ${level}%).`;
  else if (trailing && testType === 'one_tailed') message = 'Converting below control. A one-tailed test can only confirm improvements; switch to two-tailed to test whether it is significantly worse.';
  else if (trailing) message = 'Converting below control, but the difference is not statistically significant yet.';
  else message = `Not enough evidence yet for a statistically significant ${testType === 'one_tailed' ? 'improvement' : 'difference'}.`;

  return (
    <Details summary={<span>{row.label} <span className="font-normal text-slate-500">· {row.status === 'winner' ? 'winner' : row.status === 'loser' ? 'worse' : 'not significant'}</span></span>}>
      <p>{message}</p>
      <dl className="num grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ['p-value', row.adjustedPValue < 0.0001 ? '< 0.0001' : row.adjustedPValue.toFixed(4)],
          ['P(best)', `${(row.bayes.probBest * 100).toFixed(1)}%`],
          ['Expected loss', `${row.bayes.expectedLoss.toFixed(3)} pp`],
          [`${level}% interval`, `${formatSigned(row.ci.lower)} to ${formatSigned(row.ci.upper)} pp`],
        ].map(([term, value]) => (
          <div key={term} className="rounded-md border border-slate-200 bg-white p-3">
            <dt className="text-xs text-slate-500">{term}</dt>
            <dd className="mt-0.5 text-sm font-semibold text-slate-900">{value}</dd>
          </div>
        ))}
      </dl>

      {row.status === 'none' && !trailing && row.moreConversionsNeeded !== null && (
        <p>At its current visitor count it needs about {row.moreConversionsNeeded.toLocaleString()} more conversions to reach {level}% confidence.</p>
      )}
      {row.status === 'none' && extraVisitors !== null && (
        <p>
          If today's rates hold, you would need about {row.projectedVisitors.toLocaleString()} visitors per variant for a {PROJECTION_POWER}%-power result
          {extraVisitors > 0 ? `: roughly ${extraVisitors.toLocaleString()} more each${extraDays ? `, or about ${extraDays} more days at ${dailyVisitors.toLocaleString()} visitors a day` : ''}.` : ', which you already have.'}
        </p>
      )}

      <div>
        <p className="mb-2 font-semibold text-slate-800">Conversions needed at each confidence level</p>
        <table className="num w-full text-sm">
          <thead className="text-left text-slate-600">
            <tr>
              <th className="py-1.5 pr-4 font-medium">Confidence</th>
              <th className="py-1.5 pr-4 font-medium">Required</th>
              <th className="py-1.5 font-medium">Current</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {row.requiredTable.map((r) => (
              <tr key={r.level} className={r.conversions !== null && row.conversions >= r.conversions ? 'text-emerald-800' : ''}>
                <td className="py-1.5 pr-4">{r.level}%</td>
                <td className="py-1.5 pr-4">{r.conversions === null ? 'Not reachable' : r.conversions.toLocaleString()}</td>
                <td className="py-1.5">{row.conversions.toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Details>
  );
}

/* -------------------------------------------------------------------------- */
/* Main component                                                             */
/* -------------------------------------------------------------------------- */

export default function ABTestAnalyzer() {
  const [form, setForm] = useState(loadInitial);
  const [savedTests, setSavedTests] = useState(loadSavedTests);
  const [pasteText, setPasteText] = useState('');
  const [pasteError, setPasteError] = useState('');
  const { toasts, push } = useToasts();

  // Inputs and saved tests are kept in this browser.
  useEffect(() => {
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(form)); } catch { /* storage unavailable */ }
  }, [form]);
  useEffect(() => {
    try { window.localStorage.setItem(SAVED_KEY, JSON.stringify(savedTests)); } catch { /* storage unavailable */ }
  }, [savedTests]);

  // Alt+1 and Alt+2 switch tabs.
  useEffect(() => {
    const onKey = (e) => {
      if (!e.altKey) return;
      if (e.code === 'Digit1') { e.preventDefault(); setForm((f) => ({ ...f, tab: 'plan' })); }
      if (e.code === 'Digit2') { e.preventDefault(); setForm((f) => ({ ...f, tab: 'analyze' })); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));
  const comparisonCount = form.numVariants - 1;

  const handleVariantCountChange = (value) => {
    const parsed = parseInt(value, 10);
    if (Number.isNaN(parsed)) return;
    set('numVariants', Math.min(MAX_VARIANTS, Math.max(MIN_VARIANTS, parsed)));
  };
  const updateControl = (field, value) => setForm((f) => ({ ...f, controlData: { ...f.controlData, [field]: value } }));
  const updateVariant = (i, field, value) =>
    setForm((f) => ({ ...f, variantData: f.variantData.map((v, idx) => (idx === i ? { ...v, [field]: value } : v)) }));
  const updateName = (i, value) => setForm((f) => ({ ...f, names: f.names.map((n, idx) => (idx === i ? value : n)) }));

  /* ------------------------------- Planner ------------------------------- */

  const plan = useMemo(() => {
    const params = {
      numVariants: form.numVariants,
      conversionRate: parseDecimal(form.conversionRate),
      expectedUplift: parseDecimal(form.expectedUplift),
      dailyVisitors: parseDecimal(form.dailyVisitors),
      confidenceLevel: form.confidenceLevel,
      power: form.power,
      testType: form.testType,
      correct: form.correctPlan && form.numVariants > 2,
    };
    const errors = validateDurationInputs(params);
    if (errors.length) return { valid: false, errors, params };

    const base = calculateTestDuration(params);
    const maxDays = Math.min(365, Math.max(14, Math.ceil(base.duration * 1.8)));
    return {
      valid: true,
      errors: [],
      params,
      ...base,
      maxDays,
      confidenceData: durationByConfidence(params),
      detectable: WEEK_OPTIONS.map((weeks) => ({ weeks, uplift: detectableUplift({ ...params, days: weeks * 7 }) })),
      powerData: powerCurve(params, { maxDays, extraDays: [base.duration] }),
    };
  }, [form.numVariants, form.conversionRate, form.expectedUplift, form.dailyVisitors, form.confidenceLevel, form.power, form.testType, form.correctPlan]);

  const dailyNumber = parseDecimal(form.dailyVisitors);
  const baselineNumber = parseDecimal(form.conversionRate);
  const upliftNumber = parseDecimal(form.expectedUplift);

  /* ------------------------------ Significance ----------------------------- */

  const analysis = useMemo(() => {
    const count = form.numVariants - 1;
    const groups = [
      { label: nameOf(form.names, 0), visitors: parseWholeNumber(form.controlData.visitors), conversions: parseWholeNumber(form.controlData.conversions) },
      ...Array.from({ length: count }, (_, i) => ({
        label: nameOf(form.names, i + 1),
        visitors: parseWholeNumber(form.variantData[i]?.visitors),
        conversions: parseWholeNumber(form.variantData[i]?.conversions),
      })),
    ];

    const errors = validateTestData(groups);
    if (errors.length) return { valid: false, errors };

    const [control, ...variants] = groups;
    const level = form.significanceLevel;
    const corrected = form.useBonferroni && variants.length > 1;
    const correction = corrected ? variants.length : 1;
    const bayes = bayesianSummary(groups);
    const rateOf = (g) => (g.conversions / g.visitors) * 100;

    const rows = [
      {
        key: 'control',
        isControl: true,
        label: control.label,
        visitors: control.visitors,
        conversions: control.conversions,
        rate: rateOf(control),
        rateCi: wilsonInterval(control.conversions, control.visitors, level),
        bayes: bayes[0],
      },
      ...variants.map((group, i) => {
        const stats = calculateSignificance({
          convA: control.conversions, nA: control.visitors, convB: group.conversions, nB: group.visitors,
          testType: form.testType, confidenceLevel: level, comparisons: correction,
        });
        const requiredTable = CONFIDENCE_LEVELS.map((lvl) => ({
          level: lvl,
          conversions: requiredConversions({
            convA: control.conversions, nA: control.visitors, nB: group.visitors,
            confidenceLevel: lvl, testType: form.testType, comparisons: correction,
          }),
        }));
        const target = requiredTable.find((r) => r.level === level)?.conversions;
        return {
          key: `variant-${i}`,
          isControl: false,
          label: group.label,
          visitors: group.visitors,
          conversions: group.conversions,
          rate: stats.variantRate,
          rateCi: wilsonInterval(group.conversions, group.visitors, level),
          uplift: stats.uplift,
          confidence: stats.confidence,
          adjustedPValue: stats.adjustedPValue,
          status: stats.isWinner ? 'winner' : stats.isLoser ? 'loser' : 'none',
          ci: stats.ci,
          bayes: bayes[i + 1],
          requiredTable,
          moreConversionsNeeded: target === null || target === undefined ? null : Math.max(0, target - group.conversions),
          projectedVisitors: projectedVisitorsPerVariant({
            convA: control.conversions, nA: control.visitors, convB: group.conversions, nB: group.visitors,
            confidenceLevel: level, power: PROJECTION_POWER, testType: form.testType, comparisons: correction,
          }),
        };
      }),
    ];

    return {
      valid: true,
      errors: [],
      rows,
      srm: sampleRatioCheck(groups.map((g) => g.visitors)),
      warnings: sampleWarnings(groups),
      minVisitors: Math.min(...groups.map((g) => g.visitors)),
      settings: { testType: form.testType, significanceLevel: level, comparisons: variants.length, corrected, groupCount: groups.length },
    };
  }, [form.numVariants, form.testType, form.significanceLevel, form.useBonferroni, form.controlData, form.variantData, form.names]);

  // Link the two tabs: how much of the planned sample has the test collected?
  const progress = analysis.valid && plan.valid ? analysis.minVisitors / plan.samplesPerVariant : null;
  const decision = analysis.valid ? getDecision({ rows: analysis.rows, srm: analysis.srm, progress }) : null;
  const revenue = analysis.valid
    ? revenueImpact(analysis.rows, {
        monthlyVisitors: parseDecimal(form.monthlyVisitors),
        valuePerConversion: parseDecimal(form.valuePerConversion),
      })
    : null;
  const bestRevenue = revenue?.length
    ? [...revenue].filter((r) => r.status !== 'loser').sort((a, b) => b.annual - a.annual)[0] ?? null
    : null;

  const fieldInvalid = (i, field) => {
    const data = i === 0 ? form.controlData : form.variantData[i - 1];
    const n = parseWholeNumber(data?.[field]);
    if (Number.isNaN(n)) return true;
    if (field === 'visitors') return n < 1;
    const visitors = parseWholeNumber(data?.visitors);
    return n < 0 || (!Number.isNaN(visitors) && n > visitors);
  };

  /* -------------------------------- Actions -------------------------------- */

  const loadSample = () => {
    setForm((f) => normalize({ ...f, ...SAMPLE, tab: 'analyze' }));
    push('Sample data loaded');
  };
  const resetAll = () => {
    if (!window.confirm('Reset every input?')) return;
    setForm(normalize({}));
    push('Reset to defaults');
  };
  const copyShareLink = async () => {
    const url = `${window.location.origin}${window.location.pathname}#s=${encodeShare(form)}`;
    try {
      await navigator.clipboard.writeText(url);
      push('Share link copied');
    } catch {
      window.prompt('Copy this link:', url);
    }
  };
  const copySummary = async () => {
    const text = buildSummary({ analysis, decision, revenue, currency: form.currency });
    try {
      await navigator.clipboard.writeText(text);
      push('Summary copied');
    } catch {
      window.prompt('Copy this summary:', text);
    }
  };
  const importPasted = () => {
    const { rows, error } = parsePasted(pasteText);
    if (error) { setPasteError(error); return; }
    setPasteError('');
    setForm((f) => {
      const [control, ...variants] = rows;
      const variantData = [...f.variantData];
      variants.forEach((v, i) => { variantData[i] = { visitors: String(v.visitors), conversions: String(v.conversions) }; });
      const names = [...f.names];
      rows.forEach((r, i) => { names[i] = r.name; });
      return { ...f, numVariants: rows.length, controlData: { visitors: String(control.visitors), conversions: String(control.conversions) }, variantData, names };
    });
    setPasteText('');
    push(`Imported ${rows.length} groups`);
  };
  const saveCurrent = () => {
    const name = window.prompt('Name this test', `Test ${new Date().toLocaleDateString()}`);
    if (!name || !name.trim()) return;
    const entry = { id: Date.now().toString(36), name: name.trim().slice(0, 60), savedAt: Date.now(), data: form };
    setSavedTests((list) => [entry, ...list].slice(0, 20));
    push('Test saved in this browser');
  };
  const loadSaved = (entry) => {
    setForm(normalize({ ...entry.data, tab: 'analyze' }));
    push(`Loaded “${entry.name}”`);
  };
  const deleteSaved = (id) => setSavedTests((list) => list.filter((e) => e.id !== id));

  /* -------------------------------- Render -------------------------------- */

  const tabs = [
    { id: 'plan', label: 'Test Duration Calculator', hint: 'Alt+1' },
    { id: 'analyze', label: 'Significance Calculator', hint: 'Alt+2' },
  ];
  const axisProps = { stroke: '#64748b', tickLine: false, axisLine: { stroke: '#cbd5e1' } };

  return (
    <div className="ab-app min-h-screen bg-slate-50 text-slate-900">
      <div className="mx-auto max-w-6xl px-4 py-8 md:py-12">
        {/* Header */}
        <header className="flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
          <div>
            <h1 className="font-display text-3xl font-semibold md:text-4xl">A/B test analyzer</h1>
            <p className="mt-2 max-w-prose text-slate-600">
              Plan a test, check the result, and see what it is worth. Everything updates as you type.
            </p>
          </div>
          <div className="no-print flex flex-wrap gap-2">
            <button type="button" onClick={loadSample} className={secondaryBtn}>Load sample data</button>
            <button type="button" onClick={copyShareLink} className={secondaryBtn}>Copy share link</button>
            <button type="button" onClick={resetAll} className={secondaryBtn}>Reset all</button>
          </div>
        </header>

        {/* Tabs */}
        <div role="tablist" aria-label="Calculators" className="no-print relative mt-8 grid max-w-xl grid-cols-2 border-b border-slate-200">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`tab-${tab.id}`}
              title={tab.hint}
              aria-selected={form.tab === tab.id}
              aria-controls={`panel-${tab.id}`}
              onClick={() => set('tab', tab.id)}
              className={`cursor-pointer pb-3 text-sm font-semibold transition-colors sm:text-base ${form.tab === tab.id ? 'text-teal-800' : 'text-slate-500 hover:text-slate-800'}`}
            >
              {tab.label}
            </button>
          ))}
          <span
            aria-hidden="true"
            className="absolute -bottom-px left-0 h-0.5 w-1/2 bg-teal-700 transition-transform duration-300 ease-out"
            style={{ transform: form.tab === 'plan' ? 'translateX(0)' : 'translateX(100%)' }}
          />
        </div>

        {/* ============================== PLANNER ============================== */}
        {form.tab === 'plan' && (
          <div key="plan" role="tabpanel" id="panel-plan" aria-labelledby="tab-plan" className="animate-rise mt-8">
            <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
              {/* Inputs */}
              <div className="space-y-6">
                <Panel title="Test parameters" description="Drag the sliders or type exact values. The result updates instantly.">
                  <div className="space-y-6">
                    <div>
                      <p className={`${labelCls} mb-2`}>Start from a typical test</p>
                      <div className="flex flex-wrap gap-2">
                        {PRESETS.map((preset) => {
                          const active = form.conversionRate === preset.rate && form.expectedUplift === preset.uplift;
                          return (
                            <button
                              key={preset.label}
                              type="button"
                              aria-pressed={active}
                              onClick={() => setForm((f) => ({ ...f, conversionRate: preset.rate, expectedUplift: preset.uplift }))}
                              className={`cursor-pointer rounded-full border px-3 py-1.5 text-sm font-medium transition active:scale-95 ${active ? 'border-teal-700 bg-teal-50 text-teal-800' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'}`}
                            >
                              {preset.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <SliderInput
                      id="input-daily-visitors" label="Daily visitors (all variants)" min={50} max={20000} step={50}
                      value={form.dailyVisitors} onChange={(v) => set('dailyVisitors', v)} invalid={!(dailyNumber > 0)}
                      info="Average visitors per day who enter the test, added up across control and every variant."
                    />
                    <SliderInput
                      id="input-cvr" label="Baseline conversion rate" unit="%" min={0.5} max={60} step={0.1}
                      value={form.conversionRate} onChange={(v) => set('conversionRate', v)} invalid={!(baselineNumber > 0 && baselineNumber < 100)}
                      info="How often visitors convert today, on the page you are testing against."
                    />
                    <SliderInput
                      id="input-expected-uplift" label="Minimum detectable effect" unit="%" min={1} max={60} step={0.5}
                      value={form.expectedUplift} onChange={(v) => set('expectedUplift', v)} invalid={!(upliftNumber > 0)}
                      info="The smallest relative improvement worth detecting. 10% on a 15% baseline means 15% to 16.5%. Smaller effects need far more traffic."
                    />

                    <div>
                      <span className={`${labelCls} mb-1.5 block`}>Number of variants (including control)</span>
                      <Stepper value={form.numVariants} min={MIN_VARIANTS} max={MAX_VARIANTS} onChange={handleVariantCountChange} inputId="input-variants-count" minusId="input-minus" plusId="plus-button" />
                    </div>

                    {form.numVariants > 2 && (
                      <CheckField
                        id="input-plan-bonferroni" label="Plan for multiple-comparison correction (Bonferroni)"
                        hint="Needs more traffic, but matches how you will analyze a test with several variants."
                        checked={form.correctPlan} onChange={(v) => set('correctPlan', v)}
                      />
                    )}

                    <InputField id="input-start-date" type="date" label="Planned start date (optional)" hint="Adds end dates to the result." value={form.startDate} onChange={(v) => set('startDate', v)} />
                  </div>
                </Panel>

                <Panel title="Statistical settings">
                  <div className="space-y-5">
                    <Segmented
                      id="testtype" label="Test type" options={TEST_TYPE_OPTIONS(true)} value={form.testType} onChange={(v) => set('testType', v)}
                      info="One-tailed only looks for improvements and needs less traffic. Two-tailed also catches a variant that is worse."
                    />
                    <Segmented
                      id="input-confidence" label="Confidence level" options={levelOptions('input-confidence')} value={form.confidenceLevel} onChange={(v) => set('confidenceLevel', v)}
                      info="How sure you want to be before calling a winner. Higher confidence means fewer false alarms and a longer test."
                    />
                    <Segmented
                      id="input-stat-power" label="Statistical power" options={levelOptions('input-stat-power')} value={form.power} onChange={(v) => set('power', v)}
                      info="The chance of catching a real effect of at least the minimum size. 80% is the usual starting point."
                    />
                  </div>

                  <Details id="duration-details" className="mt-6" summary="Formula and terms">
                    <div>
                      <p className="mb-1.5 font-semibold">Test duration (days)</p>
                      <Formula>(Variants × Confidence constant × (√(CR × (1 − CR)) ÷ (CR × Uplift))²) ÷ Daily visitors</Formula>
                    </div>
                    <div>
                      <p className="mb-1.5 font-semibold">Confidence constant</p>
                      <Formula>2 × (Zα + Zβ)²</Formula>
                    </div>
                    <ul className="list-disc space-y-1.5 pl-5">
                      <li><strong>CR</strong>: baseline conversion rate, as a decimal</li>
                      <li><strong>Uplift</strong>: minimum detectable relative improvement, as a decimal</li>
                      <li><strong>Zα</strong>: z-score for the confidence level (tail count and correction applied)</li>
                      <li><strong>Zβ</strong>: z-score for the statistical power</li>
                    </ul>
                  </Details>
                </Panel>
              </div>

              {/* Live result */}
              <div className="space-y-6 lg:sticky lg:top-6">
                {!plan.valid && (
                  <Banner tone="danger">
                    <p className="font-semibold">Fix these to see the result:</p>
                    <ul className="mt-1 list-disc space-y-1 pl-5">{plan.errors.map((m) => <li key={m}>{m}</li>)}</ul>
                  </Banner>
                )}

                {plan.valid && (
                  <>
                    <Panel>
                      <p className="text-sm text-slate-600">Recommended test duration</p>
                      <p className="num mt-1 font-display text-6xl font-semibold">
                        <AnimatedNumber value={plan.duration} /> <span className="text-2xl font-medium text-slate-500">days</span>
                      </p>
                      <p className="mt-1 text-slate-600">about {(plan.duration / 7).toFixed(1)} weeks of traffic</p>

                      <div className="mt-5">
                        <WeekTimeline duration={plan.duration} weeks={plan.fullWeeks} />
                      </div>

                      <p className="mt-4 max-w-prose text-sm text-slate-700">
                        Plan for {plan.fullWeeks} full {plan.fullWeeks === 1 ? 'week' : 'weeks'} ({plan.fullWeeks * 7} days) so every day of the week is covered.
                      </p>

                      {form.startDate && (
                        <dl className="num mt-4 grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
                          <div>
                            <dt className="text-slate-500">Earliest end</dt>
                            <dd className="font-medium">{endDateLabel(form.startDate, plan.duration)}</dd>
                          </div>
                          <div>
                            <dt className="text-slate-500">Recommended end (full weeks)</dt>
                            <dd className="font-medium">{endDateLabel(form.startDate, plan.fullWeeks * 7)}</dd>
                          </div>
                        </dl>
                      )}

                      <div className="mt-6 grid gap-4 sm:grid-cols-2">
                        <Stat label="Total sample size" note="visitors needed"><AnimatedNumber value={plan.samplesNeeded} /></Stat>
                        <Stat label="Per variant" note="visitors per variant"><AnimatedNumber value={plan.samplesPerVariant} /></Stat>
                      </div>

                      <Details className="mt-6" summary="Statistical parameters used">
                        <table className="num w-full text-sm">
                          <tbody className="divide-y divide-slate-200">
                            {[
                              ['Test type', form.testType === 'one_tailed' ? 'One-tailed' : 'Two-tailed'],
                              ['Confidence level', `${form.confidenceLevel}%`],
                              ['Statistical power', `${form.power}%`],
                              ['Comparisons corrected for', plan.comparisons],
                              ['Z-alpha', plan.zAlpha.toFixed(4)],
                              ['Z-beta', plan.zBeta.toFixed(4)],
                              ['Confidence constant', plan.confidenceConstant.toFixed(4)],
                            ].map(([name, value]) => (
                              <tr key={name}>
                                <td className="py-2 text-slate-600">{name}</td>
                                <td className="py-2 text-right font-medium text-slate-900">{value}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </Details>
                    </Panel>

                    <button type="button" onClick={() => set('tab', 'analyze')} className={`${primaryBtn} no-print w-full`}>
                      Test is running? Analyze results
                    </button>
                  </>
                )}
              </div>
            </div>

            {plan.valid && (
              <div className="mt-6 space-y-6">
                <Panel
                  title="Power over time"
                  description="The chance of detecting your minimum effect grows the longer the test runs. The vertical line is the recommended duration."
                >
                  <ResponsiveContainer width="100%" height={300}>
                    <AreaChart data={plan.powerData} margin={{ top: 16, right: 16, bottom: 8, left: 0 }}>
                      <defs>
                        <linearGradient id="power-fill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#0f766e" stopOpacity={0.35} />
                          <stop offset="100%" stopColor="#0f766e" stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis type="number" dataKey="day" domain={[0, plan.maxDays]} tickFormatter={(d) => `${d}d`} {...axisProps} />
                      <YAxis domain={[0, 100]} tickFormatter={(v) => `${v}%`} width={48} {...axisProps} />
                      <Tooltip formatter={(v) => [`${Number(v).toFixed(0)}%`, 'Power']} labelFormatter={(d) => `Day ${d}`} />
                      <ReferenceLine y={form.power} stroke="#94a3b8" strokeDasharray="4 4" />
                      <ReferenceLine x={plan.duration} stroke="#0f766e" strokeWidth={2} label={{ value: `${plan.duration} days`, position: 'top', fill: '#0f766e', fontSize: 12 }} />
                      <Area type="monotone" dataKey="power" stroke="#0f766e" strokeWidth={2.5} fill="url(#power-fill)" />
                    </AreaChart>
                  </ResponsiveContainer>
                </Panel>

                <Panel
                  title="What you can detect by a deadline"
                  description="If the test has to end by a fixed date, this is the smallest relative uplift it can reliably detect with your traffic."
                >
                  <div className="overflow-x-auto">
                    <table className="num w-full min-w-[20rem] text-sm">
                      <thead>
                        <tr className="border-b border-slate-200 text-left text-slate-600">
                          <th className="py-2 pr-4 font-medium">Test length</th>
                          <th className="py-2 pr-4 font-medium">Smallest detectable uplift</th>
                          <th className="py-2 font-medium">Reaches your target?</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {plan.detectable.map((row) => {
                          const ok = row.uplift <= plan.params.expectedUplift;
                          return (
                            <tr key={row.weeks}>
                              <td className="py-2 pr-4">{row.weeks} {row.weeks === 1 ? 'week' : 'weeks'}</td>
                              <td className="py-2 pr-4">{row.uplift.toFixed(1)}%</td>
                              <td className="py-2">
                                <span className={`inline-block rounded px-2 py-0.5 text-xs font-semibold ${ok ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>{ok ? 'Yes' : 'No'}</span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </Panel>

                <div className="grid gap-6 lg:grid-cols-2">
                  <Panel title="Duration vs. minimum detectable uplift" description="Smaller effects take much longer to detect. The dot marks your setting.">
                    <ResponsiveContainer width="100%" height={260}>
                      <LineChart data={plan.chartData} margin={{ top: 8, right: 16, bottom: 8, left: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="uplift" tickFormatter={(v) => `${v}%`} {...axisProps} />
                        <YAxis width={48} {...axisProps} />
                        <Tooltip formatter={(v) => [`${v} days`, 'Duration']} labelFormatter={(v) => `Uplift ${v}%`} />
                        <Line type="monotone" dataKey="days" stroke="#0f766e" strokeWidth={2.5} dot={false} />
                        <ReferenceDot x={Math.round(plan.params.expectedUplift * 100) / 100} y={plan.duration} r={6} fill="#0f766e" stroke="#fff" strokeWidth={2} />
                      </LineChart>
                    </ResponsiveContainer>
                  </Panel>

                  <Panel title="Duration vs. confidence level" description="Days needed at each confidence level, other settings unchanged.">
                    <ResponsiveContainer width="100%" height={260}>
                      <LineChart data={plan.confidenceData} margin={{ top: 8, right: 16, bottom: 8, left: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="confidenceLevel" tickFormatter={(v) => `${v}%`} {...axisProps} />
                        <YAxis width={48} {...axisProps} />
                        <Tooltip formatter={(v) => [`${v} days`, 'Duration']} labelFormatter={(v) => `Confidence ${v}%`} />
                        <Line type="monotone" dataKey="duration" stroke="#334155" strokeWidth={2.5} dot={{ r: 3 }} />
                        <ReferenceDot x={form.confidenceLevel} y={plan.duration} r={6} fill="#334155" stroke="#fff" strokeWidth={2} />
                      </LineChart>
                    </ResponsiveContainer>
                  </Panel>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ============================== ANALYZER ============================== */}
        {form.tab === 'analyze' && (
          <div key="analyze" role="tabpanel" id="panel-analyze" aria-labelledby="tab-analyze" className="animate-rise mt-6">
            {/* Live verdict bar */}
            <div className="no-print sticky top-3 z-30 mb-6">
              {analysis.valid ? (
                <div className={`flex items-center gap-3 rounded-lg border px-4 py-2.5 shadow-sm backdrop-blur ${DECISION_TONE_CLS[DECISION_STYLE[decision.kind].tone]}`}>
                  <span key={decision.kind} aria-hidden="true" className={`animate-pop flex h-7 w-7 flex-none items-center justify-center rounded-full text-sm font-bold text-white ${DECISION_ICON_CLS[DECISION_STYLE[decision.kind].tone]}`}>
                    {DECISION_STYLE[decision.kind].icon}
                  </span>
                  <p className="truncate text-sm font-semibold" aria-live="polite">{decision.title}</p>
                </div>
              ) : (
                <div className="rounded-lg border border-rose-300 bg-rose-50 px-4 py-2.5 text-sm font-semibold text-rose-900 shadow-sm" aria-live="polite">
                  Fix the highlighted fields to see results
                </div>
              )}
            </div>

            <div className="grid items-start gap-6 lg:grid-cols-2">
              <div className="space-y-6">
                <Panel title="Test settings">
                  <div className="space-y-5">
                    <div>
                      <Segmented
                        id="analysis-testtype" label="Hypothesis test type" options={TEST_TYPE_OPTIONS(false)} value={form.testType} onChange={(v) => set('testType', v)}
                        info="One-tailed only confirms improvements. Two-tailed also flags a variant that is significantly worse."
                      />
                      <p className="mt-1.5 text-xs text-slate-500">
                        {form.testType === 'one_tailed' ? 'A variant that is worse than control can never be flagged as significant.' : 'Flags significant differences in either direction.'}
                      </p>
                    </div>
                    <Segmented
                      id="input-significance-confidence" label="Target confidence level" options={levelOptions('input-significance-confidence')} value={form.significanceLevel} onChange={(v) => set('significanceLevel', v)}
                      info="A variant is called significant only when its confidence reaches this level."
                    />
                    <div>
                      <span className={`${labelCls} mb-1.5 block`}>Number of variants (including control)</span>
                      <Stepper value={form.numVariants} min={MIN_VARIANTS} max={MAX_VARIANTS} onChange={handleVariantCountChange} inputId="input-variants-count" minusId="input-minus" plusId="plus-button" />
                    </div>
                    {comparisonCount > 1 && (
                      <CheckField
                        id="input-bonferroni" label="Correct for multiple comparisons (Bonferroni)"
                        hint={`You are comparing ${comparisonCount} variants with the control. Without a correction, the chance of at least one false positive is about ${(familyWiseErrorRate(form.significanceLevel, comparisonCount) * 100).toFixed(1)}%, not ${100 - form.significanceLevel}%.`}
                        checked={form.useBonferroni} onChange={(v) => set('useBonferroni', v)}
                      />
                    )}
                  </div>

                  <Details className="mt-6" summary="Formula and terms">
                    <div>
                      <p className="mb-1.5 font-semibold">Test statistic (z-score)</p>
                      <Formula>Z = (pB − pA) ÷ √(pPool × (1 − pPool) × (1/nA + 1/nB))</Formula>
                    </div>
                    <ul className="list-disc space-y-1.5 pl-5">
                      <li><strong>p-value</strong>: how likely a difference this large would be if variant and control truly performed the same.</li>
                      <li><strong>Confidence</strong>: (1 − p-value) × 100. It is not the probability that the variant is better.</li>
                      <li><strong>Interval</strong>: likely range for the absolute difference, in percentage points (pp).</li>
                      <li><strong>P(beats control)</strong>: a Bayesian estimate, with a flat prior, that the variant's true rate is higher.</li>
                      <li><strong>Expected loss</strong>: the average conversion-rate points you give up by shipping the variant if it is actually worse.</li>
                    </ul>
                  </Details>
                </Panel>

                <Panel title="Revenue impact" description="What each variant could be worth over a year, if it went to all your traffic.">
                  <div className="space-y-4">
                    <InputField id="input-monthly-visitors" label="Monthly visitors who would see the winner" min="1" value={form.monthlyVisitors} onChange={(v) => set('monthlyVisitors', v)} invalid={!(parseDecimal(form.monthlyVisitors) > 0)} />
                    <InputField id="input-value-per-conversion" label="Value of one conversion" min="0" value={form.valuePerConversion} onChange={(v) => set('valuePerConversion', v)} invalid={!(parseDecimal(form.valuePerConversion) > 0)} hint="Average order value, or lead value times close rate." />
                    <Segmented
                      id="input-currency" label="Currency" value={form.currency} onChange={(v) => set('currency', v)}
                      options={Object.entries(CURRENCIES).map(([code, c]) => ({ value: code, label: `${c.symbol} ${code}`, id: `input-currency-${code}` }))}
                    />
                  </div>
                </Panel>
              </div>

              <div className="space-y-6">
                <Panel title="Test data" description="Names are optional and show up in results and exports.">
                  <div className="space-y-5">
                    {Array.from({ length: form.numVariants }).map((_, i) => {
                      const data = i === 0 ? form.controlData : form.variantData[i - 1];
                      const onField = (field, value) => (i === 0 ? updateControl(field, value) : updateVariant(i - 1, field, value));
                      return (
                        <fieldset key={i} className="rounded-md border border-slate-200 bg-slate-50 p-4">
                          <legend className="px-1 text-sm font-semibold text-slate-800">{defaultName(i)}</legend>
                          <div className="space-y-4">
                            <InputField type="text" label="Name" placeholder={defaultName(i)} maxLength={40} value={form.names[i]} onChange={(v) => updateName(i, v)} />
                            <div className="grid gap-4 sm:grid-cols-2">
                              <InputField label="Visitors" min="1" step="1" placeholder="Enter visitors" value={data?.visitors ?? ''} onChange={(v) => onField('visitors', v)} invalid={fieldInvalid(i, 'visitors')} />
                              <InputField label="Conversions" min="0" step="1" placeholder="Enter conversions" value={data?.conversions ?? ''} onChange={(v) => onField('conversions', v)} invalid={fieldInvalid(i, 'conversions')} />
                            </div>
                          </div>
                        </fieldset>
                      );
                    })}
                  </div>

                  <Details className="mt-5" summary="Paste from a spreadsheet">
                    <p>One row per group, control first: name, visitors, conversions. Copy straight from Sheets, Excel or an analytics export. A header row is skipped.</p>
                    <textarea
                      aria-label="Pasted data"
                      rows={5}
                      value={pasteText}
                      onChange={(e) => { setPasteText(e.target.value); setPasteError(''); }}
                      placeholder={'Control\t12000\t480\nVariant B\t12040\t562'}
                      className={`${inputCls} num border-slate-300 font-mono text-sm focus:border-teal-600 focus:ring-teal-600/30`}
                    />
                    {pasteError && <p role="alert" className="text-rose-700">{pasteError}</p>}
                    <button type="button" onClick={importPasted} disabled={!pasteText.trim()} className={`${secondaryBtn} disabled:cursor-not-allowed disabled:opacity-50`}>Import rows</button>
                  </Details>
                </Panel>
              </div>
            </div>

            {!analysis.valid && (
              <div className="mt-6">
                <Banner tone="danger">
                  <p className="font-semibold">Fix these before results can show:</p>
                  <ul className="mt-1 list-disc space-y-1 pl-5">{analysis.errors.map((m) => <li key={m}>{m}</li>)}</ul>
                </Banner>
              </div>
            )}

            {analysis.valid && (
              <section aria-labelledby="analysis-results-title" className="mt-10 space-y-6">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                  <h2 id="analysis-results-title" className="font-display text-2xl font-semibold">Results</h2>
                  <div className="no-print flex flex-wrap gap-2">
                    <button type="button" onClick={copySummary} className={secondaryBtn}>Copy summary</button>
                    <button type="button" onClick={() => { downloadFile('ab-test-results.csv', buildCsv(analysis), 'text/csv'); push('CSV downloaded'); }} className={secondaryBtn}>Download CSV</button>
                    <button type="button" onClick={saveCurrent} className={secondaryBtn}>Save this test</button>
                    <button type="button" onClick={() => window.print()} className={secondaryBtn}>Print / save PDF</button>
                  </div>
                </div>

                <DecisionCard decision={decision} />

                {/* Sample progress vs the plan */}
                <Panel>
                  {progress !== null ? (
                    <>
                      <div className="flex items-baseline justify-between gap-4">
                        <p className="text-sm font-medium text-slate-700">Sample collected vs. your test plan</p>
                        <p className="num font-display text-xl font-semibold"><AnimatedNumber value={Math.min(progress, 9.99) * 100} />%</p>
                      </div>
                      <div className="mt-2">
                        <ProgressBar value={Math.min(progress, 1)} label="Sample collected versus plan" color={progress >= 1 ? '#059669' : '#0f766e'} />
                      </div>
                      <p className="mt-2 text-xs text-slate-500">
                        {analysis.minVisitors.toLocaleString()} visitors in the smallest group, against {plan.samplesPerVariant.toLocaleString()} planned per variant. Read results once the bar is full.
                      </p>
                    </>
                  ) : (
                    <p className="text-sm text-slate-600">Set up the Test Duration Calculator to see how much of your planned sample this test has collected.</p>
                  )}
                </Panel>

                {analysis.srm.hasMismatch && (
                  <Banner tone="warn">
                    Possible sample ratio mismatch (p {analysis.srm.pValue < 0.0001 ? '< 0.0001' : `= ${analysis.srm.pValue.toFixed(4)}`}). Visitor counts differ from an even split by more than chance explains. Check traffic allocation and tracking before trusting these results. This check assumes traffic was meant to be split evenly.
                  </Banner>
                )}
                {analysis.warnings.map((message) => <Banner key={message} tone="warn">{message}</Banner>)}

                <Panel>
                  <div className="overflow-x-auto">
                    <table className="num w-full min-w-[46rem] text-sm">
                      <thead>
                        <tr className="border-b border-slate-300 text-left text-slate-600">
                          <th className="py-2 pr-4 font-medium">Variant</th>
                          <th className="py-2 pr-4 font-medium">Visitors</th>
                          <th className="py-2 pr-4 font-medium">Conversions</th>
                          <th className="py-2 pr-4 font-medium">Conversion rate</th>
                          <th className="py-2 pr-4 font-medium">Uplift</th>
                          <th className="py-2 pr-4 font-medium">Confidence (1 − p)</th>
                          <th className="py-2 pr-4 font-medium">P(beats control)</th>
                          <th className="py-2 font-medium">Significant?</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {analysis.rows.map((row) => (
                          <tr key={row.key} className={row.isControl ? 'bg-slate-50' : 'transition-colors hover:bg-slate-50'}>
                            <td className="py-3 pr-4 font-semibold">{row.label}</td>
                            <td className="py-3 pr-4">{row.visitors.toLocaleString()}</td>
                            <td className="py-3 pr-4">{row.conversions.toLocaleString()}</td>
                            <td className="py-3 pr-4">
                              {row.rate.toFixed(2)}%
                              <span className="block text-xs text-slate-500">{row.rateCi.lower.toFixed(1)}% to {row.rateCi.upper.toFixed(1)}%</span>
                            </td>
                            <td className="py-3 pr-4">{row.isControl ? '—' : row.uplift === null ? 'N/A' : `${formatSigned(row.uplift)}%`}</td>
                            <td className="py-3 pr-4">{row.isControl ? '—' : `${row.confidence.toFixed(2)}%`}</td>
                            <td className="py-3 pr-4">{row.isControl ? '—' : <ProbBar value={row.bayes.probBeatControl} color={STATUS_COLORS[row.status]} />}</td>
                            <td className="py-3">
                              {row.isControl ? '—' : (
                                <span className={`inline-block whitespace-nowrap rounded px-2.5 py-1 text-xs font-semibold ${row.status === 'winner' ? 'bg-emerald-100 text-emerald-800' : row.status === 'loser' ? 'bg-rose-100 text-rose-800' : 'bg-slate-100 text-slate-600'}`}>
                                  {row.status === 'winner' ? 'Yes' : row.status === 'loser' ? 'Yes (worse)' : 'No'}
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="mt-4 max-w-prose text-xs leading-relaxed text-slate-500">
                    Confidence is (1 − p-value) × 100{analysis.settings.corrected ? ' after Bonferroni correction' : ''}; it is not the probability that a variant is best. The grey range under each rate is a {analysis.settings.significanceLevel}% Wilson interval. The tick on each probability bar marks 95%.
                  </p>
                </Panel>

                <Panel title="Difference from control" description={`Each variant's ${analysis.settings.significanceLevel}% interval for the change in conversion rate.`}>
                  <ForestPlot rows={analysis.rows} level={analysis.settings.significanceLevel} />
                </Panel>

                {revenue ? (
                  <Panel title="Estimated annual impact" description="If shipped to all of the traffic you entered. The range comes from the interval above, so it is honest about uncertainty.">
                    {bestRevenue && (
                      <div className="mb-5 rounded-md border border-slate-200 bg-slate-50 p-4">
                        <p className="text-sm text-slate-600">Best case to ship: {bestRevenue.label}</p>
                        <p className="num mt-1 font-display text-4xl font-semibold">
                          <AnimatedNumber value={bestRevenue.annual} format={(v) => formatMoney(v, form.currency, { signed: true })} />
                          <span className="text-lg font-medium text-slate-500"> a year</span>
                        </p>
                        <p className="num mt-1 text-sm text-slate-600">
                          Plausible range {formatMoney(bestRevenue.annualLow, form.currency, { signed: true })} to {formatMoney(bestRevenue.annualHigh, form.currency, { signed: true })}
                        </p>
                      </div>
                    )}
                    <div className="overflow-x-auto">
                      <table className="num w-full min-w-[22rem] text-sm">
                        <thead>
                          <tr className="border-b border-slate-200 text-left text-slate-600">
                            <th className="py-2 pr-4 font-medium">Variant</th>
                            <th className="py-2 pr-4 font-medium">Likely</th>
                            <th className="py-2 font-medium">Range</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {revenue.map((r) => (
                            <tr key={r.key}>
                              <td className="py-2 pr-4 font-semibold">{r.label}</td>
                              <td className={`py-2 pr-4 ${r.annual < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>{formatMoney(r.annual, form.currency, { signed: true })}</td>
                              <td className="py-2 text-slate-600">{formatMoney(r.annualLow, form.currency, { signed: true })} to {formatMoney(r.annualHigh, form.currency, { signed: true })}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <p className="mt-3 text-xs text-slate-500">Assumes the measured effect holds after launch. A range that crosses zero means the data cannot rule out no change.</p>
                  </Panel>
                ) : (
                  <Banner tone="neutral">Enter monthly visitors and a value per conversion to see the estimated annual impact.</Banner>
                )}

                <Panel title="Variant details" description="Open a variant for its p-value, Bayesian numbers, and what it would take to reach significance.">
                  <div className="space-y-3">
                    {analysis.rows.filter((r) => !r.isControl).map((row) => (
                      <VariantDetail key={row.key} row={row} settings={analysis.settings} minVisitors={analysis.minVisitors} dailyVisitors={dailyNumber} />
                    ))}
                  </div>
                  <div className="mt-4">
                    <Banner tone="neutral">
                      Results are only reliable if you read them once, at the planned sample size. Checking repeatedly and stopping at the first significant result pushes the false-positive rate well above the confidence level you chose.
                    </Banner>
                  </div>
                </Panel>
              </section>
            )}

            {savedTests.length > 0 && (
              <div className="mt-6">
                <Panel title="Saved tests" description="Stored in this browser only. Use Copy share link to send a test to someone else.">
                  <ul className="divide-y divide-slate-100">
                    {savedTests.map((entry) => (
                      <li key={entry.id} className="flex items-center justify-between gap-3 py-2.5">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold">{entry.name}</p>
                          <p className="text-xs text-slate-500">{new Date(entry.savedAt).toLocaleDateString()}</p>
                        </div>
                        <div className="flex gap-2">
                          <button type="button" onClick={() => loadSaved(entry)} className={secondaryBtn}>Load</button>
                          <button type="button" onClick={() => deleteSaved(entry.id)} aria-label={`Delete ${entry.name}`} className={secondaryBtn}>Delete</button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </Panel>
              </div>
            )}
          </div>
        )}
      </div>

      <Toasts toasts={toasts} />
    </div>
  );
}