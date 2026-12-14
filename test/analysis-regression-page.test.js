import { describe, expect, it, vi } from 'vitest';
import { pairChanges } from '../markets/js/analytics/correlation.js';
import { ols } from '../markets/js/analytics/regression.js';
import { startAnalysisPage } from '../markets/js/analysis/page.js';
import { prepareRegression } from '../markets/js/analysis/prepare.js';
import { decimalsFor, describeAssumptions, describeQuotation, describeRegression, equationText, formatP } from '../markets/js/analysis/regression-view.js';
import { getIndicator } from '../markets/js/indicators.js';
import { jsonResponse, readProjectFile } from './fixtures.js';

// The regression section of the Analysis page (ROADMAP.md M3.3).
const TODAY = '2026-12-09';
const PAGE = readProjectFile('markets/analysis/index.html');
const REFERENCE = JSON.parse(readProjectFile('test/fixtures/analytics/analytics-reference.json'));

// Deterministic weekly series over two years (as in the correlation page tests).
function weeklySeries() {
    const start = Date.parse('2024-12-06T00:00:00Z');
    const yieldPts = [];
    const fxPts = [];
    const oilPts = [];
    let y = 4;
    let fx = 150;
    let oil = 75;
    for (let week = 0; week < 104; week += 1) {
        const date = new Date(start + week * 7 * 86400000).toISOString().slice(0, 10);
        const shock = Math.sin(week * 1.7) * 0.05 + Math.cos(week * 0.9) * 0.03;
        y += shock;
        fx *= 1 + shock * 0.08 + Math.sin(week * 2.3) * 0.004;
        oil *= 1 + Math.cos(week * 1.3) * 0.02;
        yieldPts.push([date, Number(y.toFixed(3))]);
        fxPts.push([date, Number(fx.toFixed(3))]);
        oilPts.push([date, Number(oil.toFixed(2))]);
    }
    return { us2y: yieldPts, usdjpy: fxPts, wti: oilPts };
}
const DATA = weeklySeries();
const series = (ids) => ids.map((id) => ({
    indicator: getIndicator(id), source: 'FRED', fetchedAt: '2026-12-09T10:00:00Z',
    points: DATA[id].map(([date, value]) => ({ date, value }))
}));

async function open(search) {
    document.documentElement.innerHTML = new DOMParser().parseFromString(PAGE, 'text/html').documentElement.innerHTML;
    const location = { hostname: 'vernacchio.live', href: 'https://vernacchio.live/markets/analysis/' + search, search, hash: '' };
    const history = { replaceState: vi.fn() };
    const fetchImpl = vi.fn(async (url) => {
        const id = new URL(url).searchParams.get('id');
        return jsonResponse({ id, source: 'FRED', fetchedAt: '2026-12-09T10:00:00Z', observations: DATA[id] });
    });
    await startAnalysisPage(document, location, { fetchImpl, now: () => Date.parse(TODAY + 'T12:00:00Z'), history });
    return history;
}
const text = (selector) => document.querySelector(selector)?.textContent.replace(/\s+/g, ' ').trim();
const lastUrl = (history) => history.replaceState.mock.calls.at(-1)[2];

// A prepared regression built from the five-point teaching example (bp changes, % returns).
function workedExample() {
    const worked = REFERENCE.regression.worked;
    return {
        frequency: { id: 'weekly', noun: 'week' },
        y: getIndicator('usdjpy'),
        x: getIndicator('us2y'),
        yMeasure: { unit: '%', noun: 'return', meta: { unit: 'percent', decimals: 2 } },
        xMeasure: { unit: 'bp', noun: 'change', meta: { unit: 'basis-points', decimals: 1 } },
        keys: ['2026-01-02', '2026-01-09', '2026-01-16', '2026-01-23', '2026-01-30'],
        xValues: worked.x,
        yValues: worked.y,
        firstKey: '2025-12-26',
        lastKey: '2026-01-30',
        model: ols(worked.x, worked.y),
        r: Math.sqrt(worked.r2)
    };
}

describe('regression preparation', () => {
    it('regresses y on x over the pair’s own aligned changes', () => {
        const prepared = prepareRegression(series(['us2y', 'usdjpy']), { frequency: 'weekly', y: 'usdjpy', x: 'us2y' });
        const changes = pairChanges({ points: series(['us2y'])[0].points, unit: 'percent' }, { points: series(['usdjpy'])[0].points, unit: 'fx-rate' }, 'weekly');
        expect(prepared.model.n).toBe(103);
        expect(prepared.model.df).toBe(101);
        expect(prepared.model.slope).toBe(ols(changes.x, changes.y).slope);
        expect(prepared.xMeasure.unit).toBe('bp');
        expect(prepared.yMeasure.unit).toBe('%');
        expect(prepared.model.r2).toBeCloseTo(prepared.r * prepared.r, 12);
    });

    it('refuses a series regressed on itself or a missing series', () => {
        expect(prepareRegression(series(['us2y', 'usdjpy']), { frequency: 'weekly', y: 'us2y', x: 'us2y' })).toBeNull();
        expect(prepareRegression(series(['us2y', 'usdjpy']), { frequency: 'weekly', y: 'wti', x: 'us2y' })).toBeNull();
    });
});

