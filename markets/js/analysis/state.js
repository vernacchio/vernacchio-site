// Analysis page state, held entirely in the URL (DECISIONS.md D-022), for example
// /markets/analysis/?s=us2y,usdjpy&p=5y&f=w&t=levels (plus w= and c= for the rolling
// correlation window and pair, and r= for the regression's dependent and explanatory
// series, only when they differ from the defaults)
// Invalid parameters fall back to defaults, and each fallback is reported.
import { INDICATORS, getIndicator } from '../indicators.js';
import { shiftDate } from '../data/seriesClient.js';

export const MAX_SERIES = 4;
export const PERIODS = Object.freeze([
    Object.freeze({ id: '1y', label: '1Y', years: 1 }),
    Object.freeze({ id: '5y', label: '5Y', years: 5 }),
    Object.freeze({ id: '10y', label: '10Y', years: 10 })
]);
const FREQUENCY_CODES = Object.freeze({ d: 'daily', w: 'weekly', m: 'monthly' });
const DISPLAYS = new Set(['levels', 'changes']);
const EARLIEST = '1990-01-01';

// Weekly by default: it reduces noise from asynchronous fixing times (H.10 FX at
// noon New York against the Treasury close) and from one-day gaps (D-021).
export const DEFAULTS = Object.freeze({
    series: Object.freeze(['us2y', 'usdjpy']),
    period: '5y',
    frequency: 'weekly',
    display: 'levels'
});

// Rolling-correlation windows, in periods of the chosen frequency (ROADMAP.md M3.2).
export const WINDOWS = Object.freeze({
    daily: Object.freeze([
        { periods: 21, label: '21 days (about 1 month)' },
        { periods: 63, label: '63 days (about 3 months)', isDefault: true },
        { periods: 126, label: '126 days (about 6 months)' },
        { periods: 252, label: '252 days (about 1 year)' }
    ]),
    weekly: Object.freeze([
        { periods: 13, label: '13 weeks (about 3 months)' },
        { periods: 26, label: '26 weeks (about 6 months)', isDefault: true },
        { periods: 52, label: '52 weeks (1 year)' }
    ]),
    monthly: Object.freeze([
        { periods: 12, label: '12 months' },
        { periods: 24, label: '24 months', isDefault: true },
        { periods: 36, label: '36 months' }
    ])
});

// The window in use: the state's own if valid for its frequency, otherwise the default.
export function windowFor(state) {
    const options = WINDOWS[state.frequency];
    const chosen = options.find(function (option) { return option.periods === state.window; });
    return chosen || options.find(function (option) { return option.isDefault; });
}

// The pair shown in the rolling chart: the state's own if both are selected, else the first two series.
export function pairFor(state) {
    if (state.pair && state.pair.every(function (id) { return state.series.indexOf(id) >= 0; })) return state.pair;
    return state.series.length >= 2 ? state.series.slice(0, 2) : null;
}

// The regression (ROADMAP.md M3.3): y, the dependent series, is explained by x.
// The state's own choice if both are selected; otherwise the second series explained by
// the first (with the default series, USD/JPY returns on US 2-year yield changes).
export function regressionFor(state) {
    const chosen = state.regression;
    if (chosen && chosen.every(function (id) { return state.series.indexOf(id) >= 0; })) return { y: chosen[0], x: chosen[1] };
    return state.series.length >= 2 ? { y: state.series[1], x: state.series[0] } : null;
}

export function analysableIndicators() {
    return INDICATORS.filter(function (indicator) { return indicator.connected; });
}

function isDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return false;
    const time = Date.parse(value + 'T00:00:00Z');
    return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

