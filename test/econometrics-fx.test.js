import { afterEach, describe, expect, it, vi } from 'vitest';
import { pairChanges } from '../markets/js/analytics/correlation.js';
import { ols } from '../markets/js/analytics/regression.js';
import {
    analysisHref, calculationSteps, describeResult, describeYears, fxRegression, MIN_CHANGES_PER_YEAR,
    describeComparison, mountFxRegressionLab, SERIES, specificationById, WORKED
} from '../markets/js/econometrics/labs/fx-regression.js';
import { mountLabs, startLearningPage } from '../markets/js/econometrics/page.js';
import { topicById } from '../markets/js/econometrics/topics.js';
import { jsonResponse, readProjectFile } from './fixtures.js';
import { readableText } from './math-text.js';

// Econometrics on the Trading Floor, topic 2 (ROADMAP.md M8): the USD/JPY regression on the US–Japan
// 2-year yield differential, with the US yield alone as the alternative specification. The worked example is checked against statsmodels; the lab's calculations against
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

// Ten years of business days. Both yields follow seeded random walks, the Japanese one partly
// following the US one; USD/JPY responds to the differential with a known slope plus its own noise,
// and the slope changes halfway, so years differ. usjp2y is the same-date difference in bp, as the
// API computes it.
function marketData() {
    let seed = 20261209;
    const random = () => {
        seed = (seed * 1103515245 + 12345) % 2147483648;
        return seed / 2147483648 - 0.5;
    };
    const us2y = [];
    const jp2y = [];
    const usjp2y = [];
    const usdjpy = [];
    let yieldLevel = 1.5;
    let japanLevel = 0;
    let price = 110;
    for (let time = Date.parse('2016-12-01T00:00:00Z'); time <= Date.parse(TODAY + 'T00:00:00Z'); time += 86400000) {
        const day = new Date(time).getUTCDay();
        if (day === 0 || day === 6) continue;
        const date = new Date(time).toISOString().slice(0, 10);
        const change = random() * 0.12;
        const japanChange = 0.5 * change + random() * 0.04;
        yieldLevel += change;
        japanLevel += japanChange;
        const slope = date < '2022-01-01' ? 0.03 : 0.06;
        price *= 1 + (slope * (change - japanChange) * 100 + random() * 0.8) / 100;
        const us = Number(yieldLevel.toFixed(4));
        const jp = Number(japanLevel.toFixed(4));
        us2y.push([date, us]);
        jp2y.push([date, jp]);
        usjp2y.push([date, Number(((us - jp) * 100).toFixed(2))]);
        usdjpy.push([date, Number(price.toFixed(4))]);
    }
    return { us2y, jp2y, usjp2y, usdjpy };
}

const DATA = marketData();
const points = (pairs) => pairs.map(([date, value]) => ({ date, value }));

