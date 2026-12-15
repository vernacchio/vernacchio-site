// Presentation configuration for the markets dashboard.
// Authoritative metadata (units, decimals, freshness, source) comes from the API
// with each record; the values here are display labels and fallbacks used when a
// record is unavailable.
//
// unit: percent | basis-points | fx-rate | index | usd-per-barrel | usd-per-ounce
// maxWeekdaysAfterObservation: staleness rule for daily data (DECISIONS.md D-014).

function indicator(id, shortName, name, unit, decimals, maxWeekdaysAfterObservation) {
    return Object.freeze({
        id: id,
        shortName: shortName,
        name: name,
        unit: unit,
        decimals: decimals,
        maxWeekdaysAfterObservation: maxWeekdaysAfterObservation,
        // Indicators without a freshness rule have no connected data source yet.
        connected: maxWeekdaysAfterObservation !== null
    });
}

export const INDICATORS = Object.freeze([
    indicator('us2y', 'US 2Y', 'US 2-year Treasury yield', 'percent', 2, 3),
    indicator('us5y', 'US 5Y', 'US 5-year Treasury yield', 'percent', 2, 3),
    indicator('us10y', 'US 10Y', 'US 10-year Treasury yield', 'percent', 2, 3),
    indicator('us30y', 'US 30Y', 'US 30-year Treasury yield', 'percent', 2, 3),
    indicator('us2s10s', '2s10s', 'US 2s10s Treasury curve (10Y − 2Y)', 'basis-points', 0, 3),
    indicator('us5s30s', '5s30s', 'US 5s30s Treasury curve (30Y − 5Y)', 'basis-points', 0, 3),
    indicator('us10yreal', '10Y real', 'US 10-year real yield (TIPS)', 'percent', 2, 3),
    indicator('us10ybe', '10Y breakeven', 'US 10-year breakeven inflation', 'percent', 2, 3),
    indicator('eurusd', 'EUR/USD', 'Euro / US dollar', 'fx-rate', 4, 7),
    indicator('gbpusd', 'GBP/USD', 'British pound / US dollar', 'fx-rate', 4, 7),
    indicator('usdjpy', 'USD/JPY', 'US dollar / Japanese yen', 'fx-rate', 2, 7),
    indicator('usdbroad', 'Broad dollar', 'Nominal Broad U.S. Dollar Index', 'index', 2, 7),
    indicator('wti', 'WTI', 'WTI crude oil (spot)', 'usd-per-barrel', 2, 9),
    indicator('brent', 'Brent', 'Brent crude oil (spot)', 'usd-per-barrel', 2, 9),
    indicator('gold', 'Gold', 'Gold', 'usd-per-ounce', 2, null),
    indicator('sp500', 'S&P 500', 'S&P 500', 'index', 2, null)
]);

const BY_ID = new Map(INDICATORS.map(function (item) { return [item.id, item]; }));

export function getIndicator(id) {
    return BY_ID.get(id) || null;
}

// TradingView widgets are display-only (DECISIONS.md D-010, D-018, D-031): their prices are
// rendered by TradingView inside its own frames and are never read, stored or used in
// calculations on this site. Each names the instrument actually quoted, which is not
// always the benchmark it stands for: an ETF's share price is not its index level.
const ETF_NOTE = 'Fund share price in US dollars, not the index level. Delayed exchange quote.';

function displayQuote(symbol, benchmark, instrument, venue, note) {
    return Object.freeze({ symbol: symbol, benchmark: benchmark, instrument: instrument, venue: venue, note: note });
}

export const ASSET_CLASSES = Object.freeze([
    Object.freeze({
        id: 'rates',
        label: 'Rates',
        title: 'US rates',
        intro: 'Treasury yields across the curve, its slope, and the split of nominal yields into real yields and inflation expectations.',
        indicators: ['us2y', 'us5y', 'us10y', 'us30y', 'us2s10s', 'us5s30s', 'us10yreal', 'us10ybe'],
        snapshot: ['us2y', 'us10y', 'us2s10s', 'us10yreal'],
        defaultChart: 'us10y',
        curve: Object.freeze([
            Object.freeze({ id: 'us2y', label: '2Y' }),
            Object.freeze({ id: 'us5y', label: '5Y' }),
            Object.freeze({ id: 'us10y', label: '10Y' }),
            Object.freeze({ id: 'us30y', label: '30Y' })
        ]),
        widgets: Object.freeze([])
    }),
    Object.freeze({
        id: 'fx',
        label: 'FX',
        title: 'Currencies and the dollar',
        intro: 'Major dollar pairs and the Federal Reserve’s trade-weighted broad dollar index. FX data is published weekly with a lag, so values trail the market by several days.',
        indicators: ['usdbroad', 'eurusd', 'gbpusd', 'usdjpy'],
        snapshot: ['eurusd', 'gbpusd', 'usdjpy', 'usdbroad'],
        defaultChart: 'usdbroad',
        curve: null,
        widgets: Object.freeze([])
    }),
    Object.freeze({
        id: 'commodities',
        label: 'Commodities',
        title: 'Commodities',
        intro: 'Crude oil spot prices from the US Energy Information Administration. Gold has no free data source licensed for public display, so its spot quote and chart are displayed by TradingView as indicative third-party data.',
        indicators: ['wti', 'brent'],
        snapshot: ['wti', 'brent', 'gold'],
        defaultChart: 'wti',
        curve: null,
        // Verified 2026-12-09 (ROADMAP.md W-06, DECISIONS.md D-014): FRED updates the EIA
        // spot-price series weekly, normally on Wednesdays, through the previous day.
        publication: Object.freeze({
            short: 'EIA spot prices, published weekly',
            long: 'The EIA publishes these daily spot prices once a week, normally on Wednesdays, so the latest observation is usually 1–7 business days old. A price is marked stale after 9 weekdays without a newer observation, which means a weekly release has been missed.'
        }),
        widgets: Object.freeze([
            displayQuote('OANDA:XAUUSD', 'Gold', 'Spot gold against the US dollar (XAU/USD)', 'OANDA',
                'US dollars per troy ounce. A dealer’s spot quote, not the LBMA benchmark price, a futures contract or a gold ETF.')
        ])
    }),
    Object.freeze({
        id: 'equities',
        label: 'Equities',
        title: 'Equities',
        intro: 'Four US equity benchmarks, followed through the exchange-traded funds that track them. The index owners restrict reproduction of index levels and no free source licenses them for public display, so these are delayed ETF prices displayed by TradingView. A fund’s share price is not its index level; its daily percentage change closely tracks the index’s, except on ex-dividend days.',
        indicators: [],
        snapshot: ['sp500'],
        defaultChart: null,
        curve: null,
        widgets: Object.freeze([
            displayQuote('AMEX:SPY', 'S&P 500', 'SPDR S&P 500 ETF Trust (SPY)', null, ETF_NOTE),
            displayQuote('NASDAQ:QQQ', 'Nasdaq-100', 'Invesco QQQ Trust (QQQ)', null, ETF_NOTE),
            displayQuote('AMEX:DIA', 'Dow Jones Industrial Average', 'SPDR Dow Jones Industrial Average ETF Trust (DIA)', null, ETF_NOTE),
            displayQuote('AMEX:IWM', 'Russell 2000', 'iShares Russell 2000 ETF (IWM)', null, ETF_NOTE)
        ])
    })
]);

export function getAssetClass(id) {
    return ASSET_CLASSES.find(function (assetClass) { return assetClass.id === id; }) || null;
}
