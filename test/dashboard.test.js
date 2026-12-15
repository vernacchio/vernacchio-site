import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadMarketData, parseRoute, resolveEndpoint, startDashboard } from '../markets/js/dashboard.js';
import { MarketDataClient } from '../markets/js/data/marketDataClient.js';
import { ASSET_CLASSES } from '../markets/js/indicators.js';
import {
    ENDPOINT,
    MONDAY,
    WEDNESDAY,
    jsonResponse,
    productionPayload,
    readProjectFile,
    replaceRecord
} from './fixtures.js';

// Rendering tests run against the real markets page markup, so the HTML and the
// scripts cannot drift apart unnoticed.
const PAGE = readProjectFile('markets/index.html');

function loadPage() {
    const parsed = new DOMParser().parseFromString(PAGE, 'text/html');
    document.head.innerHTML = parsed.head.innerHTML;
    document.body.innerHTML = parsed.body.innerHTML;
}

const SERIES = {
    from: '2025-12-07',
    to: '2026-12-07',
    observations: [['2025-12-05', 4.1], ['2026-06-05', 4.6], ['2026-11-06', 4.9], ['2026-12-03', 5.08]]
};

// Routes API requests: market-data returns `payload`, series returns `SERIES`.
function apiFetch(payload = productionPayload()) {
    return vi.fn(async (url) => {
        const parsed = new URL(url);
        if (parsed.pathname.endsWith('/series')) {
            return jsonResponse({ id: parsed.searchParams.get('id'), source: 'FRED: TEST', ...SERIES });
        }
        return jsonResponse(payload);
    });
}

const productionPage = (hash = '') => ({
    hostname: 'vernacchio.live',
    href: 'https://vernacchio.live/markets/' + hash,
    hash: hash
});

const quote = (id) => document.querySelector(`.quote[data-indicator="${id}"]`);
const row = (id) => document.querySelector(`.detail-row[data-indicator="${id}"]`);
const tab = (id) => document.querySelector(`[role="tab"][data-tab="${id}"]`);
const panel = (id) => document.querySelector(`[data-panel="${id}"]`);
const text = (element) => (element ? element.textContent.replace(/\s+/g, ' ').trim() : null);
const feedStatus = () => document.querySelector('[data-feed-status]');
const seriesCalls = (fetchImpl) => fetchImpl.mock.calls
    .map(([url]) => new URL(url))
    .filter((url) => url.pathname.endsWith('/series'));

