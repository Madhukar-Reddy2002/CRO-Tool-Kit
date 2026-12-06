import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalCDF,
  inverseNormalCDF,
  chiSquarePValue,
  sampleRatioCheck,
  calculateTestDuration,
  durationByConfidence,
  validateDurationInputs,
  calculateSignificance,
  requiredConversions,
  familyWiseErrorRate,
  validateTestData,
  parseWholeNumber,
  parseDecimal,
} from './stats.js';

const close = (actual, expected, tol, msg) =>
  assert.ok(Math.abs(actual - expected) <= tol, `${msg ?? ''} expected ${expected}, got ${actual}`);

/* ---------------- distributions ---------------- */

test('normalCDF matches known values', () => {
  close(normalCDF(0), 0.5, 1e-7);
  close(normalCDF(1.96), 0.9750021, 1e-6);
  close(normalCDF(-1.645), 0.0499849, 1e-6);
  close(normalCDF(3), 0.9986501, 1e-6);
});

test('inverseNormalCDF matches known values and round-trips', () => {
  close(inverseNormalCDF(0.5), 0, 1e-9);
  close(inverseNormalCDF(0.975), 1.959964, 1e-5);
  close(inverseNormalCDF(0.95), 1.644854, 1e-5);
  close(inverseNormalCDF(0.995), 2.575829, 1e-5);
  close(inverseNormalCDF(0.001), -3.090232, 1e-5);
  for (const p of [0.01, 0.1, 0.3, 0.7, 0.9, 0.99]) {
    close(normalCDF(inverseNormalCDF(p)), p, 1e-6);
  }
  assert.throws(() => inverseNormalCDF(0));
  assert.throws(() => inverseNormalCDF(1));
});

test('chiSquarePValue matches closed forms and tables', () => {
  // df = 2: p = exp(-x/2)
  for (const x of [0.5, 2, 5.99, 9.21, 20]) close(chiSquarePValue(x, 2), Math.exp(-x / 2), 1e-9);
  // df = 1: p = 2 * (1 - Phi(sqrt(x)))
  for (const x of [0.1, 1, 3.841, 6.635, 10.83]) {
    close(chiSquarePValue(x, 1), 2 * normalCDF(-Math.sqrt(x)), 1e-6);
  }
  close(chiSquarePValue(3.841, 1), 0.05, 5e-4);
  close(chiSquarePValue(7.815, 3), 0.05, 5e-4);
  assert.equal(chiSquarePValue(0, 4), 1);
});

/* ---------------- sample ratio mismatch ---------------- */

test('sampleRatioCheck flags uneven splits only', () => {
  const even = sampleRatioCheck([1000, 1000, 1000]);
  assert.equal(even.hasMismatch, false);
  close(even.pValue, 1, 1e-9);

  const skewed = sampleRatioCheck([1000, 1200]);
  assert.equal(skewed.hasMismatch, true);
  assert.equal(skewed.df, 1);

  const slight = sampleRatioCheck([1000, 1030]);
  assert.equal(slight.hasMismatch, false);

  assert.equal(sampleRatioCheck([1000]), null);
  assert.equal(sampleRatioCheck([0, 0]), null);
  assert.equal(sampleRatioCheck([1000, NaN]), null);
});

/* ---------------- duration ---------------- */

test('calculateTestDuration reproduces the hand-calculated default case', () => {
  // 2 variants, 15% CR, 10% uplift, 350/day, one-tailed 80%, power 80%
  // const = 2*(0.84+0.84)^2 = 5.6448; (sqrt(.15*.85)/(.15*.10))^2 = 566.667
  // total = 2 * 5.6448 * 566.667 = 6397.4 -> 6398 visitors, 18.28 -> 19 days
  const r = calculateTestDuration({
    numVariants: 2,
    conversionRate: 15,
    expectedUplift: 10,
    dailyVisitors: 350,
    confidenceLevel: 80,
    power: 80,
    testType: 'one_tailed',
  });
  close(r.confidenceConstant, 5.6448, 1e-9);
  assert.equal(r.samplesNeeded, 6398);
  assert.equal(r.samplesPerVariant, 3199);
  assert.equal(r.duration, 19);
  assert.equal(r.fullWeeks, 3);
  assert.equal(r.chartData.length, 7);
});

