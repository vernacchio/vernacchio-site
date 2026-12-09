// TradingView free "mini symbol overview" widget (DECISIONS.md D-010).
// Display only: its prices are indicative third-party quotes, rendered inside
// TradingView's own iframe. This site never reads, stores or computes with them.
import { h } from './dom.js';

const WIDGET_SCRIPT = 'https://s3.tradingview.com/external-embedding/embed-widget-mini-symbol-overview.js';

export function mountTradingViewWidget(container, widget) {
    const host = h('div', { className: 'tradingview-widget-container' }, [
        h('div', { className: 'tradingview-widget-container__widget' })
    ]);
    const script = document.createElement('script');
    script.src = WIDGET_SCRIPT;
    script.async = true;
    script.type = 'text/javascript';
    script.textContent = JSON.stringify({
        symbol: widget.symbol,
        width: '100%',
        height: 220,
        locale: 'en',
        dateRange: '12M',
        colorTheme: 'light',
        isTransparent: true,
        autosize: true,
        largeChartUrl: '',
        noTimeScale: false,
        chartOnly: false
    });
    host.appendChild(script);
    container.appendChild(host);
}
