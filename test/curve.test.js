import { describe, expect, it, vi } from 'vitest';
import { startDashboard } from '../markets/js/dashboard.js';
import { parseSeriesObservations } from '../markets/js/data/seriesClient.js';
import {
    buildCurveSnapshots,
    classifyCurve,
    classifySegment,
    curveSegments,
    curveSpreads,
    describeCurveShape,
    snapshotAt
} from '../markets/js/ui/curve.js';
import { describeMissingCurve } from '../markets/js/ui/detailPanel.js';
import { MONDAY, jsonResponse, productionPayload, readProjectFile } from './fixtures.js';

// ROADMAP.md Part B, W-07; DECISIONS.md D-023.
const TENORS = [
    { label: '2Y', years: 2 }, { label: '5Y', years: 5 }, { label: '10Y', years: 10 }, { label: '30Y', years: 30 }
];
const series = (pairs) => ({ points: parseSeriesObservations(pairs) });

describe('curve shape', () => {
    it('measures 2s10s and 5s30s in basis points', () => {
        const spreads = curveSpreads(TENORS, [4.0, 4.1, 4.45, 4.72]);
        expect(spreads.twosTens).toBeCloseTo(45, 9);
        expect(spreads.fivesThirties).toBeCloseTo(62, 9);
    });

    it('classifies the curve from 2s10s, flat within ±10 bp', () => {
        expect(classifyCurve(45)).toBe('upward');
        expect(classifyCurve(10)).toBe('flat');
        expect(classifyCurve(-10)).toBe('flat');
        expect(classifyCurve(-10.5)).toBe('inverted');
        expect(classifyCurve(null)).toBeNull();
    });

    it('classifies each step between maturities, flat within ±5 bp', () => {
        expect(classifySegment(5)).toBe('flat');
        expect(classifySegment(5.1)).toBe('rising');
        expect(classifySegment(-6)).toBe('falling');
        expect(curveSegments(TENORS, [4.9, 4.4, 4.42, 4.6]).map((segment) => [segment.from, segment.to, segment.slope]))
            .toEqual([['2Y', '5Y', 'falling'], ['5Y', '10Y', 'flat'], ['10Y', '30Y', 'rising']]);
    });

    it('describes upward-sloping, flat, inverted and partly inverted curves in words', () => {
        expect(describeCurveShape(TENORS, [4.0, 4.1, 4.45, 4.72])).toBe('Upward-sloping: 2s10s +45 bp, 5s30s +62 bp.');
        expect(describeCurveShape(TENORS, [4.4, 4.38, 4.43, 4.5])).toBe('Flat: 2s10s +3 bp, 5s30s +12 bp.');
        expect(describeCurveShape(TENORS, [4.9, 4.2, 3.9, 3.95])).toBe('Inverted: 2s10s −100 bp, 5s30s −25 bp; yields fall from 2Y to 5Y and from 5Y to 10Y.');
        expect(describeCurveShape(TENORS, [4.3, 4.1, 4.5, 4.8])).toBe('Upward-sloping: 2s10s +20 bp, 5s30s +70 bp; but inverted between 2Y and 5Y.');
    });
});

describe('curve snapshots', () => {
    it('uses only observations within 7 days of the requested date', () => {
        const near = series([['2026-06-01', 4.1], ['2026-06-10', 4.2]]);
        const gap = series([['2002-02-15', 5.4], ['2006-02-09', 4.5]]);
        expect(snapshotAt([near, near], '2026-06-08', 'x')).toEqual({ label: 'x', date: '2026-06-01', values: [4.1, 4.1] });
        expect(snapshotAt([near, gap], '2004-06-01', 'x').missing).toEqual([0, 1]);
        expect(snapshotAt([near, near], '2026-06-09', 'x').missing).toEqual([0, 1]);
    });

    it('builds the latest curve with only the requested preset comparison', () => {
        const tenor = series([['2025-12-05', 4.2], ['2026-11-06', 4.6], ['2026-12-07', 4.79]]);
        expect(buildCurveSnapshots([tenor, tenor], ['1y']).map((snapshot) => snapshot.label)).toEqual(['Latest', '1 year earlier']);
        expect(buildCurveSnapshots([tenor, tenor], []).map((snapshot) => snapshot.label)).toEqual(['Latest']);
    });

    it('explains the missing 30-year bond between 2002 and 2006', () => {
        expect(describeMissingCurve('2004-06-01', ['30Y'])).toBe('No complete curve on 1 Jun 2004: no 30Y observation within 7 days before that date. The US Treasury did not issue 30-year bonds between February 2002 and February 2006.');
        expect(describeMissingCurve('1990-01-01', ['5Y'])).not.toMatch(/30-year/);
    });
});

