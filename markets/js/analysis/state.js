// Analysis page state, held entirely in the URL (DECISIONS.md D-022), for example
// /markets/analysis/?s=us2y,usdjpy&p=5y&f=w&t=levels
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
    const state = { series: DEFAULTS.series.slice(), period: DEFAULTS.period, from: null, to: null, frequency: DEFAULTS.frequency, display: DEFAULTS.display };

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
    return '?' + params.toString().replace(/%2C/g, ',');
}

// The requested date range for a state.
export function rangeFor(state, today) {
    if (state.period === 'custom') return { from: state.from, to: state.to };
    const period = PERIODS.find(function (item) { return item.id === state.period; });
    return { from: shiftDate(today, { years: period.years }), to: today };
}
