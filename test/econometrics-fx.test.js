import { afterEach, describe, expect, it, vi } from 'vitest';
import { pairChanges } from '../markets/js/analytics/correlation.js';
import { ols } from '../markets/js/analytics/regression.js';
import {
    analysisHref, calculationSteps, describeResult, describeYears, fxRegression, MIN_CHANGES_PER_YEAR,
    mountFxRegressionLab, SERIES, WORKED
} from '../markets/js/econometrics/labs/fx-regression.js';
import { mountLabs, startLearningPage } from '../markets/js/econometrics/page.js';
import { topicById } from '../markets/js/econometrics/topics.js';
import { jsonResponse, readProjectFile } from './fixtures.js';
import { readableText } from './math-text.js';

// Econometrics on the Trading Floor, topic 2 (ROADMAP.md M8): the USD/JPY regression on the US
// 2-year yield. The worked example is checked against statsmodels; the lab's calculations against
// the analytics modules it reuses (themselves validated against numpy, scipy and statsmodels).
const PAGE = readProjectFile('markets/econometrics/fx-regression/index.html');
const REFERENCE = JSON.parse(readProjectFile('test/fixtures/econometrics/teaching-reference.json')).fxWorked;
const TODAY = '2026-12-09';
const NOW = () => Date.parse(TODAY + 'T12:00:00Z');

function load(html) {
    document.documentElement.innerHTML = html.replace(/^[\s\S]*?<html[^>]*>/i, '').replace(/<\/html>\s*$/i, '');
    return document;
}

afterEach(() => {
    document.documentElement.innerHTML = '<head></head><body></body>';
});

// Ten years of business days. The yield follows a seeded random walk; USD/JPY responds to it
// with a known slope plus its own noise, and the slope changes halfway, so years differ.
function marketData() {
    let seed = 20261209;
    const random = () => {
        seed = (seed * 1103515245 + 12345) % 2147483648;
        return seed / 2147483648 - 0.5;
    };
    const us2y = [];
    const usdjpy = [];
    let yieldLevel = 1.5;
    let price = 110;
    for (let time = Date.parse('2016-12-01T00:00:00Z'); time <= Date.parse(TODAY + 'T00:00:00Z'); time += 86400000) {
        const day = new Date(time).getUTCDay();
        if (day === 0 || day === 6) continue;
        const date = new Date(time).toISOString().slice(0, 10);
        const change = random() * 0.12;
        yieldLevel += change;
        const slope = date < '2022-01-01' ? 0.03 : 0.06;
        price *= 1 + (slope * change * 100 + random() * 0.8) / 100;
        us2y.push([date, Number(yieldLevel.toFixed(4))]);
        usdjpy.push([date, Number(price.toFixed(4))]);
    }
    return { us2y, usdjpy };
}

const DATA = marketData();
const points = (pairs) => pairs.map(([date, value]) => ({ date, value }));

function fetchMock(data = DATA) {
    return vi.fn(async (url) => {
        const parsed = new URL(url);
        const id = parsed.searchParams.get('id');
        const from = parsed.searchParams.get('from');
        return jsonResponse({ id, source: 'FRED: ' + (id === 'us2y' ? 'DGS2' : 'DEXJPUS'), fetchedAt: '2026-12-09T10:00:00Z', observations: data[id].filter(([date]) => date >= from) });
    });
}

describe('the worked example against statsmodels', () => {
    it('uses the reference data', () => {
        expect([...WORKED.yieldChanges]).toEqual(REFERENCE.yieldChanges);
        expect([...WORKED.returns]).toEqual(REFERENCE.returns);
    });

    it('reproduces every statistic of the reference fit', () => {
        const model = ols(WORKED.yieldChanges, WORKED.returns);
        const fit = REFERENCE.fit;
        expect(model.sxx).toBeCloseTo(fit.sxx, 10);
        expect(model.sxy).toBeCloseTo(fit.sxy, 10);
        expect(model.slope).toBeCloseTo(fit.slope, 12);
        expect(model.intercept).toBeCloseTo(fit.intercept, 12);
        expect(model.rss).toBeCloseTo(fit.rss, 12);
        expect(model.residualSE).toBeCloseTo(fit.residualSE, 12);
        expect(model.seSlope).toBeCloseTo(fit.seSlope, 12);
        expect(model.tSlope).toBeCloseTo(fit.tSlope, 10);
        expect(model.pSlope).toBeCloseTo(fit.pSlope, 8);
        expect(model.ciSlope.lower).toBeCloseTo(fit.ciSlope[0], 8);
        expect(model.ciSlope.upper).toBeCloseTo(fit.ciSlope[1], 8);
        expect(model.tCritical).toBeCloseTo(REFERENCE.tCritical, 8);
        expect(model.r2).toBeCloseTo(fit.r2, 12);
    });
});