describe('regression reading', () => {
    it('puts the worked example into words with the right scaled slope, interval and p-value', () => {
        const reading = describeRegression(workedExample()).join(' ');
        // β = 0.061667 % per bp, so 0.62 percentage points per 10 bp; interval −0.0536 to 0.1287 per bp.
        expect(reading).toMatch(/was 10 bp higher was, on average, a week in which the USD\/JPY return was 0\.62 percentage points higher \(95% interval −0\.05 to \+1\.29 percentage points\)/);
        expect(reading).toMatch(/t-statistic is 2\.93 \(p = 0\.061\)/);
        expect(reading).toMatch(/about 6% of the time/);
        expect(reading).toMatch(/interval includes zero/);
        expect(reading).toMatch(/R² = 0\.74/);
        expect(reading).toMatch(/does not show that US 2Y moves USD\/JPY/);
        expect(reading).toMatch(/Nor is it a forecast/);
        expect(reading).not.toMatch(/\b(strong|weak|significant|robust|proves?)\b/i);
    });

    it('writes the estimated equation with each coefficient to the precision its standard error supports', () => {
        expect(equationText(workedExample())).toBe('USD/JPY return (%) = −0.042 + 0.062 × US 2Y change (bp) + residual');
        expect(decimalsFor(0.021)).toBe(3);
        expect(decimalsFor(0.0021)).toBe(4);
        expect(decimalsFor(2.1)).toBe(1);
        expect(formatP(0.0004)).toBe('< 0.001');
        expect(formatP(0.0611)).toBe('0.061');
    });

    it('checks autocorrelation against the sample and explains the quote convention', () => {
        const assumptions = describeAssumptions(workedExample()).join(' ');
        // Lag-1 autocorrelation −0.56 is inside ±2/√5 = ±0.89.
        expect(assumptions).toMatch(/lag-1 autocorrelation of the residuals is −0\.56, inside the rough ±0\.89 range/);
        expect(assumptions).toMatch(/Exogeneity/);
        expect(assumptions).toMatch(/Overlap/);
        expect(describeQuotation(workedExample())).toMatch(/USD\/JPY is yen per US dollar, so a rise means a stronger dollar/);
        const synthetic = REFERENCE.regression.synthetic;
        const flagged = describeAssumptions(Object.assign(workedExample(), { model: ols(synthetic.x, synthetic.y) })).join(' ');
        expect(flagged).toMatch(/is 0\.33, outside the rough ±0\.16 range expected by chance with N = 156/);
        expect(flagged).toMatch(/standard errors are probably too small/);
    });
});