describe('yield curve panel', () => {
    const PAGE = readProjectFile('markets/index.html');
    const LATEST = { us2y: 4.0, us5y: 4.1, us10y: 4.45, us30y: 4.72 };
    const YEAR_AGO = { us2y: 4.9, us5y: 4.2, us10y: 3.9, us30y: 3.95 };
    const PAST = { us2y: 5.0, us5y: 4.6, us10y: 4.2, us30y: 4.3 };

    function fetchImpl() {
        return vi.fn(async (url) => {
            const parsed = new URL(url);
            if (!parsed.pathname.endsWith('/series')) return jsonResponse(productionPayload());
            const id = parsed.searchParams.get('id');
            const observations = parsed.searchParams.get('to') === '2023-07-03'
                ? (id === 'us30y' ? [] : [['2023-06-30', PAST[id]]])
                : [['2025-12-03', YEAR_AGO[id] ?? 1], ['2026-11-06', 1], ['2026-12-04', LATEST[id] ?? 1]];
            return jsonResponse({ id, source: 'FRED: TEST', observations });
        });
    }

    async function openRates() {
        document.documentElement.innerHTML = new DOMParser().parseFromString(PAGE, 'text/html').documentElement.innerHTML;
        const fetch = fetchImpl();
        await startDashboard(document, { hostname: 'vernacchio.live', href: 'https://vernacchio.live/markets/#rates', hash: '#rates' }, { fetchImpl: fetch, now: () => MONDAY });
        const rates = document.querySelector('[data-panel="rates"]');
        await vi.waitFor(() => expect(rates.querySelector('[data-curve-chart] svg')).not.toBeNull());
        return rates;
    }
    const clean = (element) => element.textContent.replace(/\s+/g, ' ').trim();
    // Legend rows are separate spans: join them with spaces, as they are laid out.
    const legendRows = (rates) => [...rates.querySelectorAll('[data-curve-legend] li')]
        .map((item) => [...item.querySelectorAll('span')].map(clean).join(' '));

    it('describes the latest shape and compares with one year earlier by default', async () => {
        const rates = await openRates();
        expect(clean(rates.querySelector('[data-curve-shape]'))).toBe('Upward-sloping: 2s10s +45 bp, 5s30s +62 bp.');
        const legend = legendRows(rates);
        expect(legend).toEqual([
            'Latest 4 Dec 2026 2s10s +45 bp · 5s30s +62 bp',
            '1 year earlier 3 Dec 2025 2s10s −100 bp · 5s30s −25 bp'
        ]);
        const segments = [...rates.querySelectorAll('.chart__segment')].map((line) => line.getAttribute('class'));
        expect(segments).toEqual(['chart__segment chart__segment--rising', 'chart__segment chart__segment--rising', 'chart__segment chart__segment--rising']);
        expect(rates.querySelectorAll('.chart__value-label')).toHaveLength(4);
    });

    it('reports a chosen date without a complete curve instead of mixing dates', async () => {
        const rates = await openRates();
        const input = rates.querySelector('[data-curve-date]');
        input.value = '2023-07-03';
        input.dispatchEvent(new Event('change'));
        await vi.waitFor(() => expect(clean(rates.querySelector('[data-curve-message]'))).toMatch(/^No complete curve on 3 Jul 2023: no 30Y observation/));
        expect(legendRows(rates)).toEqual(['Latest 4 Dec 2026 2s10s +45 bp · 5s30s +62 bp']);
    });
});

describe('date axis ticks', () => {
    it('labels long spans on 1 January of each year, without skipping a year', async () => {
        const { timeAxisTicks } = await import('../markets/js/ui/charts.js');
        const ticks = timeAxisTicks(Date.UTC(2021, 11, 10), Date.UTC(2026, 11, 4), 5);
        expect(ticks.map((t) => new Date(t).toISOString().slice(0, 10)))
            .toEqual(['2022-01-01', '2023-01-01', '2024-01-01', '2025-01-01', '2026-01-01']);
    });

    it('steps by whole years when there are too many to label', async () => {
        const { timeAxisTicks } = await import('../markets/js/ui/charts.js');
        const ticks = timeAxisTicks(Date.UTC(2016, 11, 9), Date.UTC(2026, 11, 8), 3);
        expect(ticks.map((t) => new Date(t).getUTCFullYear())).toEqual([2020, 2025]);
    });

    it('keeps evenly spaced ticks for spans under three years', async () => {
        const { timeAxisTicks } = await import('../markets/js/ui/charts.js');
        const start = Date.UTC(2025, 11, 8);
        const end = Date.UTC(2026, 11, 7);
        const ticks = timeAxisTicks(start, end, 5);
        expect(ticks).toHaveLength(5);
        expect(ticks[0]).toBe(start);
        expect(ticks[4]).toBe(end);
    });
});
