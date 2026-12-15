import { describe, expect, it, vi } from 'vitest';
import { describeCorrelation, startAnalysisPage } from '../markets/js/analysis/page.js';
import { prepareCorrelation } from '../markets/js/analysis/prepare.js';
import { getIndicator } from '../markets/js/indicators.js';
import { jsonResponse, readProjectFile } from './fixtures.js';
import { readableText } from './math-text.js';

// The correlation section of the Analysis page (ROADMAP.md M3.2).
const TODAY = '2026-12-09';
const PAGE = readProjectFile('markets/analysis/index.html');

// Deterministic weekly series over two years: a yield, an FX rate that partly follows
// the yield's changes, and an oil price that does not.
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

describe('correlation preparation', () => {
    it('gives every pair its own N and a rolling and by-year view of the focus pair', () => {
        const prepared = prepareCorrelation(series(['us2y', 'usdjpy', 'wti']), { frequency: 'weekly', window: 26, pair: null });
        expect(prepared.pairs.map((pair) => [pair.a.id, pair.b.id, pair.n])).toEqual([
            ['us2y', 'usdjpy', 103], ['us2y', 'wti', 103], ['usdjpy', 'wti', 103]
        ]);
        expect(prepared.focus.a.id).toBe('us2y');
        expect(prepared.rolling).toHaveLength(103 - 26 + 1);
        expect(prepared.byYear.map((year) => year.year)).toEqual(['2024', '2025', '2026']);
        expect(prepared.focus.r).toBeGreaterThan(0.5);
    });

    it('reads the result in plain English with its sample, interval and limits, without a verdict', () => {
        const prepared = prepareCorrelation(series(['us2y', 'usdjpy']), { frequency: 'weekly', window: 26, pair: null });
        const reading = describeCorrelation(prepared).join(' ');
        expect(reading).toMatch(/^Over 103 weekly changes from 6 Dec 2024 to /);
        expect(reading).toMatch(/95% interval/);
        expect(reading).toMatch(/\\\(r\^2 = 0\.\d\d\\\): a straight line/);
        expect(reading).toMatch(/rolling 26-week windows it ranged from/);
        expect(reading).toMatch(/does not show that one market moves the other/);
        expect(reading).not.toMatch(/\b(strong|weak|significant)\b/i);
    });
});

describe('correlation section on the page', () => {
    it('shows the statistics, the reading, the rolling chart and the years for two series', async () => {
        await open('?s=us2y,usdjpy&p=5y&f=w&t=levels');
        expect(document.querySelector('[data-correlation]')).not.toBeNull();
        const stats = Object.fromEntries([...document.querySelectorAll('[data-correlation-stats] div')]
            .map((row) => [readableText(row.querySelector('dt')), row.querySelector('dd').textContent]));
        expect(stats['N (changes)']).toBe('103');
        expect(stats['Correlation r']).toMatch(/^0\.\d\d$/);
        expect(stats['95% interval']).toMatch(/^0\.\d\d to 0\.\d\d$/);
        expect(text('[data-correlation-reading]')).toMatch(/does not show that one market moves the other/);
        expect(text('[data-correlation-levels]')).toMatch(/For contrast, the correlation of the levels/);
        expect(document.querySelector('.analysis__chart--rolling svg')).not.toBeNull();
        expect(document.querySelector('.analysis__chart--rolling .chart__reference')).not.toBeNull();
        expect(document.querySelectorAll('[data-correlation-years] tbody tr')).toHaveLength(3);
        expect(document.querySelector('[data-correlation-matrix]')).toBeNull();
    });

    it('shows a matrix with N for three series and lets the focus pair be chosen', async () => {
        const history = await open('?s=us2y,usdjpy,wti&p=5y&f=w&t=levels');
        expect(document.querySelectorAll('[data-correlation-matrix] tbody tr')).toHaveLength(3);
        expect(text('[data-correlation-matrix]')).toMatch(/N 103/);
        const pair = document.querySelector('[data-correlation-pair]');
        pair.value = 'usdjpy,wti';
        pair.dispatchEvent(new Event('change'));
        await vi.waitFor(() => expect(lastUrl(history)).toBe('?s=us2y,usdjpy,wti&p=5y&f=w&t=levels&c=usdjpy,wti'));
        await vi.waitFor(() => expect(text('.analysis__subheading')).toMatch(/US dollar \/ Japanese yen and/));
    });

    it('keeps the rolling window in the URL and resets it when the frequency changes', async () => {
        const history = await open('?s=us2y,usdjpy&p=5y&f=w&t=levels&w=52');
        expect(document.querySelector('[data-correlation-window]').value).toBe('52');
        const window = document.querySelector('[data-correlation-window]');
        window.value = '13';
        window.dispatchEvent(new Event('change'));
        await vi.waitFor(() => expect(lastUrl(history)).toBe('?s=us2y,usdjpy&p=5y&f=w&t=levels&w=13'));
        const monthly = document.querySelector('input[name="frequency"][value="monthly"]');
        monthly.checked = true;
        monthly.dispatchEvent(new Event('change'));
        await vi.waitFor(() => expect(lastUrl(history)).toBe('?s=us2y,usdjpy&p=5y&f=m&t=levels'));
    });

    it('reports an unavailable window from the URL', async () => {
        await open('?s=us2y,usdjpy&f=w&w=7');
        expect(text('[data-analysis-notice]')).toMatch(/rolling window of “7” is not available/);
    });

    it('omits the section for a single series', async () => {
        await open('?s=us2y');
        expect(document.querySelector('[data-correlation]')).toBeNull();
    });
});