test('duration does not round up because of floating-point noise', () => {
  // Craft inputs whose exact answer is a whole number of days
  const base = {
    numVariants: 2,
    conversionRate: 50,
    expectedUplift: 10,
    confidenceLevel: 95,
    power: 80,
    testType: 'two_tailed',
  };
  const probe = calculateTestDuration({ ...base, dailyVisitors: 1 });
  const exact = calculateTestDuration({ ...base, dailyVisitors: probe.samplesNeeded });
  assert.equal(exact.duration, 1);
});

test('95% power uses 1.645', () => {
  const r = calculateTestDuration({
    numVariants: 2,
    conversionRate: 10,
    expectedUplift: 10,
    dailyVisitors: 1000,
    confidenceLevel: 95,
    power: 95,
    testType: 'one_tailed',
  });
  assert.equal(r.zBeta, 1.645);
});

test('duration chart skips impossible uplift levels', () => {
  const r = calculateTestDuration({
    numVariants: 2,
    conversionRate: 90,
    expectedUplift: 5,
    dailyVisitors: 1000,
    confidenceLevel: 95,
    power: 80,
    testType: 'one_tailed',
  });
  // 90% * 1.15 = 103.5% is impossible; only 5% and 8% (97.2%) and 10% (99%) remain
  assert.deepEqual(
    r.chartData.map((d) => d.uplift),
    ['5%', '8%', '10%']
  );
});

test('durationByConfidence returns all five levels, increasing', () => {
  const rows = durationByConfidence({
    numVariants: 2,
    conversionRate: 15,
    expectedUplift: 10,
    dailyVisitors: 350,
    power: 80,
    testType: 'one_tailed',
  });
  assert.equal(rows.length, 5);
  for (let i = 1; i < rows.length; i += 1) assert.ok(rows[i].duration >= rows[i - 1].duration);
});

test('validateDurationInputs catches bad input', () => {
  const ok = { dailyVisitors: 350, conversionRate: 15, expectedUplift: 10, numVariants: 2 };
  assert.deepEqual(validateDurationInputs(ok), []);
  assert.equal(validateDurationInputs({ ...ok, dailyVisitors: NaN }).length, 1);
  assert.equal(validateDurationInputs({ ...ok, dailyVisitors: 0 }).length, 1);
  assert.equal(validateDurationInputs({ ...ok, conversionRate: 100 }).length, 1);
  assert.equal(validateDurationInputs({ ...ok, conversionRate: 0 }).length, 1);
  assert.equal(validateDurationInputs({ ...ok, expectedUplift: 0 }).length, 1);
  assert.equal(validateDurationInputs({ ...ok, conversionRate: 90, expectedUplift: 20 }).length, 1);
  assert.equal(validateDurationInputs({ ...ok, numVariants: 1 }).length, 1);
  assert.equal(validateDurationInputs({ ...ok, numVariants: NaN }).length, 1);
});

/* ---------------- significance ---------------- */

test('REGRESSION: a worse variant is never a significant improvement', () => {
  const args = { convA: 150, nA: 1000, convB: 100, nB: 1000, confidenceLevel: 95 };

  const one = calculateSignificance({ ...args, testType: 'one_tailed' });
  assert.ok(one.z < 0);
  assert.equal(one.isSignificant, false);
  assert.equal(one.isWinner, false);
  assert.ok(one.confidence < 1, `confidence should be tiny, got ${one.confidence}`);
  assert.ok(one.uplift < 0);

  const two = calculateSignificance({ ...args, testType: 'two_tailed' });
  assert.equal(two.isWinner, false);
  assert.equal(two.isLoser, true);
  assert.equal(two.isSignificant, true);
});

test('a better variant is a winner (default demo data)', () => {
  const r = calculateSignificance({ convA: 150, nA: 1000, convB: 180, nB: 1000, testType: 'one_tailed' });
  close(r.z, 1.8073, 1e-3);
  close(r.confidence, 96.46, 0.01);
  close(r.uplift, 20, 1e-9);
  assert.equal(r.isWinner, true);
});