// Parses a query string into a complete state plus notices for anything ignored.
export function parseState(search, today) {
    const params = new URLSearchParams(search || '');
    const notices = [];
    const state = { series: DEFAULTS.series.slice(), period: DEFAULTS.period, from: null, to: null, frequency: DEFAULTS.frequency, display: DEFAULTS.display, window: null, pair: null, regression: null };

    if (params.has('s')) {
        const requested = params.get('s').split(',').map(function (id) { return id.trim(); }).filter(Boolean);
        const valid = [];
        requested.forEach(function (id) {
            const indicator = getIndicator(id);
            if (!indicator || !indicator.connected) notices.push('“' + id + '” is not an available series and was ignored.');
            else if (valid.indexOf(id) < 0) valid.push(id);
        });
        if (valid.length > MAX_SERIES) notices.push('At most ' + MAX_SERIES + ' series can be compared; the first ' + MAX_SERIES + ' were kept.');
        if (valid.length) state.series = valid.slice(0, MAX_SERIES);
        else notices.push('No valid series was given, so the default comparison is shown.');
    }

    const from = params.get('from');
    const to = params.get('to');
    if (from || to) {
        if (isDate(from) && isDate(to) && from < to && from >= EARLIEST && to <= today) {
            state.period = 'custom';
            state.from = from;
            state.to = to;
        } else {
            notices.push('The custom period must be two valid dates, the first before the second, between '
                + EARLIEST + ' and today; the default period is shown.');
        }
    } else if (params.has('p')) {
        if (PERIODS.some(function (period) { return period.id === params.get('p'); })) state.period = params.get('p');
        else notices.push('Unknown period “' + params.get('p') + '”; the default period is shown.');
    }

    if (params.has('f')) {
        if (FREQUENCY_CODES[params.get('f')]) state.frequency = FREQUENCY_CODES[params.get('f')];
        else notices.push('Unknown frequency “' + params.get('f') + '”; weekly is shown.');
    }
    if (params.has('t')) {
        if (DISPLAYS.has(params.get('t'))) state.display = params.get('t');
        else notices.push('Unknown display “' + params.get('t') + '”; levels are shown.');
    }
    if (params.has('w')) {
        const periods = Number(params.get('w'));
        if (WINDOWS[state.frequency].some(function (option) { return option.periods === periods; })) state.window = periods;
        else notices.push('A rolling window of “' + params.get('w') + '” is not available at this frequency; the default window is shown.');
    }
    if (params.has('c')) {
        const pair = params.get('c').split(',').map(function (id) { return id.trim(); });
        if (pair.length === 2 && pair[0] !== pair[1] && pair.every(function (id) { return state.series.indexOf(id) >= 0; })) state.pair = pair;
        else notices.push('The rolling-correlation pair must be two of the selected series; the first two are shown.');
    }
    if (params.has('r')) {
        const roles = params.get('r').split(',').map(function (id) { return id.trim(); });
        if (roles.length === 2 && roles[0] !== roles[1] && roles.every(function (id) { return state.series.indexOf(id) >= 0; })) state.regression = roles;
        else notices.push('The regression must use two different selected series; the second is shown explained by the first.');
    }
    return { state: state, notices: notices };
}

export function serializeState(state) {
    const params = new URLSearchParams();
    params.set('s', state.series.join(','));
    if (state.period === 'custom') {
        params.set('from', state.from);
        params.set('to', state.to);
    } else {
        params.set('p', state.period);
    }
    params.set('f', state.frequency.charAt(0));
    params.set('t', state.display);
    const window = windowFor(state);
    if (!window.isDefault) params.set('w', String(window.periods));
    const pair = pairFor(state);
    if (pair && state.series.length > 2 && (pair[0] !== state.series[0] || pair[1] !== state.series[1])) params.set('c', pair.join(','));
    const roles = regressionFor(state);
    if (roles && (roles.y !== state.series[1] || roles.x !== state.series[0])) params.set('r', roles.y + ',' + roles.x);
    return '?' + params.toString().replace(/%2C/g, ',');
}

// The requested date range for a state.
export function rangeFor(state, today) {
    if (state.period === 'custom') return { from: state.from, to: state.to };
    const period = PERIODS.find(function (item) { return item.id === state.period; });
    return { from: shiftDate(today, { years: period.years }), to: today };
}
