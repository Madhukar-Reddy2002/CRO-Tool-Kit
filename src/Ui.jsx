import { useId, useState } from 'react';
import { useAppear, useCountUp } from './Hooks.js';
import { formatSigned } from './Utils.js';

/* -------------------------------------------------------------------------- */
/* Class tokens                                                               */
/* -------------------------------------------------------------------------- */

export const inputCls =
  'w-full rounded-md border bg-white px-3 py-2.5 text-slate-900 shadow-sm outline-none transition focus:ring-2';
const inputOk = 'border-slate-300 focus:border-teal-600 focus:ring-teal-600/30';
const inputBad = 'border-rose-400 bg-rose-50/40 focus:border-rose-500 focus:ring-rose-500/30';
export const labelCls = 'text-sm font-medium text-slate-700';
export const hintCls = 'mt-1.5 text-xs leading-relaxed text-slate-500';
export const primaryBtn =
  'cursor-pointer rounded-md bg-teal-700 px-5 py-2.5 font-semibold text-white shadow-sm transition hover:bg-teal-800 active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700';
export const secondaryBtn =
  'cursor-pointer rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-100 active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700';

export const STATUS_COLORS = { winner: '#059669', loser: '#e11d48', none: '#64748b' };

/* -------------------------------------------------------------------------- */
/* Layout                                                                     */
/* -------------------------------------------------------------------------- */

export function Panel({ title, description, action, children, className = '' }) {
  return (
    <section className={`rounded-lg border border-slate-200 bg-white p-5 md:p-6 ${className}`}>
      {(title || action) && (
        <div className="flex items-start justify-between gap-4">
          <div>
            {title && <h3 className="font-display text-lg font-semibold text-slate-900">{title}</h3>}
            {description && <p className="mt-1 max-w-prose text-sm text-slate-600">{description}</p>}
          </div>
          {action}
        </div>
      )}
      <div className={title || description || action ? 'mt-5' : ''}>{children}</div>
    </section>
  );
}

const BANNER_TONES = {
  warn: 'border-amber-300 bg-amber-50 text-amber-900',
  danger: 'border-rose-300 bg-rose-50 text-rose-900',
  success: 'border-emerald-300 bg-emerald-50 text-emerald-900',
  neutral: 'border-slate-300 bg-slate-100 text-slate-800',
};

export function Banner({ tone = 'neutral', children }) {
  return (
    <div
      role={tone === 'danger' || tone === 'warn' ? 'alert' : 'status'}
      className={`rounded-md border px-4 py-3 text-sm leading-relaxed ${BANNER_TONES[tone]}`}
    >
      {children}
    </div>
  );
}

export function Details({ summary, children, id, className = '' }) {
  return (
    <details id={id} className={`ab-details rounded-md border border-slate-200 bg-slate-50 p-4 ${className}`}>
      <summary className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-slate-800">
        <span className="chev inline-block text-slate-400 transition-transform" aria-hidden="true">▸</span>
        {summary}
      </summary>
      <div className="mt-4 space-y-4 text-sm leading-relaxed text-slate-700">{children}</div>
    </details>
  );
}

export const Formula = ({ children }) => (
  <p className="num overflow-x-auto rounded-md border border-slate-200 bg-white px-3 py-2 text-slate-900">{children}</p>
);

/* -------------------------------------------------------------------------- */
/* Help                                                                       */
/* -------------------------------------------------------------------------- */

export function InfoTip({ text, label = 'More information' }) {
  return (
    <span className="group relative ml-1.5 inline-flex align-middle">
      <button
        type="button"
        aria-label={label}
        className="inline-flex h-4 w-4 cursor-help items-center justify-center rounded-full border border-slate-400 text-[10px] font-bold leading-none text-slate-500 transition hover:border-teal-700 hover:text-teal-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-700"
      >
        i
      </button>
      <span
        role="tooltip"
        className="tip pointer-events-none absolute bottom-full left-1/2 z-20 mb-2 hidden w-60 -translate-x-1/2 rounded-md bg-slate-900 px-3 py-2 text-xs font-normal leading-relaxed text-white shadow-lg group-focus-within:block group-hover:block"
      >
        {text}
      </span>
    </span>
  );
}