describe('the regression for a chosen period and frequency', () => {
    it('is the analytics regression of the pair, restricted to the period', () => {
        const result = fxRegression(points(DATA.us2y), points(DATA.usdjpy), { period: '5y', frequency: 'weekly', today: TODAY });
        expect(result.from).toBe('2021-12-09');
        const within = (pairs) => points(pairs).filter((point) => point.date >= '2021-12-09');
        const direct = pairChanges({ points: within(DATA.us2y), unit: 'percent' }, { points: within(DATA.usdjpy), unit: 'fx-rate' }, 'weekly');
        const model = ols(direct.x, direct.y);
        expect(result.model.n).toBe(model.n);
        expect(result.model.slope).toBeCloseTo(model.slope, 12);
        expect(result.model.seSlope).toBeCloseTo(model.seSlope, 12);
        expect(result.keys).toEqual(direct.keys);
        // x is the yield change in bp, y the USD/JPY return in per cent.
        expect(SERIES.x.id).toBe('us2y');
        expect(result.model.slope).toBeGreaterThan(0.03);
    });

    it('gives each year its own slope only with enough changes', () => {
        const weekly = fxRegression(points(DATA.us2y), points(DATA.usdjpy), { period: '10y', frequency: 'weekly', today: TODAY });
        weekly.byYear.forEach((entry) => expect(entry.model === null).toBe(entry.n < MIN_CHANGES_PER_YEAR));
        expect(weekly.byYear.filter((entry) => entry.model).length).toBeGreaterThanOrEqual(9);
        const monthly = fxRegression(points(DATA.us2y), points(DATA.usdjpy), { period: '10y', frequency: 'monthly', today: TODAY });
        expect(monthly.byYear.every((entry) => entry.model === null)).toBe(true);
        expect(describeYears(monthly)[0]).toMatch(/Too few calendar years have 20 or more monthly changes/);
    });

    it('describes the result from its statistics, including an interval that covers zero', () => {
        const result = fxRegression(points(DATA.us2y), points(DATA.usdjpy), { period: '5y', frequency: 'weekly', today: TODAY });
        const text = describeResult(result).join(' ');
        expect(text).toMatch(/^Over these \d+ weekly changes/);
        expect(text).toContain('USD/JPY rose on average');
        expect(text).not.toContain('includes zero');
        const flat = { ...result, model: ols([1, 2, 3, 4, 5, 6], [0.1, -0.2, 0.3, -0.1, 0.2, -0.3]) };
        expect(describeResult(flat).join(' ')).toContain('which includes zero');
        expect(describeYears(result).join(' ')).toMatch(/ranged from .* to .*/);
    });

    it('builds the calculation steps from the sample', () => {
        const model = ols(WORKED.yieldChanges, WORKED.returns);
        const steps = calculationSteps(model).join(' ');
        expect(steps).toContain('\\frac{13.60}{280.0} = 0.0486');
        expect(steps).toContain('= 0.01266');
        expect(steps).toContain('[0.0134,\\ 0.0837]');
    });

    it('links to the same sample on the Analysis page', () => {
        const result = fxRegression(points(DATA.us2y), points(DATA.usdjpy), { period: '1y', frequency: 'daily', today: TODAY });
        expect(analysisHref(result)).toBe('/markets/analysis/?s=us2y,usdjpy&p=1y&f=d&t=levels');
    });
});