test('the selected confidence level is honoured', () => {
  const base = { convA: 150, nA: 1000, convB: 180, nB: 1000, testType: 'one_tailed' };
  assert.equal(calculateSignificance({ ...base, confidenceLevel: 95 }).isWinner, true);
  assert.equal(calculateSignificance({ ...base, confidenceLevel: 99 }).isWinner, false);
  assert.equal(calculateSignificance({ ...base, confidenceLevel: 80 }).isWinner, true);
});

test('two-tailed p-value is double the one-tailed p-value for an improvement', () => {
  const base = { convA: 150, nA: 1000, convB: 180, nB: 1000, confidenceLevel: 95 };
  const one = calculateSignificance({ ...base, testType: 'one_tailed' });
  const two = calculateSignificance({ ...base, testType: 'two_tailed' });
  close(two.pValue, one.pValue * 2, 1e-9);
  assert.equal(two.isWinner, false); // 92.9% < 95% when two-tailed
});

test('Bonferroni multiplies p by the number of comparisons and caps at 1', () => {
  const base = { convA: 150, nA: 1000, convB: 180, nB: 1000, testType: 'one_tailed', confidenceLevel: 95 };
  const plain = calculateSignificance(base);
  const corrected = calculateSignificance({ ...base, comparisons: 3 });
  close(corrected.adjustedPValue, plain.pValue * 3, 1e-12);
  assert.equal(plain.isWinner, true);
  assert.equal(corrected.isWinner, false);
  const huge = calculateSignificance({ ...base, comparisons: 1000 });
  assert.equal(huge.adjustedPValue, 1);
  assert.equal(huge.confidence, 0);
});

test('degenerate inputs do not produce NaN', () => {
  const zeros = calculateSignificance({ convA: 0, nA: 500, convB: 0, nB: 500 });
  assert.equal(zeros.z, 0);
  assert.equal(zeros.isSignificant, false);
  assert.ok(Number.isFinite(zeros.confidence));
  assert.equal(zeros.uplift, null);

  const all = calculateSignificance({ convA: 500, nA: 500, convB: 500, nB: 500 });
  assert.equal(all.z, 0);
  assert.ok(Number.isFinite(all.confidence));

  const fromZero = calculateSignificance({ convA: 0, nA: 1000, convB: 30, nB: 1000 });
  assert.equal(fromZero.uplift, null);
  assert.equal(fromZero.isWinner, true);
});

test('confidence interval brackets the observed difference and widens with level', () => {
  const r95 = calculateSignificance({ convA: 150, nA: 1000, convB: 180, nB: 1000, confidenceLevel: 95 });
  // diff = 3.0pp, se = sqrt(.15*.85/1000 + .18*.82/1000) = 0.016.. -> +-3.14pp
  close(r95.difference, 3, 1e-9);
  close((r95.ci.lower + r95.ci.upper) / 2, 3, 1e-9);
  close(r95.ci.upper - r95.ci.lower, 2 * 1.959964 * Math.sqrt(0.15 * 0.85 / 1000 + 0.18 * 0.82 / 1000) * 100, 1e-3);
  const r99 = calculateSignificance({ convA: 150, nA: 1000, convB: 180, nB: 1000, confidenceLevel: 99 });
  assert.ok(r99.ci.upper - r99.ci.lower > r95.ci.upper - r95.ci.lower);
  const adj = calculateSignificance({ convA: 150, nA: 1000, convB: 180, nB: 1000, confidenceLevel: 95, comparisons: 3 });
  assert.ok(adj.ci.upper - adj.ci.lower > r95.ci.upper - r95.ci.lower);
});

