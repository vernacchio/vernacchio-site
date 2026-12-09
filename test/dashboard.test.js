import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadOverview, resolveEndpoint } from '../markets/js/dashboard.js';
import { MarketDataClient } from '../markets/js/data/marketDataClient.js';
import { INDICATORS } from '../markets/js/indicators.js';
import {
    ENDPOINT,
    MONDAY,
    WEDNESDAY,
    jsonResponse,
    notIntegrated,
    productionPayload,
    readProjectFile
} from './fixtures.js';

// Rendering tests run against the real markets page markup, so the HTML and the
// scripts cannot drift apart unnoticed.
const PAGE = readProjectFile('markets/index.html');

function loadPage() {
    const parsed = new DOMParser().parseFromString(PAGE, 'text/html');
    document.head.innerHTML = parsed.head.innerHTML;
    document.body.innerHTML = parsed.body.innerHTML;
}

function clientFor(fetchImpl) {
    return new MarketDataClient({ endpoint: ENDPOINT, fetchImpl });
}

const card = (id) => document.querySelector(`.market-card[data-indicator="${id}"]`);
const text = (element) => (element ? element.textContent.replace(/\s+/g, ' ').trim() : null);
const isShown = (element) => Boolean(element) && !element.hidden;
const feedStatus = () => document.querySelector('[data-feed-status]');

