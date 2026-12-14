import { describe, expect, it } from 'vitest';
import { pairChanges, pearson } from '../markets/js/analytics/correlation.js';
import { lagOneAutocorrelation, ols, regressionByYear, studentTCdf, studentTQuantile, studentTTwoSided } from '../markets/js/analytics/regression.js';
import { changesFor } from '../markets/js/analytics/transforms.js';
import { readProjectFile } from './fixtures.js';

// Checked against statsmodels OLS (conventional standard errors), statsmodels acf
// and scipy.stats.t (test/fixtures/analytics/gen_fixtures.py; ROADMAP.md M3.3).
const REFERENCE = JSON.parse(readProjectFile('test/fixtures/analytics/analytics-reference.json'));
const R = REFERENCE.regression;
const TOLERANCE = 1e-9;
const close = (actual, expected, tolerance = TOLERANCE) => expect(Math.abs(actual - expected)).toBeLessThan(tolerance);
// p-values can be tiny, so compare them relative to their size as well as absolutely.
const closeRelative = (actual, expected) => expect(Math.abs(actual - expected)).toBeLessThanOrEqual(1e-9 * Math.abs(expected) + 1e-15);

function expectMatches(model, reference) {
    expect(model.n).toBe(reference.n);
    expect(model.df).toBe(reference.df);
    ['intercept', 'slope', 'seIntercept', 'seSlope', 'tIntercept', 'tSlope', 'r2', 'rss', 'tss', 'residualSE', 'tCritical',
        'residualAutocorrelation', 'explanatoryAutocorrelation', 'sdX', 'sdY']
        .forEach((key) => close(model[key], reference[key]));
    closeRelative(model.pSlope, reference.pSlope);
    closeRelative(model.pIntercept, reference.pIntercept);
    close(model.ciSlope.lower, reference.ciSlope[0]);
    close(model.ciSlope.upper, reference.ciSlope[1]);
    close(model.ciIntercept.lower, reference.ciIntercept[0]);
    close(model.ciIntercept.upper, reference.ciIntercept[1]);
    model.fitted.forEach((value, index) => close(value, reference.fitted[index]));
    model.residuals.forEach((value, index) => close(value, reference.residuals[index]));
}

describe('OLS matches statsmodels', () => {
    it('reproduces the five-point teaching example exactly', () => {
        const model = ols(R.worked.x, R.worked.y);
        expectMatches(model, R.worked);
        // The figures quoted in the page's worked example.
        close(model.sxy, 3.7);
        close(model.sxx, 60);
        close(model.slope, 3.7 / 60);
        close(model.intercept, 0.02 - 3.7 / 60);
    });

    it('reproduces a 156-week synthetic sample with autocorrelated errors', () => {
        expectMatches(ols(R.synthetic.x, R.synthetic.y), R.synthetic);
    });

    it('reproduces the regression on the weekly pipeline output (returns on bp changes)', () => {
        expectMatches(ols(R.pipelineWeekly.x, R.pipelineWeekly.y), R.pipelineWeekly);
    });

    it('reproduces a spurious regression: two independent random walks in levels, then in changes', () => {
        const levels = ols(R.pipelineWeeklyLevels.x, R.pipelineWeeklyLevels.y);
        expectMatches(levels, R.pipelineWeeklyLevels);
        const changes = ols(R.pipelineWeekly.x, R.pipelineWeekly.y);
        // Impressive in levels, nothing in changes: the illustration used in the teaching notes.
        expect(levels.r2).toBeGreaterThan(0.4);
        expect(levels.pSlope).toBeLessThan(1e-6);
        expect(levels.residualAutocorrelation).toBeGreaterThan(0.7);
        expect(changes.r2).toBeLessThan(0.05);
        expect(changes.pSlope).toBeGreaterThan(0.3);
    });

    it('gives the typical-move comparison: β × sd(x) / sd(y) is the correlation', () => {
        const model = ols(R.synthetic.x, R.synthetic.y);
        close(model.slope * model.sdX / model.sdY, pearson(R.synthetic.x, R.synthetic.y));
    });

    it('ties to correlation: R² = r² and β = r × sd(y) / sd(x)', () => {
        const { x, y } = R.synthetic;
        const model = ols(x, y);
        const r = pearson(x, y);
        close(model.r2, r * r);
        close(model.slope, r * Math.sqrt(model.syy / model.sxx));
        // Regressing x on y is a different line: the two slopes multiply to r², not 1.
        close(model.slope * ols(y, x).slope, r * r);
    });

    it('rescales with units: x in per cent instead of bp multiplies β by 100', () => {
        const { x, y } = R.synthetic;
        const model = ols(x.map((v) => v / 100), y);
        close(model.slope, R.synthetic.slope * 100, 1e-7);
        close(model.tSlope, R.synthetic.tSlope);
        close(model.r2, R.synthetic.r2);
    });

    it('returns null when a line cannot be estimated rather than inventing one', () => {
        expect(ols([1, 2], [3, 4])).toBeNull();
        expect(ols([], [])).toBeNull();
        expect(ols([2, 2, 2, 2], [1, 2, 3, 4])).toBeNull();
    });

    it('handles a y that does not vary: a flat line, no R² and no test statistics', () => {
        const model = ols([1, 2, 3, 4, 5], [7, 7, 7, 7, 7]);
        expect(model.slope).toBe(0);
        expect(model.r2).toBeNull();
        expect(model.tSlope).toBeNull();
        expect(model.pSlope).toBeNull();
    });

    it('estimates with the smallest possible sample (one degree of freedom)', () => {
        const model = ols([1, 2, 4], [1, 3, 2]);
        expect(model.df).toBe(1);
        expect(Number.isFinite(model.pSlope)).toBe(true);
        close(model.tCritical, 12.706204736174698, 1e-8);
    });

    it('stays fast and finite on a large daily sample', () => {
        let seed = 7;
        const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
        const x = Array.from({ length: 10000 }, () => random() * 10);
        const y = x.map((value) => 0.03 * value + random());
        const start = performance.now();
        const model = ols(x, y);
        expect(performance.now() - start).toBeLessThan(200);
        expect(Number.isFinite(model.seSlope) && Number.isFinite(model.pSlope)).toBe(true);
    });

    it('flips the slope’s sign when an FX quote is turned over (exactly for log returns)', () => {
        const x = R.synthetic.x.slice(0, 60);
        let price = 1.25;
        const prices = [price];
        x.forEach((change, index) => { price *= 1 + 0.0004 * change + 0.002 * Math.sin(index); prices.push(price); });
        const rates = [4];
        x.forEach((change) => rates.push(rates.at(-1) + change / 100));
        const dx = changesFor(rates, 'percent');
        const direct = ols(dx, changesFor(prices, 'fx-rate')).slope;
        const inverted = ols(dx, changesFor(prices.map((p) => 1 / p), 'fx-rate')).slope;
        expect(Math.sign(inverted)).toBe(-Math.sign(direct));
        expect(Math.abs(inverted / direct + 1)).toBeLessThan(0.02);
        const logReturns = (series) => series.slice(1).map((p, i) => 100 * Math.log(p / series[i]));
        close(ols(dx, logReturns(prices.map((p) => 1 / p))).slope, -ols(dx, logReturns(prices)).slope, 1e-12);
    });

    it('reports a perfect fit without dividing by zero', () => {
        const model = ols([1, 2, 3, 4], [3, 5, 7, 9]);
        close(model.slope, 2);
        close(model.intercept, 1);
        expect(model.r2).toBe(1);
        expect(model.tSlope).toBeNull();
        expect(model.pSlope).toBeNull();
    });

    it('works end to end from aligned series to coefficients', () => {
        const weekly = REFERENCE.frequencies.weekly;
        const changes = pairChanges(
            { points: REFERENCE.inputs.rate, unit: 'percent' },
            { points: REFERENCE.inputs.price, unit: 'fx-rate' },
            'weekly'
        );
        expect(changes.x.length).toBe(weekly.rateChangesBp.length);
        expectMatches(ols(changes.x, changes.y), R.pipelineWeekly);
    });
});

