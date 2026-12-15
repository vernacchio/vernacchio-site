// TradingView free widgets (DECISIONS.md D-010, D-018, D-031).
// Display only: prices are third-party quotes rendered inside TradingView's own frames.
// This site never reads, stores or computes with them, and keeps TradingView's attribution.
import { h } from './dom.js';

const BASE = 'https://s3.tradingview.com/external-embedding/';
export const QUOTE_SCRIPT = BASE + 'embed-widget-symbol-info.js';
export const CHART_SCRIPT = BASE + 'embed-widget-mini-symbol-overview.js';

function embed(container, src, config, className) {
    const host = h('div', { className: 'tradingview-widget-container ' + className }, [
        h('div', { className: 'tradingview-widget-container__widget' })
    ]);
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.type = 'text/javascript';
    script.textContent = JSON.stringify(config);
    host.appendChild(script);
    container.appendChild(host);
    return host;
}

// The latest quote: price, change, percentage change, market open or closed, and the time
// of the quote, as TradingView displays them.
export function mountTradingViewQuote(container, widget) {
    return embed(container, QUOTE_SCRIPT, {
        symbol: widget.symbol,
        width: '100%',
        locale: 'en',
        colorTheme: 'light',
        isTransparent: true
    }, 'tradingview-quote');
}

// Twelve months of history for the same symbol, without a second price header.
export function mountTradingViewWidget(container, widget) {
    return embed(container, CHART_SCRIPT, {
        symbol: widget.symbol,
        width: '100%',
        height: 160,
        locale: 'en',
        dateRange: '12M',
        colorTheme: 'light',
        isTransparent: true,
        autosize: true,
        largeChartUrl: '',
        noTimeScale: false,
        chartOnly: true
    }, 'tradingview-chart');
}