beforeEach(() => {
    loadPage();
    vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('markets page markup', () => {
    it('has one card with value, change, note and meta elements for every indicator', () => {
        for (const indicator of INDICATORS) {
            const element = card(indicator.id);
            expect(element, indicator.id).not.toBeNull();
            expect(element.querySelector('.market-card__symbol').textContent.trim()).toBe(indicator.symbol);
            expect(element.querySelector('.market-card__value')).not.toBeNull();
            expect(element.querySelector('[data-card-change]')).not.toBeNull();
            expect(element.querySelector('.market-card__note')).not.toBeNull();
            expect(element.querySelector('[data-card-observed]')).not.toBeNull();
            expect(element.querySelector('[data-card-retrieved]')).not.toBeNull();
        }
    });

    it('no longer claims the data feed is not connected', () => {
        expect(document.body.textContent).not.toMatch(/not connected|will appear when a data source is connected/i);
    });
});

describe('loadOverview', () => {
    it('shows a loading state while the request is in flight', async () => {
        let resolve;
        const pending = new Promise((done) => { resolve = done; });
        const run = loadOverview({ client: clientFor(() => pending), now: () => MONDAY });

        expect(feedStatus().dataset.state).toBe('loading');
        expect(text(feedStatus())).toBe('Connecting to data feed…');
        expect(text(card('us10y').querySelector('.market-card__note'))).toBe('Loading market data…');

        resolve(jsonResponse(productionPayload()));
        await run;
        expect(feedStatus().dataset.state).toBe('ok');
    });

    it('renders a live daily observation honestly', async () => {
        await loadOverview({ client: clientFor(async () => jsonResponse(productionPayload())), now: () => MONDAY });
        const us10y = card('us10y');

        expect(us10y.dataset.status).toBe('success');
        expect(text(us10y.querySelector('.market-card__value'))).toBe('5.08%');
        expect(us10y.querySelector('.market-card__value span').hidden).toBe(false);
        expect(us10y.querySelector('.market-card__value').getAttribute('aria-label')).toBe('US Treasury yield: 5.08%');
        expect(text(us10y.querySelector('[data-card-change]'))).toBe('+1 bp vs 2 Dec 2026');
        expect(isShown(us10y.querySelector('[data-card-change]'))).toBe(true);
        expect(text(us10y.querySelector('.market-card__note'))).toBe('FRED: DGS10 · Daily data');

        // Observation date and retrieval time are shown separately; no time is invented for the daily date.
        expect(isShown(us10y.querySelector('[data-card-meta]'))).toBe(true);
        expect(text(us10y.querySelector('[data-card-observed]'))).toBe('3 Dec 2026');
        expect(text(us10y.querySelector('[data-card-retrieved]'))).toBe('6 Dec 2026, 17:11 UTC');
        expect(document.body.textContent).not.toContain('00:00');

        expect(text(feedStatus())).toBe('Data feed connected · 1 of 5 indicators');
        expect(feedStatus().dataset.state).toBe('ok');
    });

    it('labels indicators without a provider as not yet connected, with no value or dates', async () => {
        await loadOverview({ client: clientFor(async () => jsonResponse(productionPayload())), now: () => MONDAY });
        const eurusd = card('eurusd');

        expect(eurusd.dataset.status).toBe('missing');
        expect(text(eurusd.querySelector('.market-card__value'))).toBe('—');
        expect(text(eurusd.querySelector('.market-card__note'))).toBe('Data source not yet connected');
        expect(isShown(eurusd.querySelector('[data-card-change]'))).toBe(false);
        expect(isShown(eurusd.querySelector('[data-card-meta]'))).toBe(false);
    });

    it('labels a stale observation and keeps its value and dates visible', async () => {
        await loadOverview({ client: clientFor(async () => jsonResponse(productionPayload())), now: () => WEDNESDAY });
        const us10y = card('us10y');

        expect(us10y.dataset.status).toBe('stale');
        expect(text(us10y.querySelector('.market-card__value'))).toBe('5.08%');
        expect(text(us10y.querySelector('.market-card__note'))).toBe('Stale · FRED: DGS10 · no newer observation available');
        expect(us10y.querySelector('.market-card__value').getAttribute('aria-label')).toContain('(stale)');
        expect(text(us10y.querySelector('[data-card-observed]'))).toBe('3 Dec 2026');
        expect(text(feedStatus())).toBe('Data feed connected · 1 of 5 indicators · 1 stale');
        expect(feedStatus().dataset.state).toBe('degraded');
    });

    it('keeps successful indicators visible when another indicator fails', async () => {
        const body = {
            indicators: [
                { id: 'us10y', status: 'error', value: null, source: 'FRED: DGS10', asOf: null, error: 'The FRED API returned HTTP 500.' },
                { id: 'eurusd', status: 'ok', value: 1.0523, source: 'FRED: DEXUSEU', asOf: '2026-12-04', fetchedAt: '2026-12-06T17:11:30.614Z' },
                notIntegrated('dxy'),
                notIntegrated('gold'),
                notIntegrated('sp500')
            ]
        };
        await loadOverview({ client: clientFor(async () => jsonResponse(body, 502)), now: () => MONDAY });

        expect(card('us10y').dataset.status).toBe('error');
        expect(text(card('us10y').querySelector('.market-card__value'))).toBe('—%');
        expect(card('us10y').querySelector('.market-card__value span').hidden).toBe(true);
        expect(text(card('us10y').querySelector('.market-card__note'))).toBe('Data temporarily unavailable');
        expect(card('eurusd').dataset.status).toBe('success');
        expect(text(card('eurusd').querySelector('.market-card__value'))).toBe('1.0523');
        expect(text(feedStatus())).toBe('Data feed connected · 1 of 5 indicators · 1 unavailable');
        expect(feedStatus().dataset.state).toBe('degraded');
    });

    it('reports an unavailable feed when the whole request fails', async () => {
        await loadOverview({ client: clientFor(async () => { throw new TypeError('Failed to fetch'); }), now: () => MONDAY });

        for (const indicator of INDICATORS) {
            expect(card(indicator.id).dataset.status).toBe('error');
        }
        expect(text(feedStatus())).toBe('Data feed unavailable');
        expect(feedStatus().dataset.state).toBe('error');
        expect(text(document.querySelector('[data-overview-notice]'))).toBe('Market data could not be loaded. Please try again later.');
    });

    it('restores the default notice after a later successful load', async () => {
        await loadOverview({ client: clientFor(async () => { throw new TypeError('Failed to fetch'); }), now: () => MONDAY });
        await loadOverview({ client: clientFor(async () => jsonResponse(productionPayload())), now: () => MONDAY });

        expect(text(document.querySelector('[data-overview-notice]'))).toBe('Not real-time. Each value shows its observation date and when it was retrieved.');
    });
});

describe('resolveEndpoint', () => {
    const page = (url) => new URL(url);

    it('uses the configured production endpoint', () => {
        expect(resolveEndpoint(document, page('https://vernacchio.live/markets/'))).toBe(ENDPOINT);
    });

    it('ignores the ?api override outside local development', () => {
        expect(resolveEndpoint(document, page('https://vernacchio.live/markets/?api=https://evil.example/api'))).toBe(ENDPOINT);
    });

    it('allows the ?api override on localhost for the local Worker', () => {
        const local = 'http://localhost:8787/api/market-data';
        expect(resolveEndpoint(document, page('http://localhost:5500/markets/?api=' + encodeURIComponent(local)))).toBe(local);
        expect(resolveEndpoint(document, page('http://127.0.0.1:5500/markets/?api=' + encodeURIComponent(local)))).toBe(local);
    });

    it('rejects non-http override values', () => {
        expect(resolveEndpoint(document, page('http://localhost:5500/markets/?api=javascript:alert(1)'))).toBe(ENDPOINT);
    });
});
