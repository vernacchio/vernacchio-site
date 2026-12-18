import { describe, expect, it } from 'vitest';
import { correlationByYear, fisherInterval, horizonCorrelations, meanRolling, mostInfluential, pairChanges, pearson, rollingCorrelation } from '../markets/js/analytics/correlation.js';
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

// Horizons (DECISIONS.md D-036), checked against scipy on the last w changes and against
// pandas rolling(w).corr().iloc[-1]; leave-one-out against scipy by brute force.
describe('correlation horizons match scipy and pandas', () => {
    const H = REFERENCE.horizons;
    const readings = horizonCorrelations(C.keys, C.x, C.y, H.firstKey, H.readings.map((reading) => reading.window));

    it('gives the latest reading at each horizon, its interval, N and dates', () => {
        H.readings.filter((reference) => reference.r !== undefined).forEach((reference) => {
            const reading = readings.find((item) => item.window === reference.window);
            close(reading.r, reference.r);
            close(reading.r, reference.rollingLast);
            close(reading.interval.lower, reference.lower);
            close(reading.interval.upper, reference.upper);
            expect([reading.n, reading.fromKey, reading.toKey]).toEqual([reference.n, reference.fromKey, reference.toKey]);
        });
    });

    it('agrees with the last point of the rolling chart for the same window', () => {
        [13, 26, 52].forEach((window) => {
            const rolling = rollingCorrelation(C.keys, C.x, C.y, window);
            const reading = readings.find((item) => item.window === window);
            expect(reading.r).toBe(rolling[rolling.length - 1].r);
            expect(reading.toKey).toBe(rolling[rolling.length - 1].key);
        });
    });

    it('marks a window that uses the whole sample, and withholds windows that are too short or too long', () => {
        expect(readings.find((item) => item.window === 156)).toMatchObject({ wholeSample: true, fromKey: H.firstKey });
        expect(readings.find((item) => item.window === 200)).toMatchObject({ r: null, reason: 'sample-too-short', n: 156 });
        expect(readings.find((item) => item.window === 8)).toMatchObject({ r: null, reason: 'too-short', minN: 10 });
    });

    it('shows that the full-sample r is not the average of the rolling readings', () => {
        close(meanRolling(rollingCorrelation(C.keys, C.x, C.y, 26)), H.rollingMean26);
        close(pearson(C.x, C.y), H.full);
        expect(Math.abs(H.rollingMean26 - H.full)).toBeGreaterThan(0.005);
        const W = H.worked;
        close(pearson(W.x.slice(0, 3), W.y.slice(0, 3)), W.first);
        close(pearson(W.x.slice(3), W.y.slice(3)), W.second);
        close(pearson(W.x, W.y), W.full);
    });

    it('finds the most influential week as brute-force leave-one-out does', () => {
        const most = mostInfluential(C.keys, C.x, C.y);
        expect([most.index, most.key]).toEqual([H.mostInfluential.index, H.mostInfluential.key]);
        close(most.r, H.mostInfluential.r);
        close(most.full, H.full);
    });
});