describe('regression by calendar year matches statsmodels', () => {
    const B = R.byYear;

    it('fits each year on its own, with its own N, period, slope and interval', () => {
        const years = regressionByYear(B.keys, B.x, B.y, B.minN);
        expect(years.map((year) => year.year)).toEqual(B.years.map((year) => year.year));
        years.forEach((year, index) => {
            const reference = B.years[index];
            expect(year.n).toBe(reference.n);
            expect(year.firstKey).toBe(reference.firstKey);
            expect(year.lastKey).toBe(reference.lastKey);
            close(year.model.slope, reference.slope);
            close(year.model.seSlope, reference.seSlope);
            close(year.model.ciSlope.lower, reference.ciSlope[0]);
            close(year.model.ciSlope.upper, reference.ciSlope[1]);
            closeRelative(year.model.pSlope, reference.pSlope);
            close(year.model.r2, reference.r2);
        });
        expectMatches(ols(B.x, B.y), B.full);
    });

    it('gives no line for a year with too few changes, rather than an unreliable one', () => {
        const keys = B.keys.slice(0, 70);
        const years = regressionByYear(keys, B.x.slice(0, 70), B.y.slice(0, 70), 20);
        expect(years.map((year) => [year.year, year.n])).toEqual([['2023', 52], ['2024', 18]]);
        expect(years[0].model).not.toBeNull();
        expect(years[1].model).toBeNull();
    });
});

describe('Student t distribution matches scipy', () => {
    it('gives the CDF and two-sided p-values', () => {
        REFERENCE.tDistribution.cases.forEach((item) => {
            closeRelative(studentTTwoSided(item.t, item.df), item.twoSided);
            close(studentTCdf(item.t, item.df), item.cdf, 1e-12);
        });
    });

    it('gives quantiles, including the 97.5% critical values used for 95% intervals', () => {
        REFERENCE.tDistribution.quantiles.forEach((item) => {
            close(studentTQuantile(item.p, item.df), item.q, 1e-9 * Math.max(1, Math.abs(item.q)));
            close(studentTQuantile(1 - item.p, item.df), -item.q, 1e-9 * Math.max(1, Math.abs(item.q)));
        });
        // With many degrees of freedom the t distribution approaches the normal: 1.96.
        close(studentTQuantile(0.975, 1e7), 1.959963984540054, 1e-6);
    });
});

describe('residual autocorrelation', () => {
    it('is strongly positive for a trend and strongly negative for an alternating series', () => {
        expect(lagOneAutocorrelation([1, 2, 3, 4, 5, 6, 7, 8])).toBeGreaterThan(0.5);
        expect(lagOneAutocorrelation([1, -1, 1, -1, 1, -1])).toBeLessThan(-0.5);
        expect(lagOneAutocorrelation([1, 1, 1])).toBeNull();
    });
});
