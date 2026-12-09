import { INDICATORS } from './indicators.js';
import {
    createFailedResults,
    createLoadingResults,
    MarketDataClient
} from './data/marketDataClient.js';
import { renderFeedStatus, renderOverview, summarizeFeed } from './ui/renderOverview.js';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);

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

export async function loadOverview({ client, indicators = INDICATORS, root = document, now = Date.now, signal } = {}) {
    const loading = createLoadingResults(indicators);
    renderOverview(loading, indicators, root);
    renderFeedStatus(summarizeFeed(loading), root);

    try {
        const results = await client.fetchIndicators(indicators, { signal: signal, now: now() });
        results.forEach(function (result) {
            if (result.status === 'error') {
                console.error('Market data unavailable for "' + result.id + '".', result.error);
            }
        });
        renderOverview(results, indicators, root);
        renderFeedStatus(summarizeFeed(results), root);
        return results;
    } catch (error) {
        if (error && error.name === 'AbortError') throw error;
        console.error('Unable to load market overview data.', error);
        const failed = createFailedResults(
            indicators,
            error instanceof Error ? error.message : 'Unexpected market data error.'
        );
        renderOverview(failed, indicators, root);
        renderFeedStatus(summarizeFeed(failed, { requestFailed: true }), root);
        return failed;
    }
}

export function startDashboard(root = document, location = globalThis.location) {
    const endpoint = resolveEndpoint(root, location);
    if (!endpoint) {
        console.error('No market data endpoint is configured.');
        const failed = createFailedResults(INDICATORS, 'No market data endpoint is configured.');
        renderOverview(failed, INDICATORS, root);
        renderFeedStatus(summarizeFeed(failed, { requestFailed: true }), root);
        return Promise.resolve(failed);
    }
    return loadOverview({ client: new MarketDataClient({ endpoint: endpoint }), root: root });
}
