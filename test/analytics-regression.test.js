import { describe, expect, it } from 'vitest';
import { pairChanges, pearson } from '../markets/js/analytics/correlation.js';
import { lagOneAutocorrelation, ols, studentTCdf, studentTQuantile, studentTTwoSided } from '../markets/js/analytics/regression.js';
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
    ['intercept', 'slope', 'seIntercept', 'seSlope', 'tIntercept', 'tSlope', 'r2', 'rss', 'tss', 'residualSE', 'tCritical', 'residualAutocorrelation']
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
        expect(ols([2, 2, 2, 2], [1, 2, 3, 4])).toBeNull();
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
