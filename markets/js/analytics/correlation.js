// Correlation (ROADMAP.md M3.2; DECISIONS.md D-021). Pure functions, no DOM.
//
// Statistics are computed on changes between consecutive aligned periods (basis
// points for yields and spreads, percentage returns for prices), never on levels by
// default: trending levels produce large correlations that say little about how two
// markets move together. Each pair is aligned on its own, so every pair keeps its
// own sample and N. Validated against numpy and scipy (test/fixtures/analytics).
import { alignSeries, resample } from './align.js';
import { changesFor } from './transforms.js';

// Two-sided 95% critical value of the standard normal distribution.
const Z_95 = 1.959963984540054;

function mean(values) {
    let sum = 0;
    for (let index = 0; index < values.length; index += 1) sum += values[index];
    return sum / values.length;
}

// Pearson's r for two equal-length arrays: the covariance divided by the product of
// the standard deviations. Two-pass (centred) for numerical accuracy. Returns null
// with fewer than 3 pairs or when either series does not vary.
export function pearson(x, y) {
    const n = Math.min(x.length, y.length);
    if (n < 3) return null;
    const mx = mean(x.slice(0, n));
    const my = mean(y.slice(0, n));
    let sxy = 0;
    let sxx = 0;
    let syy = 0;
    for (let index = 0; index < n; index += 1) {
        const dx = x[index] - mx;
        const dy = y[index] - my;
        sxy += dx * dy;
        sxx += dx * dx;
        syy += dy * dy;
    }
    if (sxx === 0 || syy === 0) return null;
    // Rounding can push |r| a hair past 1; clamp so atanh stays finite.
    return Math.max(-1, Math.min(1, sxy / Math.sqrt(sxx * syy)));
}

// 95% confidence interval for r by the Fisher z-transformation:
// z = atanh(r), standard error 1/√(n − 3), back-transformed with tanh.
// Assumes independent pairs drawn from a bivariate normal distribution.
export function fisherInterval(r, n) {
    if (r === null || n < 4) return null;
    if (Math.abs(r) === 1) return { lower: r, upper: r };
    const z = Math.atanh(r);
    const half = Z_95 / Math.sqrt(n - 3);
    return { lower: Math.tanh(z - half), upper: Math.tanh(z + half) };
}

// One pair, aligned on its own: resample both series, inner-join on period keys,
// then take changes between consecutive common periods. Each change is labelled by
// the period it ends in.
// a, b: { points: [{ date, value }], unit }
export function pairChanges(a, b, frequency) {
    const aligned = alignSeries([resample(a.points, frequency), resample(b.points, frequency)]);
    const rows = aligned.rows;
    const levelsA = rows.map(function (row) { return row.values[0]; });
    const levelsB = rows.map(function (row) { return row.values[1]; });
    return {
        keys: rows.slice(1).map(function (row) { return row.key; }),
        x: rows.length > 1 ? changesFor(levelsA, a.unit) : [],
        y: rows.length > 1 ? changesFor(levelsB, b.unit) : [],
        levelsX: levelsA,
        levelsY: levelsB,
        periods: rows.length,
        firstKey: rows.length ? rows[0].key : null,
        lastKey: rows.length ? rows[rows.length - 1].key : null
    };
}

// Correlation over a trailing window of `window` changes, one value per window end.
export function rollingCorrelation(keys, x, y, window) {
    const out = [];
    for (let end = window; end <= x.length; end += 1) {
        const r = pearson(x.slice(end - window, end), y.slice(end - window, end));
        if (r !== null) out.push({ key: keys[end - 1], r: r });
    }
    return out;
}

// Correlation within each calendar year of the sample (by the period a change ends
// in), with its own N and interval. Years with fewer than `minN` changes are listed
// without a coefficient rather than silently dropped.
export function correlationByYear(keys, x, y, minN = 10) {
    const years = new Map();
    keys.forEach(function (key, index) {
        const year = key.slice(0, 4);
        if (!years.has(year)) years.set(year, { x: [], y: [] });
        years.get(year).x.push(x[index]);
        years.get(year).y.push(y[index]);
    });
    return Array.from(years.entries()).map(function (entry) {
        const n = entry[1].x.length;
        const r = n >= minN ? pearson(entry[1].x, entry[1].y) : null;
        return { year: entry[0], n: n, r: r, interval: r === null ? null : fisherInterval(r, n) };
    });
}
