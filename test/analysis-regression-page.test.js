import { describe, expect, it, vi } from 'vitest';
import { pairChanges } from '../markets/js/analytics/correlation.js';
import { ols } from '../markets/js/analytics/regression.js';
import { startAnalysisPage } from '../markets/js/analysis/page.js';
import { pairRationale, WORKED_EXAMPLES } from '../markets/js/analysis/pairs.js';
import { periodsBetween, prepareRegression } from '../markets/js/analysis/prepare.js';
import { decimalsFor, describeAssumptions, describeByYear, describeQuotation, describeRegression, equationTex, equationText, formatP, precise, regressionProblem, texPrecise, workedCalculation } from '../markets/js/analysis/regression-view.js';
import { renderMath } from '../markets/js/ui/math.js';
import { getIndicator } from '../markets/js/indicators.js';
import { jsonResponse, readProjectFile } from './fixtures.js';
import { readableText } from './math-text.js';

// Strips the \( \) delimiters from the reading functions' strings, to compare with readableText().
const plain = (value) => value.replace(/\\[()[\]]/g, '').replace(/\s+/g, ' ');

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

async function open(search, { data = DATA, hash = '' } = {}) {
    document.documentElement.innerHTML = new DOMParser().parseFromString(PAGE, 'text/html').documentElement.innerHTML;
    const location = { hostname: 'vernacchio.live', href: 'https://vernacchio.live/markets/analysis/' + search + hash, search, hash };
    const history = { replaceState: vi.fn() };
    const fetchImpl = vi.fn(async (url) => {
        const id = new URL(url).searchParams.get('id');
        return jsonResponse({ id, source: 'FRED', fetchedAt: '2026-12-09T10:00:00Z', observations: data[id] });
    });
    await startAnalysisPage(document, location, { fetchImpl, now: () => Date.parse(TODAY + 'T12:00:00Z'), history });
    return history;
}
const text = (selector) => readableText(document.querySelector(selector));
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
        const reading = plain(describeRegression(workedExample()).join(' '));
        // β = 0.061667 % per bp, so 0.62 percentage points per 10 bp; interval −0.0536 to 0.1287 per bp.
        expect(reading).toMatch(/was 10 bp higher was, on average, a week in which the USD\/JPY return was 0\.62 percentage points higher \(95% interval −0\.05 to \+1\.29 percentage points\)/);
        expect(reading).toMatch(/t-statistic is t = 2\.93 \(p = 0\.061\)/);
        expect(reading).toMatch(/about 6% of the time/);
        expect(reading).toMatch(/interval includes zero/);
        expect(reading).toMatch(/R\^2 = 0\.74/);
        expect(reading).toMatch(/not evidence that US 2Y moves USD\/JPY/);
        expect(reading).toMatch(/reverse causality/);
        expect(reading).toMatch(/A p-value is not the probability that the slope is zero/);
        // Typical size: β·s_x = 0.0617 × 3.873 = 0.239%, against s_y = 0.277%: |r| = 86%.
        expect(reading).toMatch(/Typical size: a typical week’s move in US 2Y \(one standard deviation, s_x = 3\.9 bp\) corresponds, on the line, to a USD\/JPY return 0\.24% higher, against a typical week’s move in USD\/JPY of s_y = 0\.28%: about 86% of it/);
        expect(reading).toMatch(/That ratio, \|\\hat\{\\beta\}\|\\, s_x \/ s_y, equals the size of the correlation, \|r\|: it compares typical moves, where R\^2 compares variances/);
        expect(reading).toMatch(/That is \\hat\{\\beta\} = 0\.062% per bp, multiplied by 10/);
        expect(reading).toMatch(/Nor is it a forecast/);
        expect(reading).not.toMatch(/\b(strong|weak|significant|robust|proves?)\b/i);
    });

    it('writes the estimated equation with each coefficient to the precision its standard error supports', () => {
        expect(equationText(workedExample())).toBe('USD/JPY return (%) = −0.042 + 0.062 × US 2Y change (bp) + residual');
        expect(equationTex(workedExample())).toBe('y_t = -0.042 + 0.062\\, x_t + e_t');
        expect(texPrecise(-1.234e-7)).toBe('-1.23 \\times 10^{-7}');
        expect(decimalsFor(0.021)).toBe(3);
        expect(decimalsFor(0.0021)).toBe(4);
        expect(decimalsFor(2.1)).toBe(1);
        expect(formatP(0.0004)).toBe('< 0.001');
        expect(formatP(0.0611)).toBe('0.061');
    });

    it('checks autocorrelation against the sample and explains the quote convention', () => {
        const assumptions = plain(describeAssumptions(workedExample()).join(' '));
        // Lag-1 autocorrelation −0.56 is inside ±2/√5 = ±0.89.
        expect(assumptions).toMatch(/lag-1 autocorrelation of the residuals is \\hat\{\\rho\}_e = -0\.56, inside the rough \\pm 2\/\\sqrt\{N\} = \\pm 0\.89 range that independent errors would usually stay within with N = 5\. That is consistent with uncorrelated errors but does not prove them/);
        expect(assumptions).toMatch(/Exogeneity: .*confounding.*reverse causality/);
        expect(assumptions).toMatch(/Non-overlapping changes: .*None spans more than one week/);
        expect(assumptions).toMatch(/Newey–West\) are not calculated here/);
        expect(assumptions).not.toMatch(/later update|coming soon/i);
        expect(describeQuotation(workedExample())).toMatch(/USD\/JPY is yen per US dollar, so a rise means a stronger dollar/);
        const synthetic = REFERENCE.regression.synthetic;
        const flagged = plain(describeAssumptions(Object.assign(workedExample(), { model: ols(synthetic.x, synthetic.y) })).join(' '));
        // C-1: outside the band is a warning, neutral on direction; x's own autocorrelation decides how much the slope's SE is affected.
        expect(flagged).toMatch(/is \\hat\{\\rho\}_e = 0\.33, outside the rough \\pm 2\/\\sqrt\{N\} = \\pm 0\.16 range that independent errors would usually stay within with N = 156/);
        expect(flagged).toMatch(/not a formal test, and on its own it does not say whether the standard errors are too small or too large/);
        expect(flagged).toMatch(/lag-1 autocorrelation of US 2Y’s changes is \\hat\{\\rho\}_x = 0\.05, close to zero, so the slope’s standard error may be little affected, although this check cannot establish that/);
        expect(flagged).not.toMatch(/probably too small|effective sample/);
        // Levels of two unrelated random walks: x is itself autocorrelated, so the direction is left open.
        const levels = REFERENCE.regression.pipelineWeeklyLevels;
        const wandering = describeAssumptions(Object.assign(workedExample(), { model: ols(levels.x, levels.y) })).join(' ');
        expect(wandering).toMatch(/could be noticeably too small or too large; the direction depends on the signs/);
    });
});