describe('regression section on the page', () => {
    it('shows the equation, coefficients, fit, reading, charts and working for the default pair', async () => {
        await open('?s=us2y,usdjpy&p=5y&f=w&t=levels');
        expect(document.querySelector('[data-regression]')).not.toBeNull();
        expect(text('[data-regression-equation]')).toMatch(/^USD\/JPY return \(%\) = −?\d\.\d+ [+−] \d\.\d+ × US 2Y change \(bp\) \+ residual$/);
        const rows = [...document.querySelectorAll('[data-regression-coefficients] tbody tr')];
        expect(rows.map((row) => row.querySelector('th').textContent)).toEqual(['Intercept (α)', 'Slope (β)']);
        expect(rows[1].querySelectorAll('td')).toHaveLength(5);
        const stats = Object.fromEntries([...document.querySelectorAll('[data-regression-stats] div')]
            .map((row) => [row.querySelector('dt').textContent, row.querySelector('dd').textContent]));
        expect(stats['N (changes)']).toBe('103');
        expect(stats['Degrees of freedom']).toBe('101');
        expect(stats['R²']).toMatch(/^0\.\d\d$/);
        expect(text('[data-regression-reading]')).toMatch(/does not show that US 2Y moves USD\/JPY/);
        expect(text('[data-regression-quotation]')).toMatch(/yen per US dollar/);
        expect(document.querySelectorAll('.analysis__chart--scatter .chart__dot')).toHaveLength(103);
        expect(document.querySelector('.analysis__chart--scatter .chart__fit')).not.toBeNull();
        expect(document.querySelector('.analysis__chart--residuals svg')).not.toBeNull();
        expect(text('[data-regression-assumptions]')).toMatch(/lag-1 autocorrelation of the residuals/);
        expect(text('[data-regression-working]')).toMatch(/β = Sxy \/ Sxx = /);
        expect(document.querySelectorAll('[data-regression-working] tbody tr')).toHaveLength(5);
        expect(document.querySelector('[data-regression-working] a[download]').getAttribute('href')).toMatch(/^data:text\/csv/);
    });

    it('agrees with the correlation section: R² is r² for the same pair', async () => {
        await open('?s=us2y,usdjpy&p=5y&f=w&t=levels');
        const r = Number([...document.querySelectorAll('[data-correlation-stats] div')][0].querySelector('dd').textContent);
        const prepared = prepareRegression(series(['us2y', 'usdjpy']), { frequency: 'weekly', y: 'usdjpy', x: 'us2y' });
        expect(Math.abs(prepared.r - r)).toBeLessThan(0.005);
    });

    it('swaps y and x, and keeps the choice in the URL', async () => {
        const history = await open('?s=us2y,usdjpy&p=5y&f=w&t=levels');
        document.querySelector('[data-regression-swap]').click();
        await vi.waitFor(() => expect(lastUrl(history)).toBe('?s=us2y,usdjpy&p=5y&f=w&t=levels&r=us2y,usdjpy'));
        await vi.waitFor(() => expect(text('[data-regression-equation]')).toMatch(/^US 2Y change \(bp\) = .* × USD\/JPY return \(%\) \+ residual$/));
    });

    it('reads the roles from the URL and avoids regressing a series on itself', async () => {
        const history = await open('?s=us2y,usdjpy,wti&p=5y&f=w&t=levels&r=wti,us2y');
        expect(text('[data-regression-equation]')).toMatch(/^WTI return \(%\) = .* × US 2Y change \(bp\)/);
        expect(document.querySelector('[data-regression-quotation]')).toBeNull();
        const y = document.querySelector('[data-regression-y]');
        y.value = 'us2y';
        y.dispatchEvent(new Event('change'));
        await vi.waitFor(() => expect(lastUrl(history)).toBe('?s=us2y,usdjpy,wti&p=5y&f=w&t=levels&r=us2y,wti'));
    });

    it('reports invalid roles from the URL and falls back to the default', async () => {
        await open('?s=us2y,usdjpy&f=w&r=us2y,us2y');
        expect(text('[data-analysis-notice]')).toMatch(/regression must use two different selected series/);
        expect(text('[data-regression-equation]')).toMatch(/^USD\/JPY return/);
    });

    it('mentions asynchronous timing at daily frequency', async () => {
        await open('?s=us2y,usdjpy&p=1y&f=d&t=levels');
        expect(text('[data-regression-assumptions]')).toMatch(/Timing: daily FRED values are recorded at different times of day/);
    });

    it('asks for a second series when only one is selected', async () => {
        await open('?s=us2y');
        expect(document.querySelector('[data-regression]')).toBeNull();
        expect(text('[data-analysis-second-series]')).toMatch(/Choose a second series/);
    });
});

describe('regression teaching notes', () => {
    const page = new DOMParser().parseFromString(PAGE, 'text/html');
    const explainers = [...page.querySelectorAll('.analysis__explainer')];
    const note = (title) => explainers.find((node) => node.querySelector('summary').textContent.startsWith(title))?.textContent.replace(/\s+/g, ' ');

    it('covers every topic in the M3.3 teaching layer', () => {
        ['Regression: what it asks', 'OLS:', 'Slope and intercept', 'Residuals', 'R²', 'Standard errors and confidence intervals',
            't-statistics and p-values', 'Sample size and degrees of freedom', 'The assumptions behind the standard errors', 'Applying it']
            .forEach((title) => expect(note(title), title).toBeTruthy());
        expect(note('Regression: what it asks')).toMatch(/Association, causation and prediction/);
    });

    it('quotes worked figures that agree with statsmodels', () => {
        const worked = REFERENCE.regression.worked;
        const round = (value, decimals) => value.toFixed(decimals).replace('-', '−');
        expect(note('OLS:')).toContain('β = 3.70 / 60 = ' + round(worked.slope, 4));
        expect(note('OLS:')).toContain('α = 0.02 − 0.0617 × 1 = ' + round(worked.intercept, 4));
        expect(note('OLS:')).toContain('The fitted values are ' + worked.fitted.slice(0, 4).map((v) => round(v, 3)).join(', ') + ' and ' + round(worked.fitted[4], 3));
        expect(note('Residuals')).toContain('so s = √(0.0798 / 3) = ' + round(worked.residualSE, 3));
        expect(note('R²')).toContain('TSS = ' + round(worked.tss, 3) + ' and RSS = ' + round(worked.rss, 4));
        expect(note('R²')).toContain('= ' + round(worked.r2, 2) + '.');
        expect(note('Standard errors')).toContain('= 0.163 / 7.75 = ' + round(worked.seSlope, 4));
        expect(note('Standard errors')).toContain('= ' + round(worked.seIntercept, 4) + '.');
        expect(note('Standard errors')).toContain('t* = ' + round(worked.tCritical, 2));
        expect(note('Standard errors')).toContain('from −0.005 to ' + round(worked.ciSlope[1], 3));
        expect(round(worked.ciSlope[0], 3)).toBe('−0.005');
        expect(note('t-statistics')).toContain('t = 0.0617 / 0.0211 = ' + round(worked.tSlope, 2));
        expect(note('t-statistics')).toContain('p = ' + round(worked.pSlope, 3));
    });
});

