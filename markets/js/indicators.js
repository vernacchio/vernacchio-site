export const INDICATORS = Object.freeze([
    Object.freeze({
        id: 'us10y',
        symbol: 'US 10Y',
        name: 'US Treasury yield',
        unit: 'percent',
        source: 'FRED (planned)',
        maxAgeMs: null,
        format: Object.freeze({ type: 'number', decimals: 2 })
    }),
    Object.freeze({
        id: 'eurusd',
        symbol: 'EUR/USD',
        name: 'Euro / US dollar',
        unit: 'exchange rate',
        source: 'ECB (planned)',
        maxAgeMs: null,
        format: Object.freeze({ type: 'number', decimals: 4 })
    }),
    Object.freeze({
        id: 'dxy',
        symbol: 'DXY',
        name: 'US dollar index',
        unit: 'index points',
        source: 'Provider to be selected',
        maxAgeMs: null,
        format: Object.freeze({ type: 'number', decimals: 2 })
    }),
    Object.freeze({
        id: 'gold',
        symbol: 'GOLD',
        name: 'Gold',
        unit: 'USD per troy ounce',
        source: 'Provider to be selected',
        maxAgeMs: null,
        format: Object.freeze({ type: 'currency', currency: 'USD', decimals: 2, suffix: ' / oz' })
    }),
    Object.freeze({
        id: 'sp500',
        symbol: 'S&P 500',
        name: 'US large-cap equities',
        unit: 'index points',
        source: 'Provider to be selected',
        maxAgeMs: null,
        format: Object.freeze({ type: 'number', decimals: 2 })
    })
]);
