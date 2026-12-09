import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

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

export function productionPayload() {
    return {
        indicators: [us10yOk(), notIntegrated('eurusd'), notIntegrated('dxy'), notIntegrated('gold'), notIntegrated('sp500')]
    };
}

export function jsonResponse(body, status = 200) {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json; charset=utf-8' }
    });
}
