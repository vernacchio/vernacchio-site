// Live market snapshot on the homepage: four headline series and a three-month
// sparkline of the US 10-year yield, from the same API as the dashboard.
import { getIndicator } from './indicators.js';
import { createFailedResults, MarketDataClient } from './data/marketDataClient.js';
import { daysBefore, SeriesClient, seriesEndpointFor } from './data/seriesClient.js';
import { resolveEndpoint } from './dashboard.js';
import { renderSparkline } from './ui/charts.js';
import { canCount, countUp, holdAtStart, whenVisible } from './ui/countUp.js';
import { formatValue } from './ui/format.js';
import { describeObservedRange, renderQuote } from './ui/renderOverview.js';

const SPARK_ID = 'us10y';
const SPARK_DAYS = 92;

export async function startHomeSnapshot(root = document, location = globalThis.location, { fetchImpl, now = Date.now } = {}) {
    const quotes = Array.from(root.querySelectorAll('.home-quote[data-indicator]'));
    const indicators = quotes.map(function (element) { return getIndicator(element.dataset.indicator); }).filter(Boolean);
    const status = root.querySelector('[data-home-status]');
    const endpoint = resolveEndpoint(root, location);
    if (!indicators.length) return [];

    let results;
    try {
        if (!endpoint) throw new Error('No market data endpoint is configured.');
        const client = new MarketDataClient({ endpoint: endpoint, fetchImpl: fetchImpl });
        results = await client.fetchIndicators(indicators, { now: now() });
    } catch (error) {
        console.error('Unable to load the market snapshot.', error);
        results = createFailedResults(indicators, 'Market data could not be loaded.');
    }

    const byId = new Map(results.map(function (result) { return [result.id, result]; }));
    quotes.forEach(function (element) {
        const result = byId.get(element.dataset.indicator);
        if (result) renderQuote(element, result);
    });
    if (status) status.textContent = describeObservedRange(results) || 'Data temporarily unavailable';
    countHeadlines(root, quotes, byId);

    const spark = root.querySelector('[data-home-spark]');
    if (spark && endpoint) {
        try {
            const base = location && location.href ? location.href : undefined;
            const series = await new SeriesClient({ endpoint: seriesEndpointFor(endpoint, base), fetchImpl: fetchImpl })
                .fetchSeries(SPARK_ID, { from: daysBefore(now(), SPARK_DAYS) });
            const meta = (byId.get(SPARK_ID) || {}).meta || getIndicator(SPARK_ID);
            renderSparkline(spark, series.points, meta);
        } catch (error) {
            console.error('Unable to load the snapshot chart.', error);
            spark.closest('figure').hidden = true;
        }
    }
    return results;
}

// The headline figures count up from zero once, when the snapshot is first on screen. Only fresh
// observations count; stale, missing and failed values are shown as they are. Each link's
// aria-label already carries the final value, so screen readers never hear the intermediate figures.
function countHeadlines(root, quotes, byId) {
    const win = root.defaultView || (root.ownerDocument && root.ownerDocument.defaultView) || globalThis.window;
    if (!canCount(win) || !win || typeof win.IntersectionObserver !== 'function') return;
    const figures = quotes.map(function (element) {
        const result = byId.get(element.dataset.indicator);
        const valueElement = element.querySelector('[data-quote-value]');
        if (!valueElement || !result || result.status !== 'success' || !Number.isFinite(result.value)) return null;
        return { element: valueElement, value: result.value, format: function (value) { return formatValue(result.meta, value); } };
    }).filter(Boolean);
    if (!figures.length) return;
    figures.forEach(function (figure) { holdAtStart(figure.element, figure.value, figure.format); });
    const area = quotes[0].closest('ul, ol') || quotes[0];
    whenVisible(area, function () {
        figures.forEach(function (figure) { countUp(figure.element, figure.value, figure.format, { win: win }); });
    }, { win: win });
}
