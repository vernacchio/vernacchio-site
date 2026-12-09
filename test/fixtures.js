import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { INDICATORS } from '../markets/js/indicators.js';

// Reads a file relative to the Website repository root. Uses plain paths because
// the jsdom environment replaces the global URL class, which node:fs rejects.
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export function readProjectFile(relativePath) {
    return readFileSync(join(ROOT, relativePath), 'utf8');
}

// Shared fixtures modelled on real /api/market-data responses (DECISIONS.md D-008).

export const ENDPOINT = 'https://vernacchio-markets-api.theo-vernacchio.workers.dev/api/market-data';

// 2026-12-07 is a Monday: an observation dated Thursday 2026-12-03 is fresh.
export const MONDAY = Date.parse('2026-12-07T10:00:00Z');
// 2026-12-09 is a Wednesday: the same observation is stale (more than 3 weekdays later).
export const WEDNESDAY = Date.parse('2026-12-09T10:00:00Z');

export function us10yOk(overrides = {}) {
    return {
        id: 'us10y',
        status: 'ok',
        value: 5.08,
        source: 'FRED: DGS10',
        asOf: '2026-12-03',
        fetchedAt: '2026-12-06T17:11:30.614Z',
        previousValue: 5.07,
        previousAsOf: '2026-12-02',
        change: 0.01,
        changeUnit: 'percentage-points',
        changeBasisPoints: 1,
        ...overrides
    };
}

export function notIntegrated(id) {
    return {
        id,
        status: 'missing',
        value: null,
        source: null,
        asOf: null,
        message: 'The data provider for "' + id + '" has not yet been integrated.'
    };
}

export function eurusdOk(overrides = {}) {
    return {
        id: 'eurusd',
        status: 'ok',
        value: 1.0841,
        source: 'FRED: DEXUSEU',
        asOf: '2026-12-04',
        fetchedAt: '2026-12-06T17:11:30.614Z',
        previousValue: 1.0819,
        previousAsOf: '2026-12-03',
        change: 0.0022,
        changeUnit: 'fx-rate',
        changePercent: 0.20334597,
        name: 'Euro / US dollar',
        unit: 'fx-rate',
        decimals: 4,
        frequency: 'daily',
        maxWeekdaysAfterObservation: 7,
        ...overrides
    };
}

export function spreadOk(overrides = {}) {
    return {
        id: 'us2s10s',
        status: 'ok',
        value: 22,
        source: 'FRED: DGS10 − DGS2',
        asOf: '2026-12-03',
        fetchedAt: '2026-12-06T17:11:30.614Z',
        previousValue: 25,
        previousAsOf: '2026-12-02',
        change: -3,
        changeUnit: 'basis-points',
        changeBasisPoints: -3,
        unit: 'basis-points',
        decimals: 0,
        maxWeekdaysAfterObservation: 3,
        ...overrides
    };
}

// A plausible fresh record for any other connected indicator (values are test data only).
export function genericOk(id) {
    return {
        id,
        status: 'ok',
        value: 10,
        source: 'FRED: TEST',
        asOf: '2026-12-03',
        fetchedAt: '2026-12-06T17:11:30.614Z',
        previousValue: 10,
        previousAsOf: '2026-12-02',
        change: 0,
        changeBasisPoints: 0,
        changePercent: 0
    };
}

// Mirrors production: every FRED-backed indicator returns data; gold and the S&P 500
// (and the deprecated dxy) have no connected provider.
export function productionPayload() {
    const special = { us10y: us10yOk(), eurusd: eurusdOk(), us2s10s: spreadOk() };
    return {
        indicators: INDICATORS.map((indicator) => {
            if (!indicator.connected) return notIntegrated(indicator.id);
            return special[indicator.id] || genericOk(indicator.id);
        })
    };
}

export function jsonResponse(body, status = 200) {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json; charset=utf-8' }
    });
}

// Replaces the record with the same id in a payload.
export function replaceRecord(payload, record) {
    payload.indicators = payload.indicators.map((existing) => (existing.id === record.id ? record : existing));
    return payload;
}
