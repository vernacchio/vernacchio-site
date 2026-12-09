import { describe, expect, it, vi } from 'vitest';
import { MarketDataClient, MarketDataRequestError } from '../markets/js/data/marketDataClient.js';
import { INDICATORS } from '../markets/js/indicators.js';
import {
    ENDPOINT,
    MONDAY,
    WEDNESDAY,
    jsonResponse,
    notIntegrated,
    productionPayload,
    us10yOk,
    eurusdOk,
    replaceRecord
} from './fixtures.js';

function clientReturning(response) {
    const fetchImpl = vi.fn().mockImplementation(async () =>
        typeof response === 'function' ? response() : response.clone()
    );
    return { client: new MarketDataClient({ endpoint: ENDPOINT, fetchImpl }), fetchImpl };
}

const byId = (results) => Object.fromEntries(results.map((result) => [result.id, result]));

describe('MarketDataClient.fetchIndicators', () => {
    it('requests every indicator in one call with an Accept header', async () => {
        const { client, fetchImpl } = clientReturning(jsonResponse(productionPayload()));
        await client.fetchIndicators(INDICATORS, { now: MONDAY });

        expect(fetchImpl).toHaveBeenCalledTimes(1);
        const [url, init] = fetchImpl.mock.calls[0];
        expect(new URL(url).searchParams.get('ids')).toBe(INDICATORS.map((indicator) => indicator.id).join(','));
        expect(init.headers).toEqual({ Accept: 'application/json' });
    });

    it('normalises a successful observation, keeping observation date, retrieval time and basis-point change', async () => {
        const { client } = clientReturning(jsonResponse(productionPayload()));
        const results = byId(await client.fetchIndicators(INDICATORS, { now: MONDAY }));

        expect(results.us10y).toMatchObject({
            id: 'us10y',
            status: 'success',
            value: 5.08,
            source: 'FRED: DGS10',
            asOf: '2026-12-03',
            fetchedAt: '2026-12-06T17:11:30.614Z',
            previousValue: 5.07,
            previousAsOf: '2026-12-02',
            change: 0.01,
            changeBasisPoints: 1,
            changePercent: null
        });
        expect(results.us10y.meta).toMatchObject({ unit: 'percent', decimals: 2, shortName: 'US 10Y' });
    });

    it('distinguishes not-yet-connected indicators from missing observations', async () => {
        const payload = productionPayload();
        replaceRecord(payload, { id: 'us10y', status: 'missing', value: null, source: 'FRED: DGS10', asOf: null, fetchedAt: '2026-12-06T17:11:30.614Z' });
        const { client } = clientReturning(jsonResponse(payload));
        const results = byId(await client.fetchIndicators(INDICATORS, { now: MONDAY }));

        expect(results.us10y).toMatchObject({ status: 'missing', reason: 'no-observations', source: 'FRED: DGS10' });
        expect(results.gold).toMatchObject({ status: 'missing', reason: 'not-connected', source: null });
    });

    it('marks a daily observation stale after more than three weekdays', async () => {
        const { client } = clientReturning(jsonResponse(productionPayload()));
        const results = byId(await client.fetchIndicators(INDICATORS, { now: WEDNESDAY }));

        expect(results.us10y.status).toBe('stale');
        expect(results.us10y.value).toBe(5.08);
    });

    it('honours an explicit stale status from the API', async () => {
        const payload = productionPayload();
        replaceRecord(payload, us10yOk({ status: 'stale' }));
        const { client } = clientReturning(jsonResponse(payload));
        const results = byId(await client.fetchIndicators(INDICATORS, { now: MONDAY }));

        expect(results.us10y.status).toBe('stale');
    });

    it('keeps valid indicators when the API reports a provider error for another (HTTP 502)', async () => {
        const body = {
            indicators: [
                { id: 'us10y', status: 'error', value: null, source: 'FRED: DGS10', asOf: null, fetchedAt: '2026-12-06T17:11:30.614Z', error: 'The FRED API returned HTTP 500.' },
                { id: 'eurusd', status: 'ok', value: 1.0523, source: 'FRED: DEXUSEU', asOf: '2026-12-04', fetchedAt: '2026-12-06T17:11:30.614Z' },
                notIntegrated('gold'),
                notIntegrated('sp500')
            ]
        };
        const { client } = clientReturning(jsonResponse(body, 502));
        const results = byId(await client.fetchIndicators(INDICATORS, { now: MONDAY }));

        expect(results.us10y).toMatchObject({ status: 'error', error: 'The FRED API returned HTTP 500.', value: null });
        expect(results.eurusd).toMatchObject({ status: 'success', value: 1.0523, asOf: '2026-12-04' });
        expect(results.gold).toMatchObject({ status: 'missing', reason: 'not-connected' });
        expect(results.us2y).toMatchObject({ status: 'missing', reason: 'no-observations' });
    });

    it('rejects when the response has no indicators array (for example HTTP 403)', async () => {
        const { client } = clientReturning(jsonResponse({ error: 'This origin is not allowed.' }, 403));
        const failure = client.fetchIndicators(INDICATORS, { now: MONDAY });

        await expect(failure).rejects.toBeInstanceOf(MarketDataRequestError);
        await expect(client.fetchIndicators(INDICATORS, { now: MONDAY })).rejects.toThrow('HTTP 403');
    });

    it('rejects on malformed JSON and on network failure', async () => {
        const malformed = clientReturning(() => new Response('{', { status: 200 })).client;
        await expect(malformed.fetchIndicators(INDICATORS, { now: MONDAY })).rejects.toThrow('did not contain an indicators array');

        const offline = new MarketDataClient({
            endpoint: ENDPOINT,
            fetchImpl: vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))
        });
        await expect(offline.fetchIndicators(INDICATORS, { now: MONDAY })).rejects.toThrow('could not be reached');
    });

    it('isolates malformed and duplicate records to their own indicator', async () => {
        const body = {
            indicators: [
                us10yOk(),
                { status: 'ok', value: 1 },
                { id: 'eurusd', status: 'ok', value: 1.05, source: 'X', asOf: '2026-12-04' },
                { id: 'eurusd', status: 'ok', value: 1.06, source: 'X', asOf: '2026-12-04' },
                { id: 'gbpusd', status: 'ok', value: 'not a number', source: 'X', asOf: '2026-12-04' },
                { id: 'usdjpy', status: 'ok', value: 150, source: 'X', asOf: '2026-02-30' },
                { id: 'wti', status: 'unexpected', value: 80, source: 'X', asOf: '2026-12-04' }
            ]
        };
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        const { client } = clientReturning(jsonResponse(body));
        const results = byId(await client.fetchIndicators(INDICATORS, { now: MONDAY }));

        expect(results.us10y.status).toBe('success');
        expect(results.eurusd).toMatchObject({ status: 'error', error: expect.stringContaining('duplicate') });
        expect(results.gbpusd.status).toBe('error');
        expect(results.usdjpy.status).toBe('error');
        expect(results.wti).toMatchObject({ status: 'error', error: expect.stringContaining('unsupported') });
    });

    it('drops a basis-point change that lacks a valid comparison date', async () => {
        const payload = productionPayload();
        replaceRecord(payload, us10yOk({ previousAsOf: null, previousValue: null, change: null, changeBasisPoints: null }));
        const { client } = clientReturning(jsonResponse(payload));
        const results = byId(await client.fetchIndicators(INDICATORS, { now: MONDAY }));

        expect(results.us10y).toMatchObject({ status: 'success', changeBasisPoints: null, previousAsOf: null });
    });

    it('uses the API metadata for units, decimals and freshness, falling back to local configuration', async () => {
        const payload = productionPayload();
        payload.indicators = payload.indicators.map((record) =>
            record.id === 'eurusd' ? eurusdOk({ decimals: 3, maxWeekdaysAfterObservation: 1, unit: 'bogus' }) : record
        );
        const { client } = clientReturning(jsonResponse(payload));
        const results = byId(await client.fetchIndicators(INDICATORS, { now: WEDNESDAY }));

        expect(results.eurusd.meta).toMatchObject({ decimals: 3, unit: 'fx-rate', maxWeekdaysAfterObservation: 1 });
        // 4 Dec to 9 Dec is three weekdays, beyond the API's one-weekday rule.
        expect(results.eurusd.status).toBe('stale');
        expect(results.eurusd).toMatchObject({ change: 0.0022, changePercent: 0.20334597 });
    });

    it('drops change fields when the comparison date is not before the observation date', async () => {
        const payload = productionPayload();
        replaceRecord(payload, us10yOk({ previousAsOf: '2026-12-03' }));
        const { client } = clientReturning(jsonResponse(payload));
        const results = byId(await client.fetchIndicators(INDICATORS, { now: MONDAY }));

        expect(results.us10y).toMatchObject({ change: null, changeBasisPoints: null, previousAsOf: null });
    });

    it('ignores a retrieval timestamp that is not a full timestamp', async () => {
        const payload = productionPayload();
        replaceRecord(payload, us10yOk({ fetchedAt: '2026-12-06' }));
        const { client } = clientReturning(jsonResponse(payload));
        const results = byId(await client.fetchIndicators(INDICATORS, { now: MONDAY }));

        expect(results.us10y.fetchedAt).toBeNull();
    });
});