describe('regression section on the page', () => {
    it('shows the equation, coefficients, fit, reading, charts and working for the default pair', async () => {
        await open('?s=us2y,usdjpy&p=5y&f=w&t=levels');
        expect(document.querySelector('[data-regression]')).not.toBeNull();
        expect(text('[data-regression-equation]')).toMatch(/^y_t = -?\d\.\d+ [+-] \d\.\d+\\, x_t \+ e_t ?y_t: the weekly USD\/JPY return, in %, in week t; ?x_t: the weekly US 2Y change, in bp, in the same week; ?e_t: the residual/);
        expect(document.querySelector('[data-regression-equation] .math--display .katex-mathml math')).not.toBeNull();
        const rows = [...document.querySelectorAll('[data-regression-coefficients] tbody tr')];
        expect(rows.map((row) => readableText(row.querySelector('th a.analysis__term')))).toEqual(['Intercept \\hat{\\alpha}', 'Slope \\hat{\\beta}']);
        expect(rows.map((row) => row.querySelector('.analysis__unit').textContent)).toEqual(['%', '% per bp']);
        expect(rows[1].querySelectorAll('td')).toHaveLength(5);
        const stats = Object.fromEntries([...document.querySelectorAll('[data-regression-stats] div')]
            .map((row) => [readableText(row.querySelector('dt')), row.querySelector('dd').textContent]));
        expect(stats['N (changes)']).toBe('103');
        expect(stats['Degrees of freedom']).toBe('101');
        expect(stats['R^2']).toMatch(/^0\.\d\d$/);
        expect(text('[data-regression-reading]')).toMatch(/not evidence that US 2Y moves USD\/JPY/);
        expect(text('[data-regression-quotation]')).toMatch(/yen per US dollar/);
        expect(document.querySelectorAll('.analysis__chart--scatter .chart__dot')).toHaveLength(103);
        expect(document.querySelector('.analysis__chart--scatter .chart__fit')).not.toBeNull();
        expect(document.querySelector('.analysis__chart--residuals svg')).not.toBeNull();
        expect(text('[data-regression-assumptions]')).toMatch(/lag-1 autocorrelation of the residuals/);
        expect(text('[data-regression-working]')).toMatch(/\\hat\{\\beta\} = S_\{xy\} \/ S_\{xx\} = /);
        expect(document.querySelectorAll('[data-regression-working] tbody tr')).toHaveLength(5);
        expect(document.querySelector('[data-regression-observations] a[download]').getAttribute('href')).toMatch(/^data:text\/csv/);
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
        await vi.waitFor(() => expect(text('[data-regression-equation]')).toMatch(/y_t: the weekly US 2Y change, in bp.*x_t: the weekly USD\/JPY return, in %/));
    });

    it('reads the roles from the URL and avoids regressing a series on itself', async () => {
        const history = await open('?s=us2y,usdjpy,wti&p=5y&f=w&t=levels&r=wti,us2y');
        expect(text('[data-regression-equation]')).toMatch(/y_t: the \w+ WTI return, in %.*x_t: the \w+ US 2Y change, in bp/);
        expect(document.querySelector('[data-regression-quotation]')).toBeNull();
        const y = document.querySelector('[data-regression-y]');
        y.value = 'us2y';
        y.dispatchEvent(new Event('change'));
        await vi.waitFor(() => expect(lastUrl(history)).toBe('?s=us2y,usdjpy,wti&p=5y&f=w&t=levels&r=us2y,wti'));
    });

    it('reports invalid roles from the URL and falls back to the default', async () => {
        await open('?s=us2y,usdjpy&f=w&r=us2y,us2y');
        expect(text('[data-analysis-notice]')).toMatch(/regression must use two different selected series/);
        expect(text('[data-regression-equation]')).toMatch(/y_t: the \w+ USD\/JPY return/);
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


// Variants of the deterministic data for edge cases.
function variant(changes) {
    return Object.assign({}, DATA, changes);
}
const NEGATIVE = variant({
    usdjpy: DATA.us2y.map(([date], index) => [date, Number((150 * (1 - 0.01 * Math.sin(index * 1.7) - 0.006 * Math.cos(index * 0.9) + 0.001 * index / 104)).toFixed(3))])
});
const flatFx = (data) => variant({ usdjpy: data.usdjpy.map(([date]) => [date, 150]) });
const flatYield = (data) => variant({ us2y: data.us2y.map(([date]) => [date, 4]) });
const SHORT = variant({ us2y: DATA.us2y.slice(-8), usdjpy: DATA.usdjpy.slice(-8) });

describe('regression edge cases', () => {
    it('explains why no line is drawn: no common periods, too few changes, a flat x, a flat y', async () => {
        const apart = series(['us2y', 'usdjpy']);
        apart[1].points = apart[1].points.map((point) => ({ date: point.date.replace(/^202[456]/, (year) => String(Number(year) - 4)), value: point.value }));
        const disjoint = prepareRegression(apart, { frequency: 'weekly', y: 'usdjpy', x: 'us2y' });
        expect(regressionProblem(disjoint)).toMatch(/no weeks in common/);

        await open('?s=us2y,usdjpy&p=5y&f=w&t=levels', { data: SHORT });
        expect(text('[data-regression-problem]')).toMatch(/only 7 common changes, too few/);
        expect(document.querySelector('[data-regression-equation]')).toBeNull();
        expect(document.querySelector('[data-back-to-results]').hidden).toBe(true);

        await open('?s=us2y,usdjpy&p=5y&f=w&t=levels', { data: flatYield(DATA) });
        expect(text('[data-regression-problem]')).toMatch(/US 2Y did not change in any week of this sample, so no line can be fitted/);

        await open('?s=us2y,usdjpy&p=5y&f=w&t=levels', { data: flatFx(DATA) });
        expect(text('[data-regression-problem]')).toMatch(/USD\/JPY did not change in any week of this sample, so there is nothing for a line to explain/);
    });

    it('shows a perfect fit without inventing standard errors (E-1)', () => {
        const x = [1, -2, 3, 0.5, -1, 2];
        const prepared = Object.assign(workedExample(), {
            keys: ['2026-01-02', '2026-01-09', '2026-01-16', '2026-01-23', '2026-01-30', '2026-02-06'],
            xValues: x, yValues: x.map((value) => 0.5 * value), model: ols(x, x.map((value) => 0.5 * value))
        });
        let working;
        expect(() => { working = workedCalculation(prepared); }).not.toThrow();
        expect(readableText(working)).toMatch(/Not defined here: every point lies on the line \(\\RSS = 0\)/);
        expect(precise(null)).toBe('—');
    });

    it('reads a negative slope as lower and puts the line label at the falling line’s higher, left end', async () => {
        await open('?s=us2y,usdjpy&p=5y&f=w&t=levels', { data: NEGATIVE });
        const prepared = prepareRegression(series(['us2y']).concat([{ indicator: getIndicator('usdjpy'), points: NEGATIVE.usdjpy.map(([date, value]) => ({ date, value })) }]),
            { frequency: 'weekly', y: 'usdjpy', x: 'us2y' });
        expect(prepared.model.slope).toBeLessThan(0);
        expect(text('[data-regression-reading]')).toMatch(/a week in which the USD\/JPY return was \d+\.\d+ percentage points lower/);
        expect(document.querySelector('.analysis__chart--scatter .chart__fit-label').getAttribute('text-anchor')).toBe('start');
        await open('?s=us2y,usdjpy&p=5y&f=w&t=levels');
        expect(document.querySelector('.analysis__chart--scatter .chart__fit-label').getAttribute('text-anchor')).toBe('end');
    });

    it('counts changes that span more than one period', () => {
        expect(periodsBetween('2026-01-02', '2026-01-09', 'weekly')).toBe(1);
        expect(periodsBetween('2026-01-02', '2026-01-16', 'weekly')).toBe(2);
        expect(periodsBetween('2026-01-31', '2026-03-31', 'monthly')).toBe(2);
        expect(periodsBetween('2026-01-02', '2026-01-05', 'daily')).toBe(1);
        expect(periodsBetween('2026-01-02', '2026-01-06', 'daily')).toBe(2);
        const gappy = series(['us2y', 'usdjpy']);
        gappy[1].points = gappy[1].points.filter((point, index) => index !== 50 && index !== 70);
        const prepared = prepareRegression(gappy, { frequency: 'weekly', y: 'usdjpy', x: 'us2y' });
        expect(prepared.spanning).toBe(2);
        expect(describeAssumptions(prepared).join(' ')).toMatch(/2 of the 101 changes span more than one week, because a week was missing from one series/);
    });
});

describe('regression wording rules', () => {
    it('flags a small sample in words, and not a large one', async () => {
        expect(describeRegression(workedExample())[0]).toMatch(/This is a small sample: the intervals are wide/);
        await open('?s=us2y,usdjpy&p=5y&f=w&t=levels');
        expect(text('[data-regression-reading]')).not.toMatch(/small sample/);
    });

    it('shows three decimals when two would make the autocorrelation and its band look equal', () => {
        const stub = (rho, n) => Object.assign(workedExample(), {
            model: Object.assign({}, workedExample().model, { residualAutocorrelation: rho, explanatoryAutocorrelation: 0.002, n })
        });
        // 2/√259 = 0.1243: −0.116 is inside, but both round to 0.12.
        expect(plain(describeAssumptions(stub(-0.116, 259))[0])).toMatch(/is \\hat\{\\rho\}_e = -0\.116, inside the rough \\pm 2\/\\sqrt\{N\} = \\pm 0\.124 range/);
        expect(plain(describeAssumptions(stub(-0.127, 520))[0])).toMatch(/is \\hat\{\\rho\}_e = -0\.13, outside the rough \\pm 2\/\\sqrt\{N\} = \\pm 0\.09 range/);
    });
});

describe('regression results: inspection, stability and links', () => {
    it('lists every observation, with a CSV whose column names carry the units', async () => {
        await open('?s=us2y,usdjpy&p=5y&f=w&t=levels');
        expect(document.querySelectorAll('[data-regression-observations] tbody tr')).toHaveLength(103);
        const href = document.querySelector('[data-regression-csv]').getAttribute('href');
        const csv = decodeURIComponent(href.replace(/^data:text\/csv;charset=utf-8,/, '')).trim().split('\n');
        expect(csv[0]).toBe('change_from,change_to,x_us2y_change_bp,y_usdjpy_return_pct,fitted_usdjpy_pct,residual_usdjpy_pct');
        expect(csv).toHaveLength(104);
        const [from, to, x, y, fitted, residual] = csv[1].split(',');
        expect(from < to).toBe(true);
        expect(Number(y) - Number(fitted)).toBeCloseTo(Number(residual), 10);
        expect(Number.isFinite(Number(x))).toBe(true);
    });

    it('fits each calendar year, skipping years with too few changes, and reads the table cautiously', async () => {
        await open('?s=us2y,usdjpy&p=5y&f=w&t=levels');
        const rows = [...document.querySelectorAll('[data-regression-years] tbody tr')].map((row) => [...row.children].map((cell) => cell.textContent));
        expect(rows.map((row) => row[0])).toEqual(['2024', '2025', '2026']);
        expect(rows[0].slice(2)).toEqual(['3', 'too few', '—', '—']);
        expect(Number(rows[1][2]) + Number(rows[2][2]) + 3).toBe(103);
        expect(rows[1][5]).toMatch(/^(yes|no)$/);
        const reading = text('[data-regression-years-reading]');
        expect(reading).toMatch(/not a formal test of a structural break/);
        expect(reading).toMatch(/Years with fewer than 20 changes get no line/);
        expect(text('[data-regression-levels]')).toMatch(/levels/);
    });

    it('describes by-year results against statsmodels figures', () => {
        const fixture = REFERENCE.regression.byYear;
        const prepared = Object.assign(workedExample(), {
            model: ols(fixture.x, fixture.y),
            byYear: fixture.years.map((year) => ({ year: year.year, n: year.n, firstKey: year.firstKey, lastKey: year.lastKey, model: { slope: year.slope, ciSlope: { lower: year.ciSlope[0], upper: year.ciSlope[1] } } }))
        });
        const reading = describeByYear(prepared);
        // Full-sample slope 0.0701 lies inside all three statsmodels intervals (2025: −0.0298 to 0.0922).
        expect(reading).toMatch(/inside every year’s 95% interval/);
        expect(reading).toMatch(/not a formal test of a structural break/);
    });

    it('links statistics and headings to notes that exist, opens them, and offers a way back', async () => {
        await open('?s=us2y,usdjpy&p=5y&f=w&t=levels');
        const targets = [...document.querySelectorAll('[data-regression] a[href^="#learn-"], .analysis__toc a')].map((link) => link.getAttribute('href').slice(1));
        expect(targets.length).toBeGreaterThan(15);
        targets.forEach((id) => expect(document.getElementById(id), id).not.toBeNull());
        ['r2', 'coefficients', 'standard-errors', 't-p', 'intervals', 'df', 'residuals', 'economic', 'autocorrelation', 'spurious', 'stability', 'assumptions']
            .forEach((id) => expect(targets, id).toContain('learn-' + id));
        const note = document.getElementById('learn-autocorrelation');
        expect(note.open).toBe(false);
        document.querySelector('[data-regression] a[href="#learn-autocorrelation"]').click();
        expect(note.open).toBe(true);
        const back = [...document.querySelectorAll('[data-back-to-results]')];
        expect(back).toHaveLength(15);
        back.forEach((link) => { expect(link.hidden).toBe(false); expect(link.getAttribute('href')).toBe('#regression-title'); });
        expect(document.getElementById('regression-title')).not.toBeNull();
    });

    it('opens the note named in the address on arrival', async () => {
        await open('?s=us2y,usdjpy&p=5y&f=w&t=levels', { hash: '#learn-spurious' });
        expect(document.getElementById('learn-spurious').open).toBe(true);
    });

    it('explains why a pair was chosen, flags mechanical links, and admits when there is no standard rationale', async () => {
        await open('?s=us2y,usdjpy&p=5y&f=w&t=levels');
        expect(text('[data-regression-rationale]')).toMatch(/^Why this pair\. .*not a rate differential.*central-bank communication/);
        expect(pairRationale('us2s10s', 'us10y').mechanical).toBe(true);
        expect(pairRationale('us10ybe', 'us10yreal').mechanical).toBe(true);
        expect(pairRationale('eurusd', 'usdbroad').mechanical).toBe(true);
        expect(pairRationale('us10y', 'us2y').text).toMatch(/curve beta/);
        // Oil and yields gained an explanation with the shared relationship knowledge (D-036),
        // which states that the sign is not stable; a curve spread against oil still has none.
        expect(pairRationale('wti', 'us2y')).toMatchObject({ generic: false, text: expect.stringMatching(/sign is not stable/) });
        const generic = pairRationale('wti', 'us2s10s');
        expect(generic.generic).toBe(true);
        expect(generic.text).toMatch(/No standard desk rationale/);
        expect(WORKED_EXAMPLES).toHaveLength(3);
        expect([...document.querySelectorAll('[data-regression-examples] a')].map((link) => link.getAttribute('href'))).toEqual(WORKED_EXAMPLES.map((example) => example.query));
    });

    it('handles the monthly frequency with a third series selected', async () => {
        await open('?s=us2y,usdjpy,wti&p=5y&f=m&t=levels');
        expect(text('[data-regression-equation]')).toMatch(/y_t: the \w+ USD\/JPY return/);
        expect(text('[data-regression-problem]') || '').toBe('');
        const n = document.querySelectorAll('[data-regression-observations] tbody tr').length;
        expect(n).toBeGreaterThan(20);
        expect(text('[data-regression-observations] summary')).toBe('Inspect all ' + n + ' observations');
    });
});

describe('regression teaching notes', () => {
    const page = new DOMParser().parseFromString(PAGE, 'text/html');
    renderMath(page.body);
    const note = (id) => readableText(page.getElementById('learn-' + id));
    const worked = REFERENCE.regression.worked;
    const round = (value, decimals) => value.toFixed(decimals).replace('-', '−');
    // Inside a formula a minus is an ASCII hyphen, which KaTeX typesets as a minus sign.
    const tex = (value, decimals) => value.toFixed(decimals);

    it('covers every topic, in a numbered contents list, with no promise of future features', () => {
        const ids = ['regression', 'ols', 'coefficients', 'residuals', 'r2', 'standard-errors', 't-p', 'intervals', 'df', 'economic',
            'assumptions', 'autocorrelation', 'spurious', 'stability', 'fx'];
        ids.forEach((id) => expect(note(id), id).toBeTruthy());
        expect([...page.querySelectorAll('.analysis__toc a')].map((link) => link.getAttribute('href'))).toEqual(ids.map((id) => '#learn-' + id));
        ['frequency', 'changes', 'rebasing', 'correlation', 'correlation-levels', 'rolling'].forEach((id) => expect(note(id), id).toBeTruthy());
        const learn = page.querySelector('.analysis__learn').textContent;
        expect(learn).not.toMatch(/later update|coming soon|will be added|is planned/i);
        expect(note('regression')).toMatch(/Association, causation and prediction/);
        expect(page.querySelector('h1').textContent).toBe('Compare markets and measure their relationships');
    });

    it('works the least-squares example by hand, with the full table, matching statsmodels', () => {
        const rows = [...page.querySelectorAll('[data-worked-ols] tbody tr')].map((row) => [...row.children].map((cell) => cell.textContent));
        expect(rows).toHaveLength(6);
        rows.slice(0, 5).forEach((row, index) => {
            expect(Number(row[1].replace('−', '-'))).toBe(worked.x[index]);
            expect(Number(row[2].replace('−', '-'))).toBeCloseTo(worked.y[index], 10);
            expect(Number(row[8].replace('−', '-'))).toBeCloseTo(worked.fitted[index], 4);
            expect(Number(row[9].replace('−', '-'))).toBeCloseTo(worked.residuals[index], 4);
        });
        expect(rows[5][10]).toBe(round(worked.rss, 4));
        expect(rows[5][7]).toBe(round(worked.tss, 4));
        expect(note('ols')).toContain('\\hat{\\beta} = 3.70 / 60 = ' + tex(worked.slope, 4));
        expect(note('ols')).toContain('\\hat{\\alpha} = 0.02 - 0.0617 \\times 1 = ' + tex(worked.intercept, 4));
        expect(note('ols')).toContain('= ' + tex(worked.r2, 3));
    });

    it('quotes standard errors, t, p, critical values and intervals that agree with statsmodels, with the spreadsheet functions', () => {
        expect(note('residuals')).toContain('s = \\sqrt{0.0798 / 3} = ' + tex(worked.residualSE, 3));
        expect(note('standard-errors')).toContain('= 0.163 / 7.75 = ' + tex(worked.seSlope, 4));
        expect(note('standard-errors')).toContain('\\bar{x}^2 = 1');
        expect(note('standard-errors')).toContain('= ' + tex(worked.seIntercept, 4) + '.');
        expect(note('t-p')).toContain('t = 0.0617 / 0.0211 = ' + tex(worked.tSlope, 2));
        expect(note('t-p')).toContain('=T.DIST.2T(ABS(t), df)');
        expect(note('t-p')).toContain('returns ' + round(worked.pSlope, 3));
        expect(note('t-p')).toMatch(/not the probability that the null hypothesis is true/);
        expect(note('intervals')).toMatch(/Fisher transformation.*can disagree/);
        expect(note('intervals')).toContain('=T.INV.2T(0.05, df)');
        expect(note('intervals')).toContain('= ' + round(worked.tCritical, 2));
        expect(note('intervals')).toContain('from ' + round(worked.ciSlope[0], 3) + ' to ' + round(worked.ciSlope[1], 3));
        const chain = [...page.querySelectorAll('[data-worked-chain] tbody tr')].map((row) => row.lastElementChild.textContent);
        expect(chain).toEqual([round(worked.slope, 4), round(worked.seSlope, 4), round(worked.tSlope, 2), round(worked.pSlope, 3),
            round(worked.tCritical, 2), round(worked.ciSlope[0], 3) + ' to ' + round(worked.ciSlope[1], 3)]);
        expect(note('coefficients')).toContain('s_x = \\sqrt{60 / 4} = ' + tex(worked.sdX, 2));
        expect(note('coefficients')).toContain('= \\sqrt{0.308 / 4} = ' + tex(worked.sdY, 3));
    });

    it('explains the autocorrelation diagnostic neutrally, with the worked and market figures (C-1)', () => {
        const text = note('autocorrelation');
        expect(text).toContain('\\hat{\\rho}_e = -0.0449 / 0.0798 = ' + tex(worked.residualAutocorrelation, 2));
        expect(round(worked.residualAutocorrelation, 2)).toBe('−0.56');
        expect(text).toContain('\\pm 0.89');
        expect(text).toMatch(/\\hat\{\\rho\}_e = -0\.127, outside the \\pm 0\.088 range, while \\hat\{\\rho\}_x = 0\.03/);
        expect(text).toContain('\\frac{1 + \\rho_x \\rho_e}{1 - \\rho_x \\rho_e}');
        expect(text).toMatch(/does not by itself show that the standard errors are too small, or too large/);
        expect(text).not.toMatch(/probably too small|effective sample/);
    });

    it('shows spurious regression with the simulated levels and changes figures', () => {
        const levels = REFERENCE.regression.pipelineWeeklyLevels;
        const changes = REFERENCE.regression.pipelineWeekly;
        const text = note('spurious');
        expect(text).toContain('R^2 = ' + tex(levels.r2, 2) + ', t = ' + tex(levels.tSlope, 1) + ' and p = ' + levels.pSlope.toFixed(8));
        expect(text).toContain('autocorrelation is ' + round(levels.residualAutocorrelation, 2));
        expect(text).toContain('R^2 = ' + tex(changes.r2, 2) + ' and p = ' + tex(changes.pSlope, 2));
        expect(text).toMatch(/not a cure-all/);
        expect(text).toMatch(/cointegration/);
    });

    it('separates statistical from economic significance with dated real figures, and names the omitted FX drivers', () => {
        expect(note('economic')).toMatch(/2,480 days from 14 December 2016 to 4 December 2026/);
        expect(note('economic')).toMatch(/constructed numbers/);
        expect(note('assumptions')).toMatch(/Reverse causality/);
        expect(note('assumptions')).toMatch(/Omitted variables and confounding/);
        ['central-bank communication', 'growth expectations', 'risk premia', 'capital flows', 'positioning', 'liquidity', 'geopolitical']
            .forEach((driver) => expect(note('fx'), driver).toContain(driver));
        expect(note('fx')).toMatch(/not connected here/);
        expect(note('stability')).toMatch(/fewer than 20 changes/);
    });
});
