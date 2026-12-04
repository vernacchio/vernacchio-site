import { INDICATORS } from './indicators.js';
import { createLoadingResults, MarketDataClient } from './data/marketDataClient.js';
import { renderOverview } from './ui/renderOverview.js';

const endpointMeta = document.querySelector('meta[name="market-data-endpoint"]');
const endpoint = endpointMeta ? endpointMeta.content.trim() : '';
const client = endpoint ? new MarketDataClient({ endpoint: endpoint }) : null;

export async function refreshMarketOverview({ signal } = {}) {
    if (!client) return;

    renderOverview(createLoadingResults(INDICATORS));

    try {
        const results = await client.fetchIndicators(INDICATORS, { signal: signal });
        results.forEach(function (result) {
            if (result.status === 'error') {
                console.error('Market data unavailable for "' + result.id + '".', result.error);
            }
        });
        renderOverview(results);
    } catch (error) {
        console.error('Unable to load market overview data.', error);
        renderOverview(INDICATORS.map(function (indicator) {
            return {
                id: indicator.id,
                status: 'error',
                value: null,
                source: null,
                asOf: null,
                error: error instanceof Error ? error.message : 'Unexpected market data error.'
            };
        }));
    }
}

if (client) {
    refreshMarketOverview();
}