function fetchMock(data = DATA) {
    return vi.fn(async (url) => {
        const parsed = new URL(url);
        const id = parsed.searchParams.get('id');
        const from = parsed.searchParams.get('from');
        const source = { us2y: 'FRED: DGS2', usdjpy: 'FRED: DEXJPUS', usjp2y: 'FRED: DGS2 − Ministry of Finance, Japan JGB 2Y' }[id];
        const attribution = id === 'usjp2y' ? 'Created by Vernacch.io based on the Ministry of Finance, Japan website, JGB interest rate, PDL1.0, and FRED.' : undefined;
        return jsonResponse({ id, source, attribution, fetchedAt: '2026-12-09T10:00:00Z', observations: data[id].filter(([date]) => date >= from) });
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
        const result = fxRegression(points(DATA.usjp2y), points(DATA.usdjpy), { period: '5y', frequency: 'weekly', today: TODAY });
        expect(result.spec.id).toBe('differential');
        expect(result.from).toBe('2021-12-09');
        const within = (pairs) => points(pairs).filter((point) => point.date >= '2021-12-09');
        const direct = pairChanges({ points: within(DATA.usjp2y), unit: 'basis-points' }, { points: within(DATA.usdjpy), unit: 'fx-rate' }, 'weekly');
        const model = ols(direct.x, direct.y);
        expect(result.model.n).toBe(model.n);
        expect(result.model.slope).toBeCloseTo(model.slope, 12);
        expect(result.model.seSlope).toBeCloseTo(model.seSlope, 12);
        expect(result.keys).toEqual(direct.keys);
        // x is the change in the differential in bp, y the USD/JPY return in per cent.
        expect(SERIES.y.id).toBe('usdjpy');
        expect(result.model.slope).toBeGreaterThan(0.03);
    });

    it('distinguishes the two specifications and their units', () => {
        expect(specificationById('differential')).toMatchObject({ seriesId: 'usjp2y', unit: 'basis-points' });
        expect(specificationById('us')).toMatchObject({ seriesId: 'us2y', unit: 'percent' });
        // A yield in per cent and a spread in bp give the same changes in bp.
        const usOnly = fxRegression(points(DATA.us2y), points(DATA.usdjpy), { period: '5y', frequency: 'weekly', today: TODAY, spec: 'us' });
        const direct = pairChanges({ points: points(DATA.us2y).filter((p) => p.date >= '2021-12-09'), unit: 'percent' },
            { points: points(DATA.usdjpy).filter((p) => p.date >= '2021-12-09'), unit: 'fx-rate' }, 'weekly');
        expect(usOnly.x).toEqual(direct.x);
    });

    it('shows omitted-variable bias when Japanese yields follow US yields', () => {
        // The Japanese yield moves with half of each US move, so the US-only slope is about half the
        // differential slope: beta (1 - Cov/Var) with Cov/Var = 0.5.
        const options = { period: '10y', frequency: 'weekly', today: TODAY };
        const differential = fxRegression(points(DATA.usjp2y), points(DATA.usdjpy), options);
        const usOnly = fxRegression(points(DATA.us2y), points(DATA.usdjpy), { ...options, spec: 'us' });
        expect(usOnly.model.slope).toBeLessThan(0.75 * differential.model.slope);
        expect(usOnly.model.slope).toBeGreaterThan(0.3 * differential.model.slope);
        const text = describeComparison(differential, usOnly);
        expect(text).toContain('The slope on the differential is larger than the slope on the US yield alone.');
        expect(text).toContain(differential.model.n + ' changes');
    });

    it('gives each year its own slope only with enough changes', () => {
        const weekly = fxRegression(points(DATA.usjp2y), points(DATA.usdjpy), { period: '10y', frequency: 'weekly', today: TODAY });
        weekly.byYear.forEach((entry) => expect(entry.model === null).toBe(entry.n < MIN_CHANGES_PER_YEAR));
        expect(weekly.byYear.filter((entry) => entry.model).length).toBeGreaterThanOrEqual(9);
        const monthly = fxRegression(points(DATA.usjp2y), points(DATA.usdjpy), { period: '10y', frequency: 'monthly', today: TODAY });
        expect(monthly.byYear.every((entry) => entry.model === null)).toBe(true);
        expect(describeYears(monthly)[0]).toMatch(/Too few calendar years have 20 or more monthly changes/);
    });

    it('describes the result from its statistics, including an interval that covers zero', () => {
        const result = fxRegression(points(DATA.usjp2y), points(DATA.usdjpy), { period: '5y', frequency: 'weekly', today: TODAY });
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

    it('links to the same sample on the Analysis page only for the US-yield specification', () => {
        const result = fxRegression(points(DATA.us2y), points(DATA.usdjpy), { period: '1y', frequency: 'daily', today: TODAY, spec: 'us' });
        expect(analysisHref(result)).toBe('/markets/analysis/?s=us2y,usdjpy&p=1y&f=d&t=levels');
        const differential = fxRegression(points(DATA.usjp2y), points(DATA.usdjpy), { period: '1y', frequency: 'daily', today: TODAY });
        expect(analysisHref(differential)).toBeNull();
    });
});

describe('the experiment', () => {
    async function mount(options = {}) {
        load(PAGE);
        const container = document.querySelector('[data-lab="fx-regression"]');
        const result = await mountFxRegressionLab(container, { fetchImpl: fetchMock(), now: NOW, doc: document, location: new URL('https://vernacchio.live/markets/econometrics/fx-regression/'), ...options });
        return { container, result };
    }

    it('loads each series once and shows the weekly five-year regression on the differential first', async () => {
        const fetchImpl = fetchMock();
        const { container } = await mount({ fetchImpl });
        expect(fetchImpl).toHaveBeenCalledTimes(3);
        expect(fetchImpl.mock.calls.map(([url]) => new URL(url).searchParams.get('id'))).toEqual(['usjp2y', 'us2y', 'usdjpy']);
        expect(fetchImpl.mock.calls[0][0]).toContain('https://vernacchio-markets-api.theo-vernacchio.workers.dev/api/series?id=usjp2y&from=2016-12-09&to=2026-12-09');
        expect(container.querySelector('[data-choice="differential"]').getAttribute('aria-pressed')).toBe('true');
        expect(container.querySelector('.lab__fallback')).toBeNull();
        expect(container.querySelector('[data-fx-status]')).toBeNull();
        expect(container.querySelector('[data-choice="5y"]').getAttribute('aria-pressed')).toBe('true');
        expect(container.querySelector('[data-choice="weekly"]').getAttribute('aria-pressed')).toBe('true');
        expect(container.querySelector('[data-fx-scatter] svg').getAttribute('aria-label')).toMatch(/^Scatter plot of \d+ weekly USD\/JPY returns/);
        expect(container.querySelectorAll('[data-fx-scatter] .lab__point--market').length).toBeGreaterThan(250);
        expect(container.querySelector('[data-fx-title]').textContent).toContain('the US–Japan 2-year yield differential');
        expect(container.querySelector('[data-fx-source]').textContent).toContain('Ministry of Finance, Japan (JGB 2-year yield)');
        expect(container.querySelector('[data-fx-attribution]').textContent).toMatch(/^Created by Vernacch\.io based on the Ministry of Finance, Japan website.*PDL1\.0/);
        expect(container.querySelector('[data-fx-analysis]')).toBeNull();
        expect(container.querySelector('[data-fx-comparison]').textContent).toContain('on the US yield alone it is');
        expect(container.textContent).not.toMatch(/\\\(|\\\)|\\\[/);
    });

    it('switches to the US-yield specification and labels it', async () => {
        const { container } = await mount();
        container.querySelector('[data-choice="us"]').click();
        expect(container.querySelector('[data-choice="us"]').getAttribute('aria-pressed')).toBe('true');
        expect(container.querySelector('[data-fx-title]').textContent).toContain('the US 2-year yield alone');
        expect(container.querySelector('[data-fx-spec-note]').textContent).toContain('leaves Japanese yields out');
        expect(container.querySelector('[data-fx-analysis]').getAttribute('href')).toBe('/markets/analysis/?s=us2y,usdjpy&p=5y&f=w&t=levels');
        expect(container.querySelector('[data-lab-announcer]').textContent).toMatch(/^US 2-year yield only/);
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
        expect(container.querySelector('[data-lab-announcer]').textContent).toMatch(/^US–Japan differential, 10Y, daily: slope/);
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

    it('explains the differential, names both specifications and cites the Japanese data (PDL 1.0)', () => {
        const doc = load(PAGE);
        const text = doc.querySelector('main').textContent.replace(/\s+/g, ' ');
        expect(doc.querySelector('h1').textContent).toBe(topicById('fx-regression').title);
        expect(doc.getElementById('question-title').textContent).toBe(topicById('fx-regression').question);
        expect(text).toContain('covered interest parity');
        expect(text).toContain('uncovered interest parity');
        expect(text).toContain('yield curve control');
        expect(text).toContain('omitted-variable bias');
        expect(text).toContain('US 2-year yield alone');
        expect(text).not.toContain('does not yet have a Japanese');
        const source = doc.querySelector('#further .lesson__source');
        expect(source.textContent).toContain('Ministry of Finance, Japan');
        expect(source.querySelector('a[href="https://www.digital.go.jp/en/resources/open_data/public_data_license_v1.0"]')).not.toBeNull();
        expect(source.textContent.replace(/\s+/g, ' ')).toContain('created by Vernacch.io');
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
