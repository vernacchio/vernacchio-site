import { describe, expect, it } from 'vitest';
import { createRandom, simulateAr1 } from '../markets/js/analytics/random.js';
import { adf, defaultMaxLag, leastSquares, mackinnonCritical, mackinnonP, normalCdf } from '../markets/js/analytics/unitroot.js';
import { readProjectFile } from './fixtures.js';

// The augmented Dickey–Fuller test against statsmodels (test/fixtures/analytics/gen_unitroot_fixtures.py),
// and the seeded generator for the teaching simulations (ROADMAP.md M8, topic 4).
const REFERENCE = JSON.parse(readProjectFile('test/fixtures/analytics/unitroot-reference.json'));

describe('the normal distribution and MacKinnon tables', () => {
    it('matches scipy norm.cdf to double precision', () => {
        REFERENCE.normalCdf.forEach(({ x, p }) => {
            expect(Math.abs(normalCdf(x) - p)).toBeLessThanOrEqual(Math.max(1e-14, Math.abs(p) * 1e-12));
        });
    });

    it('matches statsmodels mackinnonp and mackinnoncrit', () => {
        ['c', 'ct'].forEach((regression) => {
            REFERENCE.mackinnonp[regression].forEach(({ stat, p }) => expect(mackinnonP(stat, regression)).toBeCloseTo(p, 12));
            REFERENCE.mackinnoncrit[regression].forEach(({ nobs, values }) => {
                const critical = mackinnonCritical(regression, nobs);
                expect(critical['1%']).toBeCloseTo(values[0], 12);
                expect(critical['5%']).toBeCloseTo(values[1], 12);
                expect(critical['10%']).toBeCloseTo(values[2], 12);
            });
        });
        expect(mackinnonCritical('c')['5%']).toBe(-2.86154);
    });
});

describe('least squares', () => {
    it('recovers an exact linear relationship and flags dependent columns', () => {
        const x1 = [1, 2, 3, 4, 5, 6];
        const x2 = [2, 1, 4, 3, 6, 5];
        const y = x1.map((v, i) => 3 + 2 * v - 0.5 * x2[i]);
        const fit = leastSquares(y, [x1.map(() => 1), x1, x2]);
        expect(fit.beta[0]).toBeCloseTo(3, 10);
        expect(fit.beta[1]).toBeCloseTo(2, 10);
        expect(fit.beta[2]).toBeCloseTo(-0.5, 10);
        expect(fit.rss).toBeLessThan(1e-20);
        expect(leastSquares(y, [x1, x1.map((v) => 2 * v)])).toBeNull();
    });
});

describe('the augmented Dickey–Fuller test against statsmodels adfuller', () => {
    Object.entries(REFERENCE.results).forEach(([name, cases]) => {
        it(name, () => {
            const series = REFERENCE.series[name];
            cases.forEach((expected) => {
                const result = adf(series, { regression: expected.regression, maxLag: expected.maxlag, autolag: expected.autolag });
                const label = name + ' ' + expected.regression + ' ' + expected.autolag + ' ' + expected.maxlag;
                expect(result.usedLag, label).toBe(expected.usedlag);
                expect(result.nobs, label).toBe(expected.nobs);
                expect(result.statistic, label).toBeCloseTo(expected.statistic, 9);
                expect(result.pValue, label).toBeCloseTo(expected.pvalue, 9);
                ['1%', '5%', '10%'].forEach((level) => expect(result.criticalValues[level], label).toBeCloseTo(expected.critical[level], 12));
                if (expected.icbest === null) expect(result.icBest).toBeNull();
                else expect(result.icBest, label).toBeCloseTo(expected.icbest, 7);
            });
        });
    });

    it('uses the default maximum lag of statsmodels', () => {
        expect(defaultMaxLag(250)).toBe(16);
        expect(defaultMaxLag(520)).toBe(19);
        expect(defaultMaxLag(30, 'ct')).toBe(9);
        expect(adf(REFERENCE.series.randomWalk).maxLag).toBe(16);
    });

    it('reproduces the worked example', () => {
        const worked = REFERENCE.worked;
        const result = adf(worked.y, { maxLag: 0, autolag: null });
        expect(result.gamma).toBeCloseTo(worked.gamma, 12);
        expect(result.seGamma).toBeCloseTo(worked.seGamma, 12);
        expect(result.statistic).toBeCloseTo(worked.statistic, 12);
        expect(result.rss).toBeCloseTo(worked.rss, 12);
        expect(result.coefficients[0]).toBeCloseTo(worked.alpha, 12);
        expect(result.pValue).toBeCloseTo(worked.pvalue, 12);
        expect(result.criticalValues['5%']).toBeCloseTo(worked.critical[1], 12);
    });

    it('refuses constant, too-short or unsupported inputs', () => {
        expect(adf([1, 1, 1, 1, 1, 1])).toBeNull();
        expect(adf([1, 2, 3])).toBeNull();
        expect(adf(REFERENCE.series.short, { regression: 'n' })).toBeNull();
        expect(adf(REFERENCE.series.short, { maxLag: 14 })).toBeNull();
    });
});

describe('the seeded generator', () => {
    it('repeats exactly for a seed and differs between seeds', () => {
        const a = createRandom(42);
        const b = createRandom(42);
        const first = Array.from({ length: 5 }, () => a.uniform());
        expect(Array.from({ length: 5 }, () => b.uniform())).toEqual(first);
        expect(createRandom(43).uniform()).not.toBe(first[0]);
        first.forEach((u) => expect(u >= 0 && u < 1).toBe(true));
        expect(simulateAr1({ phi: 0.9, n: 50, seed: 7 })).toEqual(simulateAr1({ phi: 0.9, n: 50, seed: 7 }));
    });

    it('draws standard normals with the right moments', () => {
        const random = createRandom(20261218);
        const draws = Array.from({ length: 200000 }, () => random.normal());
        const mean = draws.reduce((s, v) => s + v, 0) / draws.length;
        const variance = draws.reduce((s, v) => s + (v - mean) ** 2, 0) / (draws.length - 1);
        expect(Math.abs(mean)).toBeLessThan(0.01);
        expect(Math.abs(variance - 1)).toBeLessThan(0.01);
        expect(draws.filter((v) => Math.abs(v) > 1.959964).length / draws.length).toBeCloseTo(0.05, 2);
    });

    it('simulates AR(1) series whose ADF results behave as theory says', () => {
        // Under a unit root the 5% test should reject about 5% of the time; for phi = 0.5 almost always.
        const rejections = (phi) => {
            let count = 0;
            for (let seed = 1; seed <= 400; seed += 1) {
                const result = adf(simulateAr1({ phi, n: 250, seed }), { maxLag: 0, autolag: null });
                if (result.statistic < result.criticalValues['5%']) count += 1;
            }
            return count / 400;
        };
        expect(rejections(1)).toBeGreaterThan(0.02);
        expect(rejections(1)).toBeLessThan(0.09);
        expect(rejections(0.5)).toBe(1);
    });
});
