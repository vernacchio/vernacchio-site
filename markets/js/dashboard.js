import { ASSET_CLASSES, INDICATORS } from './indicators.js';
import {
    createFailedResults,
    createLoadingResults,
    MarketDataClient
} from './data/marketDataClient.js';
import { SeriesClient, seriesEndpointFor } from './data/seriesClient.js';
import { createDetailPanel } from './ui/detailPanel.js';
import { buildOverview, renderFeedStatus, renderOverview, summarizeFeed } from './ui/renderOverview.js';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);
const OVERVIEW = 'overview';

// The production endpoint comes from <meta name="market-data-endpoint">.
// For local development only (page served from localhost), ?api=<url> overrides it,
// e.g. /markets/?api=http://localhost:8787/api/market-data to use `npm run dev` in
// the API repository. The override is ignored on any other host.
export function resolveEndpoint(root, location) {
    const meta = root.querySelector('meta[name="market-data-endpoint"]');
    const configured = meta ? meta.content.trim() : '';

    if (location && LOCAL_HOSTS.has(location.hostname)) {
        const override = new URL(location.href).searchParams.get('api');
        if (override && /^https?:\/\//.test(override)) return override;
    }
    return configured;
}

// "#rates/us10y" → { tab: 'rates', indicator: 'us10y' }. Unknown hashes → null.
export function parseRoute(hash) {
    const [tab, indicator] = String(hash || '').replace(/^#/, '').split('/');
    if (tab === OVERVIEW) return { tab: OVERVIEW, indicator: null };
    if (!ASSET_CLASSES.some(function (assetClass) { return assetClass.id === tab; })) return null;
    return { tab: tab, indicator: indicator || null };
}

function toMap(results) {
    return new Map(results.map(function (result) { return [result.id, result]; }));
}

export function render(results, panels, root, options) {
    const byId = toMap(results);
    renderOverview(byId, root);
    panels.forEach(function (panel) { panel.update(byId); });
    renderFeedStatus(summarizeFeed(results, options), root);
}

export async function loadMarketData({ client, panels = [], root = document, now = Date.now, signal } = {}) {
    render(createLoadingResults(INDICATORS), panels, root);
    try {
        const results = await client.fetchIndicators(INDICATORS, { signal: signal, now: now() });
        results.forEach(function (result) {
            if (result.status === 'error') {
                console.error('Market data unavailable for "' + result.id + '".', result.error);
            }
        });
        render(results, panels, root);
        return results;
    } catch (error) {
        if (error && error.name === 'AbortError') throw error;
        console.error('Unable to load market data.', error);
        const failed = createFailedResults(
            INDICATORS,
            error instanceof Error ? error.message : 'Unexpected market data error.'
        );
        render(failed, panels, root, { requestFailed: true });
        return failed;
    }
}

// Tabs follow the WAI-ARIA tabs pattern with automatic activation, and mirror the
// selected asset class in the URL hash (#rates, #rates/us10y) so views can be linked.
export function setupTabs(root, panels, location) {
    const tabs = Array.from(root.querySelectorAll('[role="tab"][data-tab]'));
    const panelById = new Map(panels.map(function (panel) { return [panel.id, panel]; }));
    const overview = root.querySelector('[data-panel="' + OVERVIEW + '"]');

    function select(route, { focus = false } = {}) {
        const tabId = route ? route.tab : OVERVIEW;
        tabs.forEach(function (tab) {
            const selected = tab.dataset.tab === tabId;
            tab.setAttribute('aria-selected', String(selected));
            tab.tabIndex = selected ? 0 : -1;
            if (selected && focus) tab.focus();
        });
        if (overview) overview.hidden = tabId !== OVERVIEW;
        panels.forEach(function (panel) { panel.element.hidden = panel.id !== tabId; });
        const panel = panelById.get(tabId);
        if (panel) panel.activate(route.indicator);
        return tabId;
    }

    function navigate(tabId, options) {
        const hash = '#' + tabId;
        if (location && location.hash !== hash && typeof history !== 'undefined' && history.pushState) {
            history.pushState(null, '', hash);
        }
        select(parseRoute(hash), options);
    }

    tabs.forEach(function (tab, index) {
        tab.addEventListener('click', function () { navigate(tab.dataset.tab); });
        tab.addEventListener('keydown', function (event) {
            let next = null;
            if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
            else if (event.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length;
            else if (event.key === 'Home') next = 0;
            else if (event.key === 'End') next = tabs.length - 1;
            if (next === null) return;
            event.preventDefault();
            navigate(tabs[next].dataset.tab, { focus: true });
        });
    });

    const onHashChange = function () {
        const route = parseRoute(location.hash);
        if (route || !location.hash) select(route);
    };
    if (typeof window !== 'undefined') window.addEventListener('hashchange', onHashChange);

    select(location ? parseRoute(location.hash) : null);
    return { select: select };
}

export function startDashboard(root = document, location = globalThis.location, { fetchImpl, now = Date.now } = {}) {
    const endpoint = resolveEndpoint(root, location);
    const base = location && location.href ? location.href : undefined;
    const seriesClient = endpoint
        ? new SeriesClient({ endpoint: seriesEndpointFor(endpoint, base), fetchImpl: fetchImpl })
        : null;

    const overviewContainer = root.querySelector('[data-overview]');
    if (overviewContainer) buildOverview(overviewContainer, ASSET_CLASSES);

    const panelsContainer = root.querySelector('[data-panels]');
    const panels = panelsContainer
        ? ASSET_CLASSES.map(function (assetClass) {
            const panel = createDetailPanel(assetClass, { seriesClient: seriesClient, now: now });
            panelsContainer.appendChild(panel.element);
            return panel;
        })
        : [];
    setupTabs(root, panels, location);

    if (!endpoint) {
        console.error('No market data endpoint is configured.');
        const failed = createFailedResults(INDICATORS, 'No market data endpoint is configured.');
        render(failed, panels, root, { requestFailed: true });
        return Promise.resolve(failed);
    }
    return loadMarketData({
        client: new MarketDataClient({ endpoint: endpoint, fetchImpl: fetchImpl }),
        panels: panels,
        root: root,
        now: now
    });
}