describe('the experiment', () => {
    async function mount(options = {}) {
        load(PAGE);
        const container = document.querySelector('[data-lab="fx-regression"]');
        const result = await mountFxRegressionLab(container, { fetchImpl: fetchMock(), now: NOW, doc: document, location: new URL('https://vernacchio.live/markets/econometrics/fx-regression/'), ...options });
        return { container, result };
    }

    it('loads both series once and shows the weekly five-year regression first', async () => {
        const fetchImpl = fetchMock();
        const { container } = await mount({ fetchImpl });
        expect(fetchImpl).toHaveBeenCalledTimes(2);
        expect(fetchImpl.mock.calls[0][0]).toContain('https://vernacchio-markets-api.theo-vernacchio.workers.dev/api/series?id=us2y&from=2016-12-09&to=2026-12-09');
        expect(container.querySelector('.lab__fallback')).toBeNull();
        expect(container.querySelector('[data-fx-status]')).toBeNull();
        expect(container.querySelector('[data-choice="5y"]').getAttribute('aria-pressed')).toBe('true');
        expect(container.querySelector('[data-choice="weekly"]').getAttribute('aria-pressed')).toBe('true');
        expect(container.querySelector('[data-fx-scatter] svg').getAttribute('aria-label')).toMatch(/^Scatter plot of \d+ weekly USD\/JPY returns/);
        expect(container.querySelectorAll('[data-fx-scatter] .lab__point--market').length).toBeGreaterThan(250);
        expect(container.querySelector('[data-fx-source]').textContent).toContain('FRED: DGS2 and FRED: DEXJPUS');
        expect(container.querySelector('[data-fx-analysis]').getAttribute('href')).toBe('/markets/analysis/?s=us2y,usdjpy&p=5y&f=w&t=levels');
        expect(container.textContent).toContain('Japanese yields are not in this regression');
        expect(container.textContent).not.toMatch(/\\\(|\\\)|\\\[/);
    });

    it('recomputes when the period or frequency changes', async () => {
        const { container } = await mount();
        const n = () => Number(container.querySelector('[data-fx-stats] div:last-child dd').textContent);
        const weekly5 = n();
        container.querySelector('[data-choice="10y"]').click();
        expect(n()).toBeGreaterThan(weekly5 * 1.8);
        container.querySelector('[data-choice="daily"]').click();
        expect(n()).toBeGreaterThan(2400);
        expect(container.querySelector('[data-choice="daily"]').getAttribute('aria-pressed')).toBe('true');
        expect(container.querySelector('[data-lab-announcer]').textContent).toMatch(/^10Y, daily: slope/);
        container.querySelector('[data-choice="monthly"]').click();
        expect(container.querySelector('[data-fx-years] svg')).toBeNull();
        expect(container.querySelector('[data-fx-years-reading]').textContent).toMatch(/Too few calendar years/);
    });

    it('draws the year-by-year slopes against the full-sample slope', async () => {
        const { container, result } = await mount();
        const years = result.byYear.filter((entry) => entry.model).length;
        expect(container.querySelectorAll('[data-fx-years] .lab__interval')).toHaveLength(years);
        expect(container.querySelectorAll('[data-fx-years] .lab__ols')).toHaveLength(1);
        expect(readableText(container.querySelector('[data-fx-steps]'))).toContain('\\hat{\\beta} &= \\frac{S_{xy}}{S_{xx}}');
    });

    it('says so when the data cannot be loaded or the service is not configured', async () => {
        const failing = vi.fn(async () => jsonResponse({ error: 'down' }, 503));
        const { container } = await mount({ fetchImpl: failing });
        expect(container.querySelector('[data-fx-status]').textContent).toMatch(/could not be loaded/);
        load(PAGE.replace(/<meta name="market-data-endpoint"[^>]*>/, ''));
        const bare = document.querySelector('[data-lab="fx-regression"]');
        await mountFxRegressionLab(bare, { fetchImpl: fetchMock(), now: NOW, doc: document, location: new URL('https://vernacchio.live/') });
        expect(bare.querySelector('[data-fx-status]').textContent).toMatch(/not configured/);
    });

    it('is mounted by the page shell from data-lab', async () => {
        load(PAGE);
        const original = globalThis.fetch;
        globalThis.fetch = fetchMock();
        try {
            await mountLabs(document);
            await vi.waitFor(() => expect(document.querySelector('[data-fx-stats] dd')).not.toBeNull());
        } finally {
            globalThis.fetch = original;
        }
    });
});

describe('Topic 2 page', () => {
    it('is registered as topic 2 and follows the ten-part structure', () => {
        expect(topicById('fx-regression').number).toBe(2);
        const doc = load(PAGE);
        const ids = [...doc.querySelectorAll('.lesson__section')].map((section) => section.id);
        expect(ids).toEqual(['question', 'desk', 'intuition', 'experiment', 'mathematics', 'by-hand', 'reading', 'limits', 'markets', 'further']);
        doc.querySelectorAll('.lesson__contents a').forEach((a) => expect(doc.getElementById(a.getAttribute('href').slice(1))).not.toBeNull());
    });

    it('loads KaTeX before the page module and names the production data service', () => {
        expect(PAGE.indexOf('/lib/katex/katex.min.js')).toBeLessThan(PAGE.indexOf('/markets/js/econometrics/app.js'));
        expect(PAGE.indexOf('/markets/js/econometrics/entry.js')).toBeLessThan(PAGE.indexOf('<title>'));
        expect(PAGE).toContain('content="https://vernacchio-markets-api.theo-vernacchio.workers.dev/api/market-data"');
    });

    it('never implies a yield differential is measured (P-009)', () => {
        const doc = load(PAGE);
        const text = doc.querySelector('main').textContent.replace(/\s+/g, ' ');
        expect(text).toContain('This site does not yet have a Japanese 2-year yield');
        expect(text).toContain('regresses USD/JPY on the US yield alone');
        expect(text).not.toMatch(/regress(es|ion)[^.]* on the (yield )?differential/i);
    });

    it('labels the worked data as constructed and prints the reference figures', () => {
        const doc = load(PAGE);
        expect(doc.getElementById('by-hand').textContent.replace(/\s+/g, ' ')).toMatch(/constructed numbers for illustration/);
        const fit = REFERENCE.fit;
        const number = (text) => Number(text.trim().replace('−', '-').replace('+', ''));
        const rows = [...doc.querySelectorAll('[data-worked-fx] tbody tr')];
        rows.slice(0, 6).forEach((row, index) => {
            const cells = [...row.querySelectorAll('td')].map((td) => number(td.textContent));
            const x = REFERENCE.yieldChanges[index];
            const y = REFERENCE.returns[index];
            expect(cells[0]).toBe(x);
            expect(cells[1]).toBe(y);
            expect(cells[2]).toBe(x * x);
            expect(cells[3]).toBeCloseTo(x * y, 6);
            expect(Math.abs(cells[4] - fit.fitted[index])).toBeLessThanOrEqual(0.0005);
            expect(Math.abs(cells[5] - fit.residuals[index])).toBeLessThanOrEqual(0.0005);
            expect(Math.abs(cells[6] - fit.residuals[index] ** 2)).toBeLessThanOrEqual(0.00005);
        });
        const sums = [...rows[6].querySelectorAll('td')].map((td) => td.textContent.trim());
        expect(Number(sums[2])).toBe(fit.sxx);
        expect(Number(sums[3])).toBeCloseTo(fit.sxy, 10);
        expect(Math.abs(Number(sums[6]) - fit.rss)).toBeLessThanOrEqual(0.00005);

        startLearningPage(doc);
        const text = readableText(doc.getElementById('by-hand'));
        expect(text).toContain(fit.slope.toFixed(5)); // 0.04857
        expect(text).toContain(fit.residualSE.toFixed(4)); // 0.2118
        expect(text).toContain(fit.seSlope.toFixed(5)); // 0.01266
        expect(text).toContain(fit.tSlope.toFixed(2)); // 3.84
        expect(text).toContain(fit.pSlope.toFixed(3)); // 0.018
        expect(text).toContain(REFERENCE.tCritical.toFixed(3)); // 2.776
        expect(text).toContain(fit.ciSlope[0].toFixed(4)); // 0.0134
        expect(text).toContain(fit.ciSlope[1].toFixed(4)); // 0.0837
        expect(text).toContain(fit.r2.toFixed(3)); // 0.786
        expect(text).toContain(Math.sqrt(fit.sxx / 5).toFixed(2)); // 7.48
        expect(text).toContain((fit.slope * Math.sqrt(fit.sxx / 5)).toFixed(3)); // 0.363
        expect(text).toContain(Math.sqrt(fit.syy / 5).toFixed(3)); // 0.410
    });

    it('links only to anchors that exist on the Analysis page', () => {
        const analysis = readProjectFile('markets/analysis/index.html');
        const anchors = [...PAGE.matchAll(/\/markets\/analysis\/#([a-z0-9-]+)/g)].map((m) => m[1]);
        expect(anchors.length).toBeGreaterThan(5);
        anchors.forEach((id) => expect(analysis).toContain('id="' + id + '"'));
    });
});