beforeEach(() => {
    loadPage();
    vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('markets page markup', () => {
    it('has an asset-class tab for the overview and every class, each controlling a panel', () => {
        const tabs = Array.from(document.querySelectorAll('[role="tablist"] [role="tab"]'));
        expect(tabs.map((element) => element.dataset.tab)).toEqual(['overview', ...ASSET_CLASSES.map((assetClass) => assetClass.id)]);
        tabs.forEach((element) => {
            expect(element.getAttribute('aria-controls')).toBe('panel-' + element.dataset.tab);
        });
        expect(document.querySelector('[data-overview]')).not.toBeNull();
        expect(document.querySelector('[data-panels]')).not.toBeNull();
    });

    it('never describes the data as real-time or labels the dollar index as DXY', () => {
        expect(document.body.textContent).toMatch(/not real-time/i);
        expect(document.body.textContent).not.toMatch(/\bDXY\b/);
    });
});

describe('overview', () => {
    it('shows a loading state while the request is in flight', async () => {
        let resolve;
        const pending = new Promise((done) => { resolve = done; });
        const run = startDashboard(document, productionPage(), { fetchImpl: () => pending, now: () => MONDAY });

        expect(feedStatus().dataset.state).toBe('loading');
        expect(text(quote('us10y').querySelector('[data-quote-change]'))).toBe('Loading…');

        resolve(jsonResponse(productionPayload()));
        await run;
        expect(feedStatus().dataset.state).toBe('ok');
    });

    it('groups headline quotes by asset class', async () => {
        await startDashboard(document, productionPage(), { fetchImpl: apiFetch(), now: () => MONDAY });
        ASSET_CLASSES.forEach((assetClass) => {
            const ids = Array.from(document.querySelectorAll(`.snapshot[data-asset-class="${assetClass.id}"] .quote`))
                .map((element) => element.dataset.indicator);
            expect(ids).toEqual(assetClass.snapshot);
        });
    });

    it('shows each value with its signed, directional change since the previous observation', async () => {
        await startDashboard(document, productionPage(), { fetchImpl: apiFetch(), now: () => MONDAY });

        const us10y = quote('us10y');
        expect(us10y.dataset.status).toBe('success');
        expect(text(us10y.querySelector('[data-quote-value]'))).toBe('5.08%');
        const change = us10y.querySelector('[data-quote-change]');
        expect(change.dataset.direction).toBe('up');
        expect(text(change)).toBe('▲+1 bp');
        expect(us10y.getAttribute('aria-label')).toBe(
            'US 10-year Treasury yield 5.08% · up 1 basis point since 2 Dec 2026 · observed 3 Dec 2026.'
        );

        expect(quote('us2s10s').querySelector('[data-quote-change]').dataset.direction).toBe('down');
        expect(text(quote('us2s10s').querySelector('[data-quote-change]'))).toBe('▼−3 bp');
        expect(text(quote('eurusd').querySelector('[data-quote-value]'))).toBe('1.0841');
        expect(text(quote('eurusd').querySelector('[data-quote-change]'))).toBe('▲+0.0022 (+0.20%)');
    });

    it('links each quote to its asset class, and to its chart when the series is connected', async () => {
        await startDashboard(document, productionPage(), { fetchImpl: apiFetch(), now: () => MONDAY });
        expect(quote('us10y').getAttribute('href')).toBe('#rates/us10y');
        expect(quote('gold').getAttribute('href')).toBe('#commodities');
    });

    it('labels indicators without a free data source as not connected, with no value', async () => {
        await startDashboard(document, productionPage(), { fetchImpl: apiFetch(), now: () => MONDAY });
        const gold = quote('gold');
        expect(gold.dataset.status).toBe('missing');
        expect(text(gold.querySelector('[data-quote-value]'))).toBe('—');
        expect(text(gold.querySelector('[data-quote-change]'))).toBe('Not connected');
    });

    it('states the observation dates of each group', async () => {
        await startDashboard(document, productionPage(), { fetchImpl: apiFetch(), now: () => MONDAY });
        const fx = document.querySelector('.snapshot[data-asset-class="fx"] [data-snapshot-asof]');
        expect(text(fx)).toBe('Observed 3 Dec 2026 – 4 Dec 2026');
    });

    it('counts only connected series in the feed status', async () => {
        await startDashboard(document, productionPage(), { fetchImpl: apiFetch(), now: () => MONDAY });
        expect(feedStatus().dataset.state).toBe('ok');
        expect(text(feedStatus())).toBe('Data feed connected · 14 of 14 series');
    });

    it('labels a stale observation and keeps its value visible', async () => {
        await startDashboard(document, productionPage(), { fetchImpl: apiFetch(), now: () => WEDNESDAY });
        const us10y = quote('us10y');
        expect(us10y.dataset.status).toBe('stale');
        expect(text(us10y.querySelector('[data-quote-value]'))).toBe('5.08%');
        expect(us10y.getAttribute('title')).toMatch(/stale/);
        expect(feedStatus().dataset.state).toBe('degraded');
    });

    it('keeps successful indicators visible when another indicator fails', async () => {
        const payload = replaceRecord(productionPayload(), {
            id: 'us10y', status: 'error', value: null, source: 'FRED: DGS10', asOf: null, error: 'The data provider returned an error.'
        });
        await startDashboard(document, productionPage(), { fetchImpl: apiFetch(payload), now: () => MONDAY });

        expect(quote('us10y').dataset.status).toBe('error');
        expect(text(quote('us10y').querySelector('[data-quote-change]'))).toBe('Unavailable');
        expect(quote('eurusd').dataset.status).toBe('success');
        expect(text(feedStatus())).toBe('Data feed connected · 13 of 14 series · 1 unavailable');
    });

    it('reports an unavailable feed when the whole request fails, and recovers on a later load', async () => {
        const offline = new MarketDataClient({ endpoint: ENDPOINT, fetchImpl: vi.fn().mockRejectedValue(new TypeError('Failed to fetch')) });
        await loadMarketData({ client: offline, now: () => MONDAY });
        expect(feedStatus().dataset.state).toBe('error');
        expect(text(document.querySelector('[data-overview-notice]'))).toMatch(/could not be loaded/);

        const online = new MarketDataClient({ endpoint: ENDPOINT, fetchImpl: apiFetch() });
        await loadMarketData({ client: online, now: () => MONDAY });
        expect(text(document.querySelector('[data-overview-notice]'))).toMatch(/not real-time/);
    });
});

describe('asset-class tabs and detail panels', () => {
    it('starts on the overview with every detail panel hidden and no history requested', async () => {
        const fetchImpl = apiFetch();
        await startDashboard(document, productionPage(), { fetchImpl, now: () => MONDAY });

        expect(tab('overview').getAttribute('aria-selected')).toBe('true');
        expect(panel('overview').hidden).toBe(false);
        ASSET_CLASSES.forEach((assetClass) => expect(panel(assetClass.id).hidden).toBe(true));
        expect(seriesCalls(fetchImpl)).toHaveLength(0);
    });

    it('opens a class on click, loading its default chart and the yield curve', async () => {
        const fetchImpl = apiFetch();
        await startDashboard(document, productionPage(), { fetchImpl, now: () => MONDAY });
        tab('rates').click();
        await vi.waitFor(() => expect(panel('rates').querySelector('.detail-chart svg')).not.toBeNull());

        expect(tab('rates').getAttribute('aria-selected')).toBe('true');
        expect(tab('overview').getAttribute('tabindex')).toBe('-1');
        expect(panel('overview').hidden).toBe(true);
        expect(panel('rates').hidden).toBe(false);
        const requested = seriesCalls(fetchImpl).map((url) => url.searchParams.get('id'));
        expect(requested).toEqual(expect.arrayContaining(['us10y', 'us2y', 'us5y', 'us30y']));
        await vi.waitFor(() => expect(panel('rates').querySelector('[data-curve-chart] svg')).not.toBeNull());
    });

    it('shows the latest value and change for every series in the class table', async () => {
        await startDashboard(document, productionPage('#rates'), { fetchImpl: apiFetch(), now: () => MONDAY });
        const ids = Array.from(panel('rates').querySelectorAll('.detail-row')).map((element) => element.dataset.indicator);
        expect(ids).toEqual(ASSET_CLASSES.find((assetClass) => assetClass.id === 'rates').indicators);
        expect(text(row('us2s10s').querySelector('[data-quote-value]'))).toBe('22 bp');
        expect(text(row('us2s10s').querySelector('[data-quote-change]'))).toBe('▼−3 bp');
    });

    it('opens the class and chart named in the URL hash', async () => {
        const fetchImpl = apiFetch();
        await startDashboard(document, productionPage('#fx/eurusd'), { fetchImpl, now: () => MONDAY });
        await vi.waitFor(() => expect(seriesCalls(fetchImpl).length).toBeGreaterThan(0));

        expect(panel('fx').hidden).toBe(false);
        expect(row('eurusd').dataset.selected).toBe('true');
        expect(seriesCalls(fetchImpl).map((url) => url.searchParams.get('id'))).toContain('eurusd');
    });

    it('requests a different range when a range button is pressed, and caches each range', async () => {
        const fetchImpl = apiFetch();
        await startDashboard(document, productionPage('#rates'), { fetchImpl, now: () => MONDAY });
        await vi.waitFor(() => expect(panel('rates').querySelector('.detail-chart svg')).not.toBeNull());
        const before = seriesCalls(fetchImpl).length;

        panel('rates').querySelector('[data-range="5y"]').click();
        await vi.waitFor(() => expect(seriesCalls(fetchImpl).length).toBe(before + 1));
        expect(seriesCalls(fetchImpl).at(-1).searchParams.get('from')).toBe('2021-12-06');

        panel('rates').querySelector('[data-range="1y"]').click();
        panel('rates').querySelector('[data-range="5y"]').click();
        await vi.waitFor(() => expect(panel('rates').querySelector('[data-range="5y"]').getAttribute('aria-pressed')).toBe('true'));
        expect(seriesCalls(fetchImpl).length).toBe(before + 1);
    });

    it('moves between tabs with the arrow keys', async () => {
        await startDashboard(document, productionPage(), { fetchImpl: apiFetch(), now: () => MONDAY });
        tab('overview').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
        expect(tab('rates').getAttribute('aria-selected')).toBe('true');
        tab('rates').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
        expect(tab('overview').getAttribute('aria-selected')).toBe('true');
    });

    it('labels third-party widgets as indicative display data', async () => {
        await startDashboard(document, productionPage('#equities'), { fetchImpl: apiFetch(), now: () => MONDAY });
        const widgets = panel('equities').querySelector('.detail-widgets');
        expect(text(widgets)).toMatch(/TradingView/);
        expect(text(widgets)).toMatch(/never read, stored or used in any figure or calculation/);
        expect(text(widgets)).toMatch(/not this site’s verified observations/);
    });

    // The four benchmarks are followed through ETFs (D-031): TradingView cannot show the index
    // levels in widgets, and an ETF's share price must never be presented as one.
    const widgetConfig = (slot, kind) => JSON.parse([...slot.querySelectorAll('script')]
        .find((script) => script.src.includes(kind)).textContent);

    it('quotes the S&P 500, Nasdaq-100, Dow and Russell 2000 through their ETFs, labelled as fund prices (W-01 to W-04)', async () => {
        await startDashboard(document, productionPage('#equities'), { fetchImpl: apiFetch(), now: () => MONDAY });
        const cards = [...panel('equities').querySelectorAll('.detail-widget')];
        expect(cards.map((card) => text(card.querySelector('.detail-widget__benchmark'))))
            .toEqual(['S&P 500', 'Nasdaq-100', 'Dow Jones Industrial Average', 'Russell 2000']);
        expect(cards.map((card) => card.dataset.symbol)).toEqual(['AMEX:SPY', 'NASDAQ:QQQ', 'AMEX:DIA', 'AMEX:IWM']);
        expect(cards.map((card) => text(card.querySelector('.detail-widget__instrument')))).toEqual([
            'Quoted: SPDR S&P 500 ETF Trust (SPY)',
            'Quoted: Invesco QQQ Trust (QQQ)',
            'Quoted: SPDR Dow Jones Industrial Average ETF Trust (DIA)',
            'Quoted: iShares Russell 2000 ETF (IWM)'
        ]);
        cards.forEach((card) => {
            expect(text(card.querySelector('.detail-widget__note'))).toMatch(/not the index level/);
            expect(text(card.querySelector('.detail-widget__note'))).toMatch(/Delayed/);
            // One quote (price, change, market status, time) and one chart, both of the same instrument.
            expect(widgetConfig(card, 'symbol-info').symbol).toBe(card.dataset.symbol);
            expect(widgetConfig(card, 'mini-symbol-overview')).toMatchObject({ symbol: card.dataset.symbol, chartOnly: true });
        });
        expect(text(panel('equities').querySelector('.detail__intro'))).toMatch(/not its index level/);
    });

    it('shows no table of its own for equities, only the statement that none is connected', async () => {
        await startDashboard(document, productionPage('#equities'), { fetchImpl: apiFetch(), now: () => MONDAY });
        expect(panel('equities').querySelector('.detail-table')).toBeNull();
        expect(text(panel('equities').querySelector('.detail__source'))).toMatch(/No equity data source of this site’s own is connected/);
    });

    it('quotes gold as OANDA spot XAU/USD per troy ounce, never as a benchmark, future or ETF (W-05)', async () => {
        await startDashboard(document, productionPage('#commodities'), { fetchImpl: apiFetch(), now: () => MONDAY });
        const card = panel('commodities').querySelector('.detail-widget');
        expect(card.dataset.symbol).toBe('OANDA:XAUUSD');
        expect(text(card.querySelector('.detail-widget__instrument'))).toBe('Quoted: Spot gold against the US dollar (XAU/USD) · OANDA');
        expect(text(card.querySelector('.detail-widget__note'))).toMatch(/per troy ounce.*not the LBMA benchmark price, a futures contract or a gold ETF/);
        // Gold has no data of our own: no table row pretends otherwise, and the overview still says so.
        expect(panel('commodities').querySelector('.detail-row[data-indicator="gold"]')).toBeNull();
        expect(text(quote('gold').querySelector('[data-quote-change]'))).toBe('Not connected');
    });

    it('keeps TradingView frames light whatever the visitor’s colour scheme, and uncut on phones', () => {
        const css = readProjectFile('markets/markets.css');
        expect(css).toMatch(/\.detail-widget\s*\{[^}]*color-scheme: light;/);
        expect(css).toMatch(/@media \(max-width: 520px\)\s*\{\s*\.detail-widget\s*\{\s*margin: 0 -16px;/);
    });

    it('never embeds an index level, futures or CFD symbol, and never reads a widget', async () => {
        const symbols = ASSET_CLASSES.flatMap((assetClass) => assetClass.widgets.map((widget) => widget.symbol));
        expect(symbols).toEqual(['OANDA:XAUUSD', 'AMEX:SPY', 'NASDAQ:QQQ', 'AMEX:DIA', 'AMEX:IWM']);
        const embed = readProjectFile('markets/js/ui/tradingview.js');
        expect(embed).not.toMatch(/contentWindow|contentDocument|postMessage|addEventListener\('message'/);
    });

    it('reports history that cannot be loaded without breaking the panel', async () => {
        const fetchImpl = vi.fn(async (url) => (new URL(url).pathname.endsWith('/series')
            ? jsonResponse({ error: 'The data provider returned an error.' }, 502)
            : jsonResponse(productionPayload())));
        await startDashboard(document, productionPage('#rates'), { fetchImpl, now: () => MONDAY });
        await vi.waitFor(() => expect(text(panel('rates').querySelector('[data-chart]'))).toBe('History is temporarily unavailable.'));
        expect(text(row('us10y').querySelector('[data-quote-value]'))).toBe('5.08%');
    });
});

describe('parseRoute', () => {
    it('reads the class and optional indicator from the hash', () => {
        expect(parseRoute('#rates')).toEqual({ tab: 'rates', indicator: null });
        expect(parseRoute('#fx/eurusd')).toEqual({ tab: 'fx', indicator: 'eurusd' });
        expect(parseRoute('#overview')).toEqual({ tab: 'overview', indicator: null });
        expect(parseRoute('#stock-pick-title')).toBeNull();
        expect(parseRoute('')).toBeNull();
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

// ROADMAP.md Part B, W-06: commodity observation dates, publication delay and
// retrieval time are shown separately, with one consistent stale label.
describe('commodity freshness', () => {
    const wti = (asOf) => ({
        id: 'wti', status: 'ok', value: 86.72, source: 'FRED: DCOILWTICO', asOf,
        fetchedAt: '2026-12-09T09:30:00.000Z', previousValue: 82.77, previousAsOf: '2026-11-20',
        change: 3.95, changePercent: 4.77, unit: 'usd-per-barrel', decimals: 2, maxWeekdaysAfterObservation: 9
    });
    const start = (record, hash = '') => startDashboard(document, productionPage(hash), {
        fetchImpl: apiFetch(replaceRecord(productionPayload(), record)),
        now: () => WEDNESDAY
    });

    it('shows each commodity its own observation date in the overview', async () => {
        await start(wti('2026-11-26'));
        expect(text(quote('wti').querySelector('[data-quote-date]'))).toBe('26 Nov 2026');
        const group = document.querySelector('.snapshot[data-asset-class="commodities"]');
        expect(text(group.querySelector('.snapshot__publication'))).toBe('EIA spot prices, published weekly');
        // Rates keep their shared "Observed …" line and no per-quote date.
        expect(document.querySelector('.quote[data-indicator="us10y"] [data-quote-date]')).toBeNull();
    });

    it('is fresh after 9 weekdays and stale after 10, with the age in words', async () => {
        await start(wti('2026-11-26'));
        expect(quote('wti').dataset.status).toBe('success');
        await start(wti('2026-11-25'));
        expect(quote('wti').dataset.status).toBe('stale');
        expect(text(quote('wti').querySelector('[data-quote-date]')))
            .toBe('25 Nov 2026 · stale: no newer observation for 10 weekdays');
    });

    it('keeps the retrieval time apart from the observation date and states the publication cadence', async () => {
        await start(wti('2026-11-26'), '#commodities');
        const detail = panel('commodities');
        expect(text(row('wti').querySelector('[data-quote-date]'))).toBe('26 Nov 2026');
        expect(text(detail.querySelector('[data-retrieved]')))
            .toMatch(/^Retrieved by this site 9 Dec 2026, \d\d:\d\d UTC\. This is when the published data was fetched, not when prices were observed\.$/);
        expect(text(detail)).toMatch(/publishes these daily spot prices once a week, normally on Wednesdays/);
        expect(text(detail)).toMatch(/stale after 9 weekdays/);
    });
});

describe('routes from the dashboard to Analysis and Econometrics', () => {
    const html = readProjectFile('markets/index.html');
    const css = readProjectFile('markets/markets.css');

    it('offers two named buttons: Analysis (primary, across to its page) and Econometrics (secondary, down this page)', () => {
        const doc = new DOMParser().parseFromString(html, 'text/html');
        const nav = doc.querySelector('nav.markets__routes');
        expect(nav.getAttribute('aria-label')).toBe('Analysis and learning');
        const [analysis, learn] = nav.querySelectorAll('a.markets-route');
        expect(analysis.getAttribute('href')).toBe('/markets/analysis/');
        expect(analysis.classList.contains('markets-route--primary')).toBe(true);
        expect(analysis.textContent.trim()).toMatch(/^Compare series on the Analysis page/);
        expect(learn.getAttribute('href')).toBe('#econometrics');
        expect(learn.classList.contains('markets-route--secondary')).toBe(true);
        expect(learn.textContent.trim()).toMatch(/^Learn the methods: Econometrics on the Trading Floor/);
        // The arrows are decoration: across for another page, down for this one.
        expect(analysis.querySelector('svg.markets-route__arrow--across').getAttribute('aria-hidden')).toBe('true');
        expect(learn.querySelector('svg.markets-route__arrow--down').getAttribute('aria-hidden')).toBe('true');
        expect(doc.querySelector('#econometrics')).not.toBeNull();
    });

    it('styles them in the site palette with visible focus, and no blue link colour left', () => {
        expect(css).toMatch(/\.markets-route:focus-visible\s*\{\s*outline: 2px solid #2f2d2d;/);
        expect(css).toMatch(/\.markets-route\s*\{[^}]*min-height: 2\.75rem;/);
        expect(css).not.toMatch(/\.markets__analysis-link/);
        expect(css).not.toMatch(/\.detail-chart__analyse[^{]*\{[^}]*#1f5f9e/);
    });
});