test('requiredConversions is the exact significance boundary', () => {
  const cases = [
    { convA: 150, nA: 1000, nB: 1000 },
    { convA: 150, nA: 1000, nB: 400 }, // uneven split: the old formula assumed equal groups
    { convA: 20, nA: 5000, nB: 7000 },
    { convA: 0, nA: 800, nB: 800 },
    { convA: 1, nA: 50, nB: 60 },
  ];
  for (const testType of ['one_tailed', 'two_tailed']) {
    for (const confidenceLevel of [80, 90, 95, 99]) {
      for (const comparisons of [1, 3]) {
        for (const c of cases) {
          const req = requiredConversions({ ...c, confidenceLevel, testType, comparisons });
          const meets = (x) =>
            calculateSignificance({ convA: c.convA, nA: c.nA, convB: x, nB: c.nB, testType, confidenceLevel, comparisons }).isWinner;
          if (req === null) {
            assert.equal(meets(c.nB), false);
          } else {
            assert.equal(meets(req), true, `req ${req} should be significant`);
            if (req > 0) assert.equal(meets(req - 1), false, `req-1 (${req - 1}) should not be`);
          }
        }
      }
    }
  }
});

test('requiredConversions agrees with a brute-force scan (monotonicity check)', () => {
  let seed = 12345;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  for (let i = 0; i < 150; i += 1) {
    const nA = 50 + Math.floor(rand() * 4000);
    const nB = 50 + Math.floor(rand() * 4000);
    const convA = Math.floor(rand() * nA * 0.6);
    const confidenceLevel = [80, 85, 90, 95, 99][Math.floor(rand() * 5)];
    const testType = rand() < 0.5 ? 'one_tailed' : 'two_tailed';
    const comparisons = 1 + Math.floor(rand() * 4);
    let brute = null;
    for (let c = 0; c <= nB; c += 1) {
      if (calculateSignificance({ convA, nA, convB: c, nB, testType, confidenceLevel, comparisons }).isWinner) {
        brute = c;
        break;
      }
    }
    assert.equal(
      requiredConversions({ convA, nA, nB, confidenceLevel, testType, comparisons }),
      brute,
      `mismatch for ${JSON.stringify({ convA, nA, nB, confidenceLevel, testType, comparisons })}`
    );
  }
});

test('requiredConversions returns null when control is already at 100%', () => {
  assert.equal(
    requiredConversions({ convA: 100, nA: 100, nB: 100, confidenceLevel: 95, testType: 'one_tailed' }),
    null
  );
});

test('familyWiseErrorRate', () => {
  close(familyWiseErrorRate(95, 1), 0.05, 1e-12);
  close(familyWiseErrorRate(95, 2), 0.0975, 1e-12);
  close(familyWiseErrorRate(95, 3), 0.142625, 1e-12);
});

/* ---------------- validation & parsing ---------------- */

test('validateTestData', () => {
  const good = [
    { label: 'Control (A)', visitors: 1000, conversions: 150 },
    { label: 'Variant B', visitors: 1000, conversions: 180 },
  ];
  assert.deepEqual(validateTestData(good), []);
  assert.equal(validateTestData([{ ...good[0], visitors: NaN }, good[1]]).length >= 1, true);
  assert.equal(validateTestData([good[0], { ...good[1], conversions: 1001 }]).length, 1);
  assert.equal(validateTestData([good[0], { ...good[1], conversions: -1 }]).length, 1);
  assert.equal(validateTestData([good[0], { ...good[1], conversions: NaN }]).length, 1);
  assert.equal(validateTestData([good[0], { ...good[1], visitors: 0, conversions: 0 }]).length, 1);
});

test('parsers', () => {
  assert.equal(parseWholeNumber('350'), 350);
  assert.equal(parseWholeNumber(' 12 '), 12);
  assert.ok(Number.isNaN(parseWholeNumber('')));
  assert.ok(Number.isNaN(parseWholeNumber('1.5')));
  assert.ok(Number.isNaN(parseWholeNumber('1e3')));
  assert.ok(Number.isNaN(parseWholeNumber('-4')));
  assert.equal(parseDecimal('12.5'), 12.5);
  assert.ok(Number.isNaN(parseDecimal('')));
  assert.ok(Number.isNaN(parseDecimal('abc')));
  assert.ok(Number.isNaN(parseDecimal(undefined)));
});
