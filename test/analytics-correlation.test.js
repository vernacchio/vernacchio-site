import { describe, expect, it } from 'vitest';
import { correlationByYear, fisherInterval, pairChanges, pearson, rollingCorrelation } from '../markets/js/analytics/correlation.js';
import { readProjectFile } from './fixtures.js';

// Checked against scipy.stats.pearsonr (r and its Fisher-z interval), pandas
// rolling().corr() and a pandas groupby by year (test/fixtures/analytics/gen_fixtures.py;
// ROADMAP.md M3.2; DECISIONS.md D-021).
const REFERENCE = JSON.parse(readProjectFile('test/fixtures/analytics/analytics-reference.json'));
const C = REFERENCE.correlation;
const TOLERANCE = 1e-9;
const close = (actual, expected) => expect(Math.abs(actual - expected)).toBeLessThan(TOLERANCE);

describe('Pearson correlation matches scipy', () => {
    it('gives the full-sample r and its 95% Fisher interval', () => {
        const r = pearson(C.x, C.y);
        close(r, C.full.r);
        const interval = fisherInterval(r, C.x.length);
        close(interval.lower, C.full.lower);
        close(interval.upper, C.full.upper);
    });

    it('is symmetric, unaffected by units, and flips sign when one series is inverted', () => {
        close(pearson(C.y, C.x), C.full.r);
        close(pearson(C.x.map((v) => v * 100 + 3), C.y), C.full.r);
        close(pearson(C.x.map((v) => -v), C.y), -C.full.r);
    });

    it('returns null when it cannot be computed rather than inventing a number', () => {
        expect(pearson([1, 2], [3, 4])).toBeNull();
        expect(pearson([1, 1, 1, 1], [1, 2, 3, 4])).toBeNull();
        expect(fisherInterval(0.5, 3)).toBeNull();
        expect(fisherInterval(null, 50)).toBeNull();
    });
});

describe('rolling correlation matches pandas', () => {
    it('gives one value per complete window, labelled by the window end', () => {
        const rolling = rollingCorrelation(C.keys, C.x, C.y, C.window);
        expect(rolling.map((point) => point.key)).toEqual(C.rolling.keys);
        rolling.forEach((point, index) => close(point.r, C.rolling.r[index]));
    });
});

describe('correlation by calendar year matches pandas groupby and scipy', () => {
    it('gives each year its own r, interval and N', () => {
        const years = correlationByYear(C.keys, C.x, C.y);
        expect(years.map((year) => [year.year, year.n])).toEqual(C.byYear.map((year) => [year.year, year.n]));
        years.forEach((year, index) => {
            close(year.r, C.byYear[index].r);
            close(year.interval.lower, C.byYear[index].lower);
            close(year.interval.upper, C.byYear[index].upper);
        });
    });

    it('lists a short year without a coefficient instead of dropping it', () => {
        const years = correlationByYear(['2025-12-19', '2025-12-26', '2026-01-02'], [1, 2, 3], [2, 1, 3]);
        expect(years).toEqual([
            { year: '2025', n: 2, r: null, interval: null },
            { year: '2026', n: 1, r: null, interval: null }
        ]);
    });
});

describe('pair preparation', () => {
    const rate = { points: REFERENCE.inputs.rate, unit: 'percent' };
    const price = { points: REFERENCE.inputs.price, unit: 'usd-per-eur' };

    it('aligns the pair on its own and correlates changes, matching scipy on the pandas pipeline', () => {
        const pair = pairChanges(rate, price, 'weekly');
        expect(pair.periods).toBe(REFERENCE.frequencies.weekly.keys.length);
        expect(pair.x).toHaveLength(pair.periods - 1);
        expect(pair.keys[0]).toBe(REFERENCE.frequencies.weekly.keys[1]);
        close(pearson(pair.x, pair.y), C.pipelineWeekly.r);
    });

    it('shows why statistics use changes: independent random walks correlate strongly in levels', () => {
        const pair = pairChanges(rate, price, 'weekly');
        const levels = pearson(pair.levelsX, pair.levelsY);
        close(levels, C.pipelineWeeklyLevels);
        expect(Math.abs(levels)).toBeGreaterThan(Math.abs(pearson(pair.x, pair.y)) + 0.3);
    });
});
