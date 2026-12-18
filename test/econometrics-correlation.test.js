import { afterEach, describe, expect, it, vi } from 'vitest';
import { fisherInterval, meanRolling, pairChanges, pearson, rollingCorrelation } from '../markets/js/analytics/correlation.js';
import {
    analysisHref, calculationSteps, describeRolling, mountRollingCorrelationLab, PAIRS, pairById, rollingAnalysis, sums,
    WINDOW, WORKED, yearPosition
} from '../markets/js/econometrics/labs/rolling-correlation.js';
import { mountLabs, startLearningPage } from '../markets/js/econometrics/page.js';
import { topicById } from '../markets/js/econometrics/topics.js';
import { jsonResponse, readProjectFile } from './fixtures.js';
import { readableText } from './math-text.js';

// Econometrics on the Trading Floor, topic 3 (ROADMAP.md M8): correlation and rolling correlation.
// The worked example is checked against scipy and pandas; the lab's calculations against the
// analytics modules it reuses (themselves validated against numpy and scipy).
const PAGE = readProjectFile('markets/econometrics/rolling-correlation/index.html');
const REFERENCE = JSON.parse(readProjectFile('test/fixtures/econometrics/teaching-reference.json')).corrWorked;
const TODAY = '2026-12-09';
const NOW = () => Date.parse(TODAY + 'T12:00:00Z');

function load(html) {
    document.documentElement.innerHTML = html.replace(/^[\s\S]*?<html[^>]*>/i, '').replace(/<\/html>\s*$/i, '');
    return document;
}

afterEach(() => {
    document.documentElement.innerHTML = '<head></head><body></body>';
});

