// Display metadata for the market overview cards.
//
// frequency: the observation frequency of the connected series, or null when no
//   provider is connected yet.
// freshness: when an observation counts as stale (see data/freshness.js).
//   Daily series: stale once more than 3 weekdays have passed after the
//   observation date (FRED publishes daily Treasury yields the next business day).
// change: how the day-on-day change is displayed, or null for none.
//   'basis-points' uses the API's changeBasisPoints field (yields and spreads).
export const INDICATORS = Object.freeze([
    Object.freeze({
        id: 'us10y',
        symbol: 'US 10Y',
        name: 'US Treasury yield',
        unit: 'percent',
        frequency: 'daily',
        freshness: Object.freeze({ maxWeekdaysAfterObservation: 3 }),
        change: Object.freeze({ display: 'basis-points' }),
        format: Object.freeze({ type: 'number', decimals: 2 })
    }),
    Object.freeze({
        id: 'eurusd',
        symbol: 'EUR/USD',
        name: 'Euro / US dollar',
        unit: 'exchange rate',
        frequency: null,
        freshness: null,
        change: null,
        format: Object.freeze({ type: 'number', decimals: 4 })
    }),
    Object.freeze({
        id: 'dxy',
        symbol: 'DXY',
        name: 'US dollar index',
        unit: 'index points',
        frequency: null,
        freshness: null,
        change: null,
        format: Object.freeze({ type: 'number', decimals: 2 })
    }),
    Object.freeze({
        id: 'gold',
        symbol: 'GOLD',
        name: 'Gold',
        unit: 'USD per troy ounce',
        frequency: null,
        freshness: null,
        change: null,
        format: Object.freeze({ type: 'currency', currency: 'USD', decimals: 2, suffix: ' / oz' })
    }),
    Object.freeze({
        id: 'sp500',
        symbol: 'S&P 500',
        name: 'US large-cap equities',
        unit: 'index points',
        frequency: null,
        freshness: null,
        change: null,
        format: Object.freeze({ type: 'number', decimals: 2 })
    })
]);
