import { beforeEach, describe, expect, it, vi } from 'vitest';
import { nearestIndex, niceTicks } from '../markets/js/ui/charts.js';
import { buildCurveSnapshots, describePeriodChange } from '../markets/js/ui/detailPanel.js';
import {
    parseSeriesObservations,
    SeriesClient,
    seriesEndpointFor,
    shiftDate,
    valueOnOrBefore
} from '../markets/js/data/seriesClient.js';
import { getIndicator } from '../markets/js/indicators.js';
import { startHomeSnapshot } from '../markets/js/homeSnapshot.js';
import { ENDPOINT, MONDAY, jsonResponse, productionPayload, readProjectFile } from './fixtures.js';

const points = (pairs) => parseSeriesObservations(pairs);

describe('series client', () => {
    it('derives the series endpoint from the market-data endpoint', () => {
        expect(seriesEndpointFor(ENDPOINT)).toBe('https://vernacchio-markets-api.theo-vernacchio.workers.dev/api/series');
        expect(seriesEndpointFor('http://localhost:8787/api/market-data')).toBe('http://localhost:8787/api/series');
    });

    it('keeps only valid observations, sorted and de-duplicated by date', () => {
        const parsed = points([['2026-12-03', 5], ['2026-12-01', 4], ['2026-02-30', 1], ['2026-12-02', null], ['bad'], ['2026-12-01', 9]]);
        expect(parsed.map((point) => [point.date, point.value])).toEqual([['2026-12-01', 4], ['2026-12-03', 5]]);
    });

    it('caches a range and retries after a failure', async () => {
        const fetchImpl = vi.fn()
            .mockResolvedValueOnce(jsonResponse({ error: 'The data provider returned an error.' }, 502))
            .mockResolvedValue(jsonResponse({ source: 'FRED: DGS10', observations: [['2026-12-03', 5.08]] }));
        const client = new SeriesClient({ endpoint: seriesEndpointFor(ENDPOINT), fetchImpl });

        await expect(client.fetchSeries('us10y', { from: '2026-01-01' })).rejects.toThrow('The data provider returned an error.');
        const first = await client.fetchSeries('us10y', { from: '2026-01-01' });
        const second = await client.fetchSeries('us10y', { from: '2026-01-01' });
        expect(first).toBe(second);
        expect(fetchImpl).toHaveBeenCalledTimes(2);
        expect(new URL(fetchImpl.mock.calls[1][0]).search).toBe('?id=us10y&from=2026-01-01');
    });

    it('passes on the source citation an indicator carries, and null when it has none', async () => {
        const fetchImpl = vi.fn(async (url) => {
            const id = new URL(url).searchParams.get('id');
            return jsonResponse({ id, source: 'x', fetchedAt: '2026-12-09T10:00:00Z', observations: [['2026-12-08', 1]], ...(id === 'jp2y' ? { attribution: 'Source: Ministry of Finance, Japan website' } : {}) });
        });
        const client = new SeriesClient({ endpoint: seriesEndpointFor(ENDPOINT), fetchImpl });
        expect((await client.fetchSeries('jp2y', { from: '2026-12-01' })).attribution).toBe('Source: Ministry of Finance, Japan website');
        expect((await client.fetchSeries('us10y', { from: '2026-12-01' })).attribution).toBeNull();
    });

    it('shifts dates by calendar months and years, clamping the day', () => {
        expect(shiftDate('2026-03-31', { months: 1 })).toBe('2026-02-28');
        expect(shiftDate('2026-01-15', { months: 1 })).toBe('2025-12-15');
        expect(shiftDate('2028-02-29', { years: 1 })).toBe('2027-02-28');
    });

    it('finds the last observation on or before a date', () => {
        const series = points([['2026-12-01', 1], ['2026-12-03', 3]]);
        expect(valueOnOrBefore(series, '2026-12-02').value).toBe(1);
        expect(valueOnOrBefore(series, '2026-12-03').value).toBe(3);
        expect(valueOnOrBefore(series, '2026-11-30')).toBeNull();
    });
});