function LabelRow({ htmlFor, label, info }) {
  return (
    <div className="mb-1.5 flex items-center">
      <label htmlFor={htmlFor} className={labelCls}>{label}</label>
      {info && <InfoTip text={info} label={`About ${label}`} />}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Inputs                                                                     */
/* -------------------------------------------------------------------------- */

export function InputField({ label, hint, info, value, onChange, id, type = 'number', invalid = false, ...rest }) {
  const autoId = useId();
  const inputId = id || autoId;
  return (
    <div>
      <LabelRow htmlFor={inputId} label={label} info={info} />
      <input
        id={inputId}
        type={type}
        inputMode={type === 'number' ? 'decimal' : undefined}
        value={value}
        aria-invalid={invalid || undefined}
        onChange={(e) => onChange(e.target.value)}
        className={`${inputCls} ${invalid ? inputBad : inputOk}`}
        {...rest}
      />
      {hint && <p className={hintCls}>{hint}</p>}
    </div>
  );
}

/** Number box plus a slider that stay in sync. Drag to explore, type to be exact. */
export function SliderInput({ id, label, hint, info, value, onChange, min, max, step = 1, unit, invalid = false }) {
  const autoId = useId();
  const inputId = id || autoId;
  const n = Number(value);
  const clamped = Number.isFinite(n) && String(value).trim() !== '' ? Math.min(max, Math.max(min, n)) : min;
  const percent = ((clamped - min) / (max - min)) * 100;
  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-3">
        <div className="flex items-center">
          <label htmlFor={inputId} className={labelCls}>{label}</label>
          {info && <InfoTip text={info} label={`About ${label}`} />}
        </div>
        <div className="relative">
          <input
            id={inputId}
            type="number"
            inputMode="decimal"
            min={min}
            step={step}
            value={value}
            aria-invalid={invalid || undefined}
            onChange={(e) => onChange(e.target.value)}
            className={`${inputCls} num w-28 py-1.5 text-right ${unit ? 'pr-7' : ''} ${invalid ? inputBad : inputOk}`}
          />
          {unit && (
            <span aria-hidden="true" className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-sm text-slate-400">{unit}</span>
          )}
        </div>
      </div>
      <input
        type="range"
        aria-label={`${label} slider`}
        min={min}
        max={max}
        step={step}
        value={clamped}
        onChange={(e) => onChange(e.target.value)}
        className="ab-range"
        style={{ '--fill': `${percent}%` }}
      />
      {hint && <p className={hintCls}>{hint}</p>}
    </div>
  );
}

/** Radio-style segmented control with a sliding highlight and arrow-key support. */
export function Segmented({ options, value, onChange, ariaLabel, id, label, info }) {
  const index = Math.max(0, options.findIndex((o) => String(o.value) === String(value)));
  const move = (delta) => onChange(options[(index + delta + options.length) % options.length].value);
  const onKeyDown = (e) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); move(1); }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
  };
  return (
    <div>
      {label && (
        <div className="mb-1.5 flex items-center">
          <span className={labelCls}>{label}</span>
          {info && <InfoTip text={info} label={`About ${label}`} />}
        </div>
      )}
      <div
        id={id}
        role="radiogroup"
        aria-label={ariaLabel || label}
        onKeyDown={onKeyDown}
        className="relative grid rounded-md bg-slate-100 p-1"
        style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
      >
        <span
          aria-hidden="true"
          className="absolute inset-y-1 left-1 rounded bg-white shadow-sm transition-transform duration-300 ease-out"
          style={{ width: `calc((100% - 0.5rem) / ${options.length})`, transform: `translateX(${index * 100}%)` }}
        />
        {options.map((option, i) => (
          <button
            key={option.value}
            id={option.id}
            type="button"
            role="radio"
            aria-checked={i === index}
            tabIndex={i === index ? 0 : -1}
            onClick={() => onChange(option.value)}
            className={`relative z-10 cursor-pointer rounded px-2 py-2 text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-700 ${
              i === index ? 'text-teal-800' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function CheckField({ label, hint, checked, onChange, id }) {
  const autoId = useId();
  const checkId = id || autoId;
  return (
    <div>
      <label htmlFor={checkId} className="flex cursor-pointer items-start gap-3 text-sm font-medium text-slate-700">
        <input
          id={checkId}
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          className="mt-0.5 h-4 w-4 cursor-pointer accent-teal-700"
        />
        <span>{label}</span>
      </label>
      {hint && <p className={`${hintCls} ml-7`}>{hint}</p>}
    </div>
  );
}

export function Stepper({ value, onChange, min, max, inputId, minusId, plusId }) {
  const stepCls = (disabled) =>
    `h-11 w-11 rounded-md border text-lg font-semibold transition active:scale-95 ${
      disabled
        ? 'cursor-not-allowed border-slate-200 bg-slate-50 text-slate-300'
        : 'cursor-pointer border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
    }`;
  return (
    <div className="flex items-center gap-2">
      <button type="button" id={minusId} aria-label="Remove a variant" disabled={value <= min} onClick={() => onChange(value - 1)} className={stepCls(value <= min)}>−</button>
      <input
        id={inputId}
        aria-label="Number of variants including control"
        type="number"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`${inputCls} ${inputOk} num h-11 w-20 text-center`}
      />
      <button type="button" id={plusId} aria-label="Add a variant" disabled={value >= max} onClick={() => onChange(value + 1)} className={stepCls(value >= max)}>+</button>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Animated displays                                                          */
/* -------------------------------------------------------------------------- */

export function AnimatedNumber({ value, decimals = 0, format }) {
  const shown = useCountUp(value);
  if (format) return <>{format(shown)}</>;
  return <>{shown.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}</>;
}

export function Stat({ label, children, note }) {
  return (
    <div className="rounded-md border border-slate-200 bg-slate-50 p-4">
      <p className="text-sm text-slate-600">{label}</p>
      <p className="num mt-1 font-display text-2xl font-semibold text-slate-900">{children}</p>
      {note && <p className="mt-0.5 text-xs text-slate-500">{note}</p>}
    </div>
  );
}

export function ProgressBar({ value, label, color = '#0f766e' }) {
  const shown = useAppear();
  const percent = Math.min(100, Math.max(0, value * 100));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(percent)}
      className="h-2.5 overflow-hidden rounded-full bg-slate-200"
    >
      <div className="h-full rounded-full transition-[width] duration-700 ease-out" style={{ width: shown ? `${percent}%` : '0%', background: color }} />
    </div>
  );
}

/** Probability bar (0–1) with a tick marking the 95% line. */
export function ProbBar({ value, color }) {
  const shown = useAppear();
  return (
    <div className="flex items-center gap-2">
      <div className="relative h-2 w-20 overflow-hidden rounded-full bg-slate-200 sm:w-28" aria-hidden="true">
        <div className="h-full rounded-full transition-[width] duration-700 ease-out" style={{ width: shown ? `${value * 100}%` : '0%', background: color }} />
        <div className="absolute inset-y-0 border-l border-slate-500/60" style={{ left: '95%' }} />
      </div>
      <span className="num text-sm">{(value * 100).toFixed(1)}%</span>
    </div>
  );
}

/** One bar per week; the last bar shows how much of the final week the test actually needs. */
export function WeekTimeline({ duration, weeks }) {
  const shown = useAppear();
  const visible = Math.min(weeks, 12);
  return (
    <div>
      <ol className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${visible}, minmax(0, 1fr))` }}>
        {Array.from({ length: visible }, (_, i) => {
          const days = Math.min(7, Math.max(0, duration - i * 7));
          return (
            <li key={i} title={`Week ${i + 1}: ${days} of 7 days of traffic needed`}>
              <div className="h-8 overflow-hidden rounded bg-slate-200">
                <div
                  className="h-full rounded bg-teal-600 transition-[width] duration-700 ease-out"
                  style={{ width: shown ? `${(days / 7) * 100}%` : '0%', transitionDelay: `${i * 70}ms` }}
                />
              </div>
              <span className="num mt-1 block text-center text-[11px] text-slate-500">W{i + 1}</span>
            </li>
          );
        })}
      </ol>
      {weeks > visible && <p className="mt-2 text-xs text-slate-500">+{weeks - visible} more weeks</p>}
      <p className="mt-2 text-xs text-slate-500">Filled: days of traffic needed. Empty space in the last week is a buffer so every weekday is covered evenly.</p>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Forest plot                                                                */
/* -------------------------------------------------------------------------- */

export function ForestPlot({ rows, level }) {
  const shown = useAppear();
  const [active, setActive] = useState(null);
  const variants = rows.filter((r) => !r.isControl);
  const widest = Math.max(0.5, ...variants.flatMap((v) => [Math.abs(v.ci.lower), Math.abs(v.ci.upper)]));
  const bound = widest < 2 ? Math.ceil(widest * 4) / 4 : Math.ceil(widest);
  const position = (x) => ((x + bound) / (2 * bound)) * 100;
  const controlRate = rows[0].rate;
  const activeRow = variants.find((v) => v.key === active);
  const tickDigits = bound < 2 ? 2 : 0;
  const gridCls = 'grid grid-cols-[5.5rem_1fr_6.5rem] items-center gap-3 sm:grid-cols-[8rem_1fr_9rem]';

  const describe = (v) => {
    const diff = v.rate - controlRate;
    const verdict = v.status === 'winner' ? 'significantly better' : v.status === 'loser' ? 'significantly worse' : 'not significantly different';
    return `${v.label}: ${formatSigned(diff)} pp vs control, ${level}% interval ${formatSigned(v.ci.lower)} to ${formatSigned(v.ci.upper)} pp. ${verdict[0].toUpperCase()}${verdict.slice(1)}.`;
  };

  return (
    <div>
      <ul>
        {variants.map((v) => {
          const diff = v.rate - controlRate;
          const color = STATUS_COLORS[v.status];
          const lo = shown ? position(v.ci.lower) : 50;
          const hi = shown ? position(v.ci.upper) : 50;
          return (
            <li
              key={v.key}
              tabIndex={0}
              aria-label={describe(v)}
              onMouseEnter={() => setActive(v.key)}
              onMouseLeave={() => setActive(null)}
              onFocus={() => setActive(v.key)}
              onBlur={() => setActive(null)}
              className={`${gridCls} rounded px-1 py-1.5 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-teal-600 ${active === v.key ? 'bg-slate-50' : ''}`}
            >
              <span className="truncate text-sm font-medium text-slate-800" title={v.label}>{v.label}</span>
              <div className="relative h-9 overflow-hidden rounded">
                <div className="absolute inset-y-0 left-0 w-1/2 bg-rose-50" />
                <div className="absolute inset-y-0 right-0 w-1/2 bg-emerald-50" />
                <div className="absolute inset-y-0 left-1/2 border-l border-dashed border-slate-500" />
                <div className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full transition-all duration-700 ease-out" style={{ left: `${lo}%`, width: `${hi - lo}%`, background: color }} />
                <div className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow transition-all duration-700 ease-out" style={{ left: `${shown ? position(diff) : 50}%`, background: color }} />
              </div>
              <span className="num text-right text-xs text-slate-600">{formatSigned(diff)} pp</span>
            </li>
          );
        })}
      </ul>
      <div className={`${gridCls} mt-1 px-1 text-xs text-slate-500`}>
        <span />
        <div className="num flex justify-between">
          <span>{formatSigned(-bound, tickDigits)}</span>
          <span>Worse ← 0 → Better</span>
          <span>{formatSigned(bound, tickDigits)}</span>
        </div>
        <span />
      </div>
      <p aria-live="polite" className="mt-4 min-h-[2.5rem] text-sm text-slate-700">
        {activeRow ? describe(activeRow) : 'Hover or focus a row to read its numbers.'}
      </p>
      <p className="text-xs leading-relaxed text-slate-500">
        Dot: observed difference from control in percentage points (pp). Line: {level}% interval. A line entirely on one side of the dashed zero is a significant difference in that direction.
      </p>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Toasts                                                                     */
/* -------------------------------------------------------------------------- */

export function Toasts({ toasts }) {
  return (
    <div aria-live="polite" className="no-print pointer-events-none fixed inset-x-0 bottom-5 z-50 flex flex-col items-center gap-2 px-4">
      {toasts.map((t) => (
        <div key={t.id} role="status" className="toast-in pointer-events-auto rounded-md bg-slate-900 px-4 py-2.5 text-sm font-medium text-white shadow-lg">
          {t.message}
        </div>
      ))}
    </div>
  );
}