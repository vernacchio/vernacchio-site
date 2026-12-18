import { afterEach, describe, expect, it, vi } from 'vitest';
import { resample } from '../markets/js/analytics/align.js';
import { changesFor } from '../markets/js/analytics/transforms.js';
import { adf } from '../markets/js/analytics/unitroot.js';
import {
    describeMonteCarlo, describeSimulation, describeTest, halfLife, monteCarlo, mountRandomWalkLab, mountUnitRootLab,
    rejects, SERIES, seriesById, simulate, SIMULATION, unitRootAnalysis, WORKED
} from '../markets/js/econometrics/labs/unit-root.js';
import { mountLabs, startLearningPage } from '../markets/js/econometrics/page.js';
import { topicById } from '../markets/js/econometrics/topics.js';
import { jsonResponse, readProjectFile } from './fixtures.js';
import { readableText } from './math-text.js';

// Econometrics on the Trading Floor, topic 4 (ROADMAP.md M8): stationarity and the Dickey–Fuller
// test. The worked example is checked against statsmodels; every simulation figure the page quotes
// is recomputed from the lab's own seeded code.
const PAGE = readProjectFile('markets/econometrics/stationarity/index.html');
const REFERENCE = JSON.parse(readProjectFile('test/fixtures/analytics/unitroot-reference.json')).worked;
const TODAY = '2026-12-09';
const NOW = () => Date.parse(TODAY + 'T12:00:00Z');

function load(html) {
    document.documentElement.innerHTML = html.replace(/^[\s\S]*?<html[^>]*>/i, '').replace(/<\/html>\s*$/i, '');
    return document;
}

afterEach(() => {
    document.documentElement.innerHTML = '<head></head><body></body>';
});

const pageText = () => load(PAGE).querySelector('main').textContent.replace(/\s+/g, ' ');

// Ten years of business days: a yield that wanders (a random walk) and a spread that reverts
// quickly (AR(1) with 0.9 per day), from a seeded generator.
function marketData() {
    let seed = 20261218;
    const random = () => {
        seed = (seed * 1103515245 + 12345) % 2147483648;
        return seed / 2147483648 - 0.5;
    };
    const series = { us10y: [], usdjpy: [], us2s10s: [] };
    let yieldLevel = 2.5;
    let price = 110;
    let spread = 50;
    for (let time = Date.parse('2016-12-01T00:00:00Z'); time <= Date.parse(TODAY + 'T00:00:00Z'); time += 86400000) {
        const day = new Date(time).getUTCDay();
        if (day === 0 || day === 6) continue;
        const date = new Date(time).toISOString().slice(0, 10);
        yieldLevel += random() * 0.1;
        price *= 1 + random() / 100;
        spread = 50 + 0.9 * (spread - 50) + random() * 8;
        series.us10y.push([date, Number(yieldLevel.toFixed(4))]);
        series.usdjpy.push([date, Number(price.toFixed(4))]);
        series.us2s10s.push([date, Number(spread.toFixed(2))]);
    }
    return series;
}

const DATA = marketData();
const points = (pairs) => pairs.map(([date, value]) => ({ date, value }));

function fetchMock(data = DATA) {
    return vi.fn(async (url) => {
        const parsed = new URL(url);
        const id = parsed.searchParams.get('id');
        const from = parsed.searchParams.get('from');
        return jsonResponse({ id, source: 'FRED', fetchedAt: '2026-12-09T10:00:00Z', observations: data[id].filter(([date]) => date >= from) });
    });
}

describe('the simulation', () => {
    it('gives half-lives as quoted on the page', () => {
        expect(halfLife(0.9).toFixed(1)).toBe('6.6');
        expect(Math.round(halfLife(0.98))).toBe(34);
        expect(halfLife(1)).toBe(Infinity);
        expect(halfLife(0)).toBe(0);
        const text = pageText();
        expect(text).toContain('it halves in about 6.6 periods');
        expect(text).toContain('a shock halves only after about 34 periods');
    });

    it('repeats a draw exactly for its seed and tests it with the plain Dickey–Fuller regression', () => {
        const a = simulate({ phi: 0.9, n: 250, seed: 3 });
        expect(simulate({ phi: 0.9, n: 250, seed: 3 }).series).toEqual(a.series);
        expect(a.test.usedLag).toBe(0);
        expect(a.test.nobs).toBe(249);
        expect(a.test).toEqual(adf(a.series, { regression: 'c', maxLag: 0, autolag: null }));
    });

    it('reproduces the size and power figures the page quotes', () => {
        const share = (phi, n) => monteCarlo({ phi, n, seed: SIMULATION.seed }).share;
        const size = share(1, 250);
        expect(size).toBeGreaterThan(0.03);
        expect(size).toBeLessThan(0.08);
        const p98 = share(0.98, 250);
        expect(Math.round(1 / p98)).toBe(9); // "about one draw in nine"
        expect(Math.round(share(0.95, 100) * 100)).toBe(13);
        expect(Math.round(share(0.95, 250) * 100)).toBe(43);
        expect(Math.round(share(0.95, 500) * 100)).toBe(97);
        const text = pageText();
        expect(text).toContain('only about one draw in nine');
        expect(text).toContain('rises from about 13% to 43% to 97%');
    });

    it('describes a draw and a Monte Carlo run from their results', () => {
        const walk = simulate({ phi: 1, n: 250, seed: 1 });
        expect(describeSimulation(walk)[0]).toContain('random walk');
        const stationary = simulate({ phi: 0.5, n: 250, seed: 1 });
        expect(rejects(stationary.test)).toBe(true);
        expect(describeSimulation(stationary).join(' ')).toContain('the test rejects a unit root for this draw');
        const run = monteCarlo({ phi: 1, n: 100, seed: 1, draws: 40 });
        expect(run.firstSeed).toBe(2);
        expect(run.lastSeed).toBe(41);
        expect(describeMonteCarlo(run)).toMatch(/^Rejected a unit root in \d+ of 40 simulated series .*seeds 2 to 41.*this is its size\.$/);
        expect(describeMonteCarlo(monteCarlo({ phi: 0.98, n: 100, seed: 1, draws: 40 }))).toContain('cannot tell this series from a random walk');
    });
});