describe('yield curve snapshots', () => {
    const tenor = (latest, monthAgo, yearAgo) => ({
        points: points([['2025-12-05', yearAgo], ['2026-11-06', monthAgo], ['2026-12-07', latest]])
    });

    it('compares the latest curve with one month and one year earlier, from real observations only', () => {
        const snapshots = buildCurveSnapshots([tenor(4.79, 4.6, 4.2), tenor(5.01, 4.9, 4.4)]);
        expect(snapshots).toEqual([
            { label: 'Latest', date: '2026-12-07', values: [4.79, 5.01] },
            { label: '1 month earlier', date: '2026-11-06', values: [4.6, 4.9] },
            { label: '1 year earlier', date: '2025-12-05', values: [4.2, 4.4] }
        ]);
    });

    it('omits a snapshot that lies before the available history', () => {
        const short = { points: points([['2026-11-06', 4.6], ['2026-12-07', 4.79]]) };
        expect(buildCurveSnapshots([short, short]).map((snapshot) => snapshot.label)).toEqual(['Latest', '1 month earlier']);
    });
});

describe('period change', () => {
    it('measures yield moves over a range in basis points', () => {
        const move = describePeriodChange(getIndicator('us10y'), points([['2026-01-02', 4.5], ['2026-12-03', 5.08]]));
        expect(move).toMatchObject({ text: '+58 bp', direction: 'up' });
    });

    it('measures price moves in the unit and per cent', () => {
        const move = describePeriodChange(getIndicator('wti'), points([['2026-01-02', 80], ['2026-12-01', 86.72]]));
        expect(move).toMatchObject({ text: '+$6.72 (+8.40%)', direction: 'up' });
    });
});

describe('chart helpers', () => {
    it('produces round axis ticks that cover the data', () => {
        expect(niceTicks(4.12, 5.08, 5)).toEqual([4, 4.2, 4.4, 4.6, 4.8, 5, 5.2]);
        expect(niceTicks(-15, 22, 5)).toEqual([-20, -10, 0, 10, 20, 30]);
        expect(niceTicks(5, 5, 5).length).toBeGreaterThan(1);
    });

    it('finds the nearest point for the crosshair', () => {
        const series = [{ x: 0 }, { x: 10 }, { x: 20 }];
        expect(nearestIndex(series, 4)).toBe(0);
        expect(nearestIndex(series, 6)).toBe(1);
        expect(nearestIndex(series, 99)).toBe(2);
    });
});

describe('homepage market snapshot', () => {
    beforeEach(() => {
        const parsed = new DOMParser().parseFromString(readProjectFile('index.html'), 'text/html');
        document.head.innerHTML = parsed.head.innerHTML;
        document.body.innerHTML = parsed.body.innerHTML;
        vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    it('fills the four headline quotes and the 10-year sparkline from the API', async () => {
        const fetchImpl = vi.fn(async (url) => (new URL(url).pathname.endsWith('/series')
            ? jsonResponse({ source: 'FRED: DGS10', observations: [['2026-09-08', 4.6], ['2026-12-03', 5.08]] })
            : jsonResponse(productionPayload())));
        await startHomeSnapshot(document, new URL('https://vernacchio.live/'), { fetchImpl, now: () => MONDAY });

        const us10y = document.querySelector('.home-quote[data-indicator="us10y"]');
        expect(us10y.querySelector('[data-quote-value]').textContent).toBe('5.08%');
        expect(us10y.getAttribute('href')).toBe('/markets/#rates/us10y');
        expect(new URL(fetchImpl.mock.calls[0][0]).searchParams.get('ids')).toBe('us10y,us2s10s,eurusd,usdbroad');
        expect(document.querySelector('[data-home-spark] svg')).not.toBeNull();
        expect(document.querySelector('[data-home-status]').textContent).toBe('Observed 3 Dec 2026 – 4 Dec 2026');
    });

    it('shows unavailable quotes, not invented ones, when the API cannot be reached', async () => {
        const fetchImpl = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
        await startHomeSnapshot(document, new URL('https://vernacchio.live/'), { fetchImpl, now: () => MONDAY });

        const us10y = document.querySelector('.home-quote[data-indicator="us10y"]');
        expect(us10y.querySelector('[data-quote-value]').textContent).toBe('—');
        expect(us10y.dataset.status).toBe('error');
        expect(document.querySelector('[data-home-status]').textContent).toBe('Data temporarily unavailable');
        expect(document.querySelector('.home-markets__spark').hidden).toBe(true);
    });
});

describe('site navigation', () => {
    it('links to the markets dashboard from the article navigation', () => {
        const nav = readProjectFile('articles/article_design.html');
        expect(nav).toContain('href="/markets/"');
        expect(nav).not.toContain('/signup.html');
    });
});
