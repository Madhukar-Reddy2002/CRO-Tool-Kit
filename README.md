# Uplift Lab: A/B Test Analyzer & Calculator

A client-side React app for planning and reading A/B tests. Live at https://upliftlab.vercel.app

## Features

**Test Duration Calculator**
- Inputs: daily visitors, baseline conversion rate, minimum detectable effect, number of variants (2 to 5), one- or two-tailed test, confidence level, power.
- Formula: `days = Variants x 2(Za+Zb)^2 x (sqrt(CR(1-CR)) / (CR x Uplift))^2 / DailyVisitors`
- Outputs: days, a "plan for N full weeks" recommendation, total and per-variant sample size, and two charts.

**Significance Calculator**
- Pooled two-proportion z-test of every variant against the control.
- One-tailed (improvements only) or two-tailed (any difference, flags significant losers too).
- Target confidence level of your choice (default 95%).
- Optional Bonferroni correction when comparing more than one variant to the control.
- Confidence interval for the absolute difference, in percentage points.
- "Required conversions" table: the exact fewest conversions that would reach each confidence level.
- Sample ratio mismatch (SRM) warning when visitor counts are uneven (assumes an intended even split).
- Input validation with plain-language errors; nothing is calculated from invalid data.

## How to read "Confidence"

Confidence is `(1 - p-value) x 100`. It says how surprising the data would be if there were no real effect.
It is **not** the probability that a variant is better. Read results once, at the planned sample size or
duration; stopping at the first significant reading inflates false positives.

## Project layout

```
src/
  App.jsx          UI and state (no statistics in here)
  stats.js         All maths: normal/chi-square functions, duration, significance, validation
  stats.test.js    Unit tests (Node's built-in test runner, no extra dependencies)
```

## Scripts

```bash
npm install
npm run dev       # local dev server
npm test          # run the statistics unit tests
npm run lint
npm run build     # production build into dist/
npm run preview   # serve the production build locally
```

## Stack

React 19, Vite 6, Tailwind CSS 4 (via `@tailwindcss/vite`), Recharts. Google Tag Manager and GA4 are
loaded from `index.html`. Element `id`s on inputs and buttons (for example `input-cvr`, `plus-button`)
are used for tracking, so avoid renaming them.