// Ten years of business days from seeded random walks. USD/JPY follows the US 2-year yield in the
// first half and not at all in the second, so its rolling correlation changes; the 10-year shares
// most of the 2-year's moves throughout; EUR/USD and GBP/USD share a dollar factor.
function marketData() {
    let seed = 20261209;
    const random = () => {
        seed = (seed * 1103515245 + 12345) % 2147483648;
        return seed / 2147483648 - 0.5;
    };
    const series = { us2y: [], us10y: [], usdjpy: [], eurusd: [], gbpusd: [] };
    const level = { us2y: 1.5, us10y: 2.4, usdjpy: 110, eurusd: 1.15, gbpusd: 1.3 };
    for (let time = Date.parse('2016-12-01T00:00:00Z'); time <= Date.parse(TODAY + 'T00:00:00Z'); time += 86400000) {
        const day = new Date(time).getUTCDay();
        if (day === 0 || day === 6) continue;
        const date = new Date(time).toISOString().slice(0, 10);
        const front = random() * 0.12;
        const dollar = random();
        level.us2y += front;
        level.us10y += 0.8 * front + random() * 0.05;
        const link = date < '2021-12-01' ? 0.06 : 0;
        level.usdjpy *= 1 + (link * front * 100 + random() * 0.8) / 100;
        level.eurusd *= 1 + (dollar * 0.6 + random() * 0.4) / 100;
        level.gbpusd *= 1 + (dollar * 0.6 + random() * 0.4) / 100;
        Object.keys(series).forEach((id) => series[id].push([date, Number(level[id].toFixed(5))]));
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

describe('the worked example against scipy and pandas', () => {
    it('uses the reference data', () => {
        expect([...WORKED.x]).toEqual(REFERENCE.x);
        expect([...WORKED.y]).toEqual(REFERENCE.y);
        expect(WORKED.window).toBe(REFERENCE.window);
    });

    it('reproduces the correlation, its interval, the rolling values and the band', () => {
        const r = pearson(WORKED.x, WORKED.y);
        expect(r).toBeCloseTo(REFERENCE.r, 12);
        const interval = fisherInterval(r, WORKED.x.length);
        expect(interval.lower).toBeCloseTo(REFERENCE.interval[0], 6);
        expect(interval.upper).toBeCloseTo(REFERENCE.interval[1], 6);
        const keys = WORKED.x.map((_, index) => 'week ' + (index + 1));
        const rolling = rollingCorrelation(keys, [...WORKED.x], [...WORKED.y], WORKED.window);
        expect(rolling.map((point) => point.key)).toEqual(['week 4', 'week 5', 'week 6', 'week 7', 'week 8']);
        rolling.forEach((point, index) => expect(point.r).toBeCloseTo(REFERENCE.rolling[index], 10));
        expect(meanRolling(rolling)).toBeCloseTo(REFERENCE.rollingMean, 10);
        const band = fisherInterval(r, WORKED.window);
        expect(band.lower).toBeCloseTo(REFERENCE.band[0], 6);
        expect(band.upper).toBeCloseTo(REFERENCE.band[1], 6);
        const first = sums(WORKED.x.slice(0, 4), WORKED.y.slice(0, 4));
        expect(first.sxy).toBeCloseTo(REFERENCE.firstWindow.sxy, 12);
        expect(first.sxx).toBeCloseTo(REFERENCE.firstWindow.sxx, 12);
        expect(first.syy).toBeCloseTo(REFERENCE.firstWindow.syy, 12);
    });
});

describe('the rolling analysis of a pair', () => {
    const fxRates = pairById('fx-rates');
    const analyse = (pair, window) => rollingAnalysis(pair, points(DATA[pair.a.id]), points(DATA[pair.b.id]), { window, today: TODAY });

    it('is the analytics correlation of the pair, over ten years of weekly changes', () => {
        const result = analyse(fxRates, 26);
        expect(result.from).toBe('2016-12-09');
        const within = (pairs) => points(pairs).filter((point) => point.date >= '2016-12-09');
        const direct = pairChanges({ points: within(DATA.us2y), unit: 'percent' }, { points: within(DATA.usdjpy), unit: 'fx-rate' }, 'weekly');
        expect(result.n).toBe(direct.x.length);
        expect(result.r).toBeCloseTo(pearson(direct.x, direct.y), 12);
        expect(result.rolling).toHaveLength(result.n - 26 + 1);
        expect(result.rolling).toEqual(rollingCorrelation(direct.keys, direct.x, direct.y, 26));
        expect(result.band).toEqual(fisherInterval(result.r, 26));
        expect(result.interval).toEqual(fisherInterval(result.r, result.n));
        const outside = result.rolling.filter((point) => point.r < result.band.lower || point.r > result.band.upper).length;
        expect(result.outside).toBe(outside);
        expect(result.low.r).toBe(Math.min(...result.rolling.map((point) => point.r)));
        expect(result.high.r).toBe(Math.max(...result.rolling.map((point) => point.r)));
    });

    it('narrows the band as the window lengthens', () => {
        const short = analyse(fxRates, 13);
        const long = analyse(fxRates, 104);
        expect(short.band.upper - short.band.lower).toBeGreaterThan(long.band.upper - long.band.lower);
        expect(long.rolling).toHaveLength(long.n - 103);
    });

    it('reads a relationship that changed, and one that did not, from the statistics', () => {
        const changed = describeRolling(analyse(fxRates, 52)).join(' ');
        expect(changed).toMatch(/^Over the full sample, \d+ weekly changes/);
        expect(changed).toContain('far above the roughly 5% that sampling alone would give');
        expect(changed).toContain('the relationship itself appears to have changed');
        const curve = analyse(pairById('curve'), 52);
        expect(curve.r).toBeGreaterThan(0.8);
        expect(describeRolling(curve).join(' ')).toContain('largely what sampling noise around a steady relationship would produce');
        expect(describeRolling({ ...curve, r: null })).toEqual(['There are too few common observations in this sample for a correlation.']);
    });

    it('builds the calculation steps from the sample', () => {
        const result = analyse(fxRates, 26);
        const steps = calculationSteps(result).join(' ');
        expect(steps).toContain('\\frac{S_{xy}}{\\sqrt{S_{xx} S_{yy}}}');
        expect(steps).toContain('\\sqrt{w - 3}');
        expect(steps).toContain(result.band.upper.toFixed(3));
    });

    it('places weeks on a calendar axis and links each pair to the Analysis page', () => {
        expect(yearPosition('2024-01-01')).toBe(2024);
        expect(yearPosition('2024-07-02')).toBeCloseTo(2024.5, 2);
        expect(PAIRS.map(analysisHref)).toEqual([
            '/markets/analysis/?s=us2y,usdjpy&p=10y&f=w&t=changes',
            '/markets/analysis/?s=us2y,us10y&p=10y&f=w&t=changes',
            '/markets/analysis/?s=eurusd,gbpusd&p=10y&f=w&t=changes'
        ]);
    });
});

describe('the experiment', () => {
    async function mount(options = {}) {
        load(PAGE);
        const container = document.querySelector('[data-lab="rolling-correlation"]');
        const result = await mountRollingCorrelationLab(container, { fetchImpl: fetchMock(), now: NOW, doc: document, location: new URL('https://vernacchio.live/markets/econometrics/rolling-correlation/'), ...options });
        return { container, result };
    }

    it('loads the first pair and shows the 26-week window', async () => {
        const fetchImpl = fetchMock();
        const { container } = await mount({ fetchImpl });
        expect(fetchImpl).toHaveBeenCalledTimes(2);
        expect(fetchImpl.mock.calls[0][0]).toContain('https://vernacchio-markets-api.theo-vernacchio.workers.dev/api/series?id=us2y&from=2016-12-09&to=2026-12-09');
        expect(container.querySelector('.lab__fallback')).toBeNull();
        expect(container.querySelector('[data-rc-status]')).toBeNull();
        expect(container.querySelector('[data-choice="fx-rates"]').getAttribute('aria-pressed')).toBe('true');
        expect(container.querySelector('[data-rc-window]').value).toBe(String(WINDOW.initial));
        expect(container.querySelector('[data-rc-window-value]').textContent).toBe('26 weeks');
        expect(container.querySelector('[data-rc-plot] svg').getAttribute('aria-label')).toMatch(/^Rolling 26-week correlation of weekly changes in US 2Y and USD\/JPY/);
        expect(container.querySelectorAll('[data-rc-plot] .lab__band')).toHaveLength(1);
        expect(container.querySelectorAll('[data-rc-plot] .lab__path')).toHaveLength(1);
        expect(container.querySelector('[data-rc-source]').textContent).toContain('FRED (DGS2, US 2Y; DEXJPUS, USD/JPY)');
        expect(container.querySelector('[data-rc-why]').textContent).toContain('Why this pair.');
        expect(container.querySelector('[data-rc-analysis]').getAttribute('href')).toBe('/markets/analysis/?s=us2y,usdjpy&p=10y&f=w&t=changes');
        expect(container.textContent).not.toMatch(/\\\(|\\\)|\\\[/);
    });

    it('recomputes when the window moves and loads only the series it lacks for another pair', async () => {
        const fetchImpl = fetchMock();
        const { container } = await mount({ fetchImpl });
        const input = container.querySelector('[data-rc-window]');
        input.value = '104';
        input.dispatchEvent(new Event('input'));
        expect(container.querySelector('[data-rc-window-value]').textContent).toBe('104 weeks');
        expect(container.querySelector('[data-lab-announcer]').textContent).toMatch(/^USD\/JPY and US 2Y, 104-week window: full-sample correlation/);
        container.querySelector('[data-choice="curve"]').click();
        await vi.waitFor(() => expect(container.querySelector('[data-rc-title]').textContent).toContain('US 2Y and US 10Y'));
        // The 2-year yield is already in the client's cache: only the 10-year is requested.
        expect(fetchImpl).toHaveBeenCalledTimes(3);
        expect(new URL(fetchImpl.mock.calls[2][0]).searchParams.get('id')).toBe('us10y');
        expect(container.querySelector('[data-choice="curve"]').getAttribute('aria-pressed')).toBe('true');
        expect(container.querySelector('[data-rc-source]').textContent).not.toContain('H.10');
    });

    it('says so when the data cannot be loaded or the service is not configured', async () => {
        const failing = vi.fn(async () => jsonResponse({ error: 'down' }, 503));
        const { container } = await mount({ fetchImpl: failing });
        expect(container.querySelector('[data-rc-status]').textContent).toMatch(/could not be loaded/);
        load(PAGE.replace(/<meta name="market-data-endpoint"[^>]*>/, ''));
        const bare = document.querySelector('[data-lab="rolling-correlation"]');
        await mountRollingCorrelationLab(bare, { fetchImpl: fetchMock(), now: NOW, doc: document, location: new URL('https://vernacchio.live/') });
        expect(bare.querySelector('[data-rc-status]').textContent).toMatch(/not configured/);
    });

    it('is mounted by the page shell from data-lab', async () => {
        load(PAGE);
        const original = globalThis.fetch;
        globalThis.fetch = fetchMock();
        try {
            await mountLabs(document);
            await vi.waitFor(() => expect(document.querySelector('[data-rc-stats] dd')).not.toBeNull());
        } finally {
            globalThis.fetch = original;
        }
    });
});

describe('Topic 3 page', () => {
    it('is registered as topic 3 and follows the ten-part structure', () => {
        const topic = topicById('rolling-correlation');
        expect(topic.number).toBe(3);
        const doc = load(PAGE);
        expect(doc.querySelector('h1').textContent).toBe(topic.title);
        expect(doc.getElementById('question-title').textContent).toBe(topic.question);
        const ids = [...doc.querySelectorAll('.lesson__section')].map((section) => section.id);
        expect(ids).toEqual(['question', 'desk', 'intuition', 'experiment', 'mathematics', 'by-hand', 'reading', 'limits', 'markets', 'further']);
        doc.querySelectorAll('.lesson__contents a').forEach((a) => expect(doc.getElementById(a.getAttribute('href').slice(1))).not.toBeNull());
    });

    it('loads KaTeX before the page module and names the production data service', () => {
        expect(PAGE.indexOf('/lib/katex/katex.min.js')).toBeLessThan(PAGE.indexOf('/markets/js/econometrics/app.js'));
        expect(PAGE.indexOf('/markets/js/econometrics/entry.js')).toBeLessThan(PAGE.indexOf('<title>'));
        expect(PAGE).toContain('data-topic="rolling-correlation"></script>');
        expect(PAGE).toContain('content="https://vernacchio-markets-api.theo-vernacchio.workers.dev/api/market-data"');
    });

    it('labels the worked data as constructed and prints the reference figures', () => {
        const doc = load(PAGE);
        expect(doc.getElementById('by-hand').textContent.replace(/\s+/g, ' ')).toMatch(/constructed numbers for illustration, not market records/);
        const number = (text) => Number(text.trim().replace('−', '-').replace('+', ''));
        const rows = [...doc.querySelectorAll('[data-worked-corr] tbody tr')];
        rows.slice(0, 8).forEach((row, index) => {
            const cells = [...row.querySelectorAll('td')].map((td) => td.textContent.trim());
            const x = REFERENCE.x[index];
            const y = REFERENCE.y[index];
            expect(number(cells[0])).toBe(x);
            expect(number(cells[1])).toBe(y);
            expect(number(cells[2])).toBeCloseTo(x * y, 10);
            expect(number(cells[3])).toBe(x * x);
            expect(number(cells[4])).toBeCloseTo(y * y, 10);
            const rolling = index >= REFERENCE.window - 1 ? REFERENCE.rolling[index - REFERENCE.window + 1] : null;
            if (rolling === null) expect(cells[5]).toBe('');
            else expect(Math.abs(number(cells[5]) - rolling)).toBeLessThanOrEqual(0.005);
        });
        const totals = [...rows[8].querySelectorAll('td')].map((td) => number(td.textContent));
        expect(totals.slice(0, 5)).toEqual([0, 0, 1.2, 116, 0.46]);

        startLearningPage(doc);
        const text = readableText(doc.getElementById('by-hand'));
        expect(text).toContain(REFERENCE.r.toFixed(3)); // 0.164
        expect(text).toContain(REFERENCE.z.toFixed(3)); // 0.166
        expect(text).toContain(REFERENCE.interval[0].toFixed(3)); // -0.611
        expect(text).toContain(REFERENCE.interval[1].toFixed(3)); // 0.779
        expect(text).toContain(REFERENCE.firstWindow.r.toFixed(3)); // 0.951
        expect(text).toContain(REFERENCE.rollingMean.toFixed(2)); // 0.03
        expect(text).toContain(REFERENCE.band[0].toFixed(3)); // -0.946
        expect(text).toContain(REFERENCE.band[1].toFixed(3)); // 0.972
    });

    it('quotes band widths that match the Fisher interval', () => {
        const text = load(PAGE).getElementById('mathematics').textContent.replace(/\s+/g, ' ');
        const band = (w) => fisherInterval(0.5, w);
        expect(text).toContain('about ' + band(26).lower.toFixed(2) + ' to ' + band(26).upper.toFixed(2) + ' for 26 weeks');
        expect(text).toContain(band(52).lower.toFixed(2) + ' to ' + band(52).upper.toFixed(2) + ' for 52 weeks');
        expect(band(13).upper.toFixed(2)).toBe('0.82');
    });

    it('links only to anchors that exist on the Analysis page', () => {
        const analysis = readProjectFile('markets/analysis/index.html');
        const anchors = [...PAGE.matchAll(/\/markets\/analysis\/#([a-z0-9-]+)/g)].map((m) => m[1]);
        expect(anchors.length).toBeGreaterThan(3);
        anchors.forEach((id) => expect(analysis).toContain('id="' + id + '"'));
    });
});