describe('the test on market data', () => {
    it('tests ten years of weekly levels and their changes', () => {
        const series = seriesById('us10y');
        const result = unitRootAnalysis(series, points(DATA.us10y), { regression: 'c', today: TODAY });
        const weekly = resample(points(DATA.us10y).filter((p) => p.date >= '2016-12-09'), 'weekly');
        expect(result.levels).toEqual(weekly.map((p) => p.value));
        expect(result.changes).toEqual(changesFor(result.levels, 'percent'));
        expect(result.level).toEqual(adf(result.levels, { regression: 'c', autolag: 'aic' }));
        expect(result.change).toEqual(adf(result.changes, { regression: 'c', autolag: 'aic' }));
        expect(rejects(result.level)).toBe(false);
        expect(rejects(result.change)).toBe(true);
        const spread = unitRootAnalysis(seriesById('us2s10s'), points(DATA.us2s10s), { regression: 'ct', today: TODAY });
        expect(spread.level.regression).toBe('ct');
        expect(rejects(spread.level)).toBe(true);
    });

    it('reads the result without claiming more than the test shows', () => {
        const series = seriesById('us10y');
        const result = unitRootAnalysis(series, points(DATA.us10y), { regression: 'c', today: TODAY });
        const level = describeTest(result.level, { what: 'the level', regression: 'c' });
        expect(level).toMatch(/^ADF on the level \(a constant, \d+ lagged differences? chosen by AIC/);
        expect(level).toContain('does not reject a unit root. That does not prove one exists');
        expect(describeTest(result.change, { what: 'the weekly changes', regression: 'c' })).toContain('rejects a unit root at the 5% level');
        expect(describeTest(null, { what: 'x', regression: 'c' })).toBe('There are too few observations for the test.');
        expect(SERIES.map((s) => s.id)).toEqual(['us10y', 'usdjpy', 'us2s10s']);
    });
});

describe('the labs', () => {
    it('simulates, redraws, and repeats with the seed shown', async () => {
        load(PAGE);
        const container = document.querySelector('[data-lab="random-walk"]');
        await mountRandomWalkLab(container);
        expect(container.querySelector('[data-rw-title]').textContent).toContain('simulated data');
        expect(container.querySelector('[data-rw-title]').textContent).toMatch(/seed 1$/);
        expect(container.querySelector('[data-rw-caption]').textContent).toContain('Simulated data, not market observations.');
        expect(container.querySelector('[data-rw-plot] svg').getAttribute('aria-label')).toMatch(/^Simulated AR\(1\) series with phi 1\.00, 250 periods, seed 1/);
        const phi = container.querySelector('[data-rw-phi]');
        phi.value = '0.5';
        phi.dispatchEvent(new Event('input'));
        expect(container.querySelector('[data-rw-phi-value]').textContent).toBe('0.50');
        expect(container.querySelector('[data-lab-announcer]').textContent).toMatch(/^Phi 0\.50, 250 observations, seed 1: .*rejects a unit root at 5%\.$/);
        container.querySelector('[data-rw-draw]').click();
        expect(container.querySelector('[data-rw-title]').textContent).toMatch(/seed 2$/);
        container.querySelector('[data-choice="100"]').click();
        container.querySelector('[data-rw-run]').click();
        expect(container.querySelector('[data-rw-run-text]').textContent).toMatch(/^Rejected a unit root in \d+ of 500 simulated series/);
        expect(container.textContent).not.toMatch(/\\\(|\\\)|\\\[/);
    });

    it('runs the test on market data and loads only the series it lacks', async () => {
        load(PAGE);
        const container = document.querySelector('[data-lab="unit-root"]');
        const fetchImpl = fetchMock();
        await mountUnitRootLab(container, { fetchImpl, now: NOW, doc: document, location: new URL('https://vernacchio.live/markets/econometrics/stationarity/') });
        expect(fetchImpl).toHaveBeenCalledTimes(1);
        expect(fetchImpl.mock.calls[0][0]).toContain('https://vernacchio-markets-api.theo-vernacchio.workers.dev/api/series?id=us10y&from=2016-12-09&to=2026-12-09');
        expect(container.querySelector('[data-ur-status]')).toBeNull();
        expect(container.querySelectorAll('[data-ur-level-plot] .lab__path, [data-ur-change-plot] .lab__path')).toHaveLength(2);
        expect(container.querySelector('[data-ur-reading]').textContent).toContain('ADF on the level');
        expect(container.querySelector('[data-ur-source]').textContent).toContain('Source: FRED (DGS10)');
        container.querySelector('[data-choice="ct"]').click();
        expect(container.querySelector('[data-ur-reading]').textContent).toContain('a constant and a linear trend');
        container.querySelector('[data-choice="usdjpy"]').click();
        await vi.waitFor(() => expect(container.querySelector('[data-ur-level-title]').textContent).toContain('USD/JPY'));
        expect(fetchImpl).toHaveBeenCalledTimes(2);
        expect(container.querySelector('[data-ur-source]').textContent).toContain('H.10');
        expect(container.querySelector('[data-ur-change-title]').textContent).toContain('weekly returns');
        expect(container.textContent).not.toMatch(/\\\(|\\\)|\\\[/);
    });

    it('says so when the data cannot be loaded or the service is not configured', async () => {
        load(PAGE);
        const container = document.querySelector('[data-lab="unit-root"]');
        const failing = vi.fn(async () => jsonResponse({ error: 'down' }, 503));
        await mountUnitRootLab(container, { fetchImpl: failing, now: NOW, doc: document, location: new URL('https://vernacchio.live/') });
        expect(container.querySelector('[data-ur-status]').textContent).toMatch(/could not be loaded/);
        load(PAGE.replace(/<meta name="market-data-endpoint"[^>]*>/, ''));
        const bare = document.querySelector('[data-lab="unit-root"]');
        await mountUnitRootLab(bare, { fetchImpl: fetchMock(), now: NOW, doc: document, location: new URL('https://vernacchio.live/') });
        expect(bare.querySelector('[data-ur-status]').textContent).toMatch(/not configured/);
    });

    it('are mounted by the page shell from data-lab', async () => {
        load(PAGE);
        const original = globalThis.fetch;
        globalThis.fetch = fetchMock();
        try {
            await mountLabs(document);
            await vi.waitFor(() => expect(document.querySelector('[data-rw-stats] dd')).not.toBeNull());
            await vi.waitFor(() => expect(document.querySelector('[data-ur-stats] dd')).not.toBeNull());
        } finally {
            globalThis.fetch = original;
        }
    });
});

describe('Topic 4 page', () => {
    it('is registered as topic 4 and has every part', () => {
        const topic = topicById('stationarity');
        expect(topic.number).toBe(4);
        const doc = load(PAGE);
        expect(doc.querySelector('h1').textContent).toBe(topic.title);
        expect(doc.getElementById('question-title').textContent).toBe(topic.question);
        const ids = [...doc.querySelectorAll('.lesson__section')].map((section) => section.id);
        expect(ids).toEqual(['question', 'desk', 'intuition', 'experiment', 'mathematics', 'by-hand', 'real-data', 'reading', 'limits', 'markets', 'further']);
        doc.querySelectorAll('.lesson__contents a').forEach((a) => expect(doc.getElementById(a.getAttribute('href').slice(1))).not.toBeNull());
    });

    it('loads KaTeX before the page module and names the production data service', () => {
        expect(PAGE.indexOf('/lib/katex/katex.min.js')).toBeLessThan(PAGE.indexOf('/markets/js/econometrics/app.js'));
        expect(PAGE).toContain('data-topic="stationarity"></script>');
        expect(PAGE).toContain('content="https://vernacchio-markets-api.theo-vernacchio.workers.dev/api/market-data"');
    });

    it('keeps the required statements about what the test can and cannot show (CLAUDE.md §6A)', () => {
        const text = pageText();
        expect(text).toContain('Failing to reject is not evidence of a unit root');
        expect(text).toContain('Not rejecting is not proof.');
        expect(text).toContain('Rejecting is not the end.');
        expect(text).toContain('Not a trading signal.');
    });

    it('labels the worked data as constructed and prints the statsmodels figures', () => {
        const doc = load(PAGE);
        expect([...WORKED.y]).toEqual(REFERENCE.y);
        expect(doc.getElementById('by-hand').textContent.replace(/\s+/g, ' ')).toContain('constructed numbers for illustration, not market records');
        const number = (text) => Number(text.trim().replace('−', '-').replace('+', ''));
        const rows = [...doc.querySelectorAll('[data-worked-df] tbody tr')];
        expect(number(rows[0].querySelectorAll('td')[0].textContent)).toBe(REFERENCE.y[0]);
        const mean = REFERENCE.lagged.reduce((s, v) => s + v, 0) / REFERENCE.lagged.length;
        rows.slice(1, 8).forEach((row, index) => {
            const cells = [...row.querySelectorAll('td')].map((td) => number(td.textContent));
            const x = REFERENCE.lagged[index];
            const dy = REFERENCE.dy[index];
            const e = dy - (REFERENCE.alpha + REFERENCE.gamma * x);
            expect(cells[0]).toBe(REFERENCE.y[index + 1]);
            expect(cells[1]).toBe(x);
            expect(cells[2]).toBe(dy);
            expect(cells[3]).toBe(x - mean);
            expect(cells[4]).toBeCloseTo((x - mean) * dy, 10);
            expect(cells[5]).toBe((x - mean) ** 2);
            expect(cells[6]).toBeCloseTo(e, 10);
            expect(cells[7]).toBeCloseTo(e * e, 10);
        });
        const sums = [...rows[8].querySelectorAll('td')].map((td) => td.textContent.trim());
        expect(number(sums[4])).toBe(REFERENCE.sxy);
        expect(number(sums[5])).toBe(REFERENCE.sxx);
        expect(number(sums[7])).toBeCloseTo(REFERENCE.rss, 10);

        startLearningPage(doc);
        const text = readableText(doc.getElementById('by-hand'));
        expect(text).toContain(REFERENCE.gamma.toFixed(2)); // -0.70
        expect(text).toContain(REFERENCE.alpha.toFixed(1)); // 7.7
        expect(text).toContain(REFERENCE.seGamma.toFixed(4)); // 0.4266
        expect(text).toContain(REFERENCE.statistic.toFixed(2)); // -1.64
        expect(text.replace(/−/g, '-')).toContain(REFERENCE.critical[1].toFixed(2)); // -3.48
        expect(text.replace(/−/g, '-')).toContain(REFERENCE.critical[0].toFixed(2)); // -4.94
        expect(text.replace(/−/g, '-')).toContain(REFERENCE.critical[2].toFixed(2)); // -2.84
        expect(text).toContain(REFERENCE.pvalue.toFixed(2)); // 0.46
    });

    it('links only to anchors that exist on the Analysis page', () => {
        const analysis = readProjectFile('markets/analysis/index.html');
        const anchors = [...PAGE.matchAll(/\/markets\/analysis\/#([a-z0-9-]+)/g)].map((m) => m[1]);
        expect(anchors.length).toBeGreaterThanOrEqual(3);
        anchors.forEach((id) => expect(analysis).toContain('id="' + id + '"'));
    });
});
