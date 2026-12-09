import { parseObservation } from '../data/freshness.js';

export const MINUS = '−';

const dateFormatter = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC'
});

const dayMonthFormatter = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC'
});

const monthYearFormatter = new Intl.DateTimeFormat('en-GB', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC'
});

const yearFormatter = new Intl.DateTimeFormat('en-GB', { year: 'numeric', timeZone: 'UTC' });

const dateTimeFormatter = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: 'UTC'
});

// Formats an observation date. Date-only values are shown as dates only:
// a daily observation has no time of day, so none is invented.
export function formatObservationDate(asOf) {
    const parsed = parseObservation(asOf);
    if (!parsed) return '';
    if (parsed.dateOnly) return dateFormatter.format(new Date(parsed.time));
    return dateTimeFormatter.format(new Date(parsed.time)) + ' UTC';
}

// "7 Dec": compact date for tables where the year is shown elsewhere.
export function formatDayMonth(asOf) {
    const parsed = parseObservation(asOf);
    return parsed ? dayMonthFormatter.format(new Date(parsed.time)) : '';
}

// Axis label for a UTC timestamp, coarser as the visible span grows.
export function formatAxisDate(time, spanDays) {
    const date = new Date(time);
    if (spanDays <= 120) return dayMonthFormatter.format(date);
    if (spanDays <= 1100) return monthYearFormatter.format(date);
    return yearFormatter.format(date);
}

// Formats a retrieval timestamp (always a full timestamp) in UTC.
export function formatRetrievedAt(fetchedAt) {
    const parsed = parseObservation(fetchedAt);
    if (!parsed || parsed.dateOnly) return '';
    return dateTimeFormatter.format(new Date(parsed.time)) + ' UTC';
}

// One wording for data states across every asset class (ROADMAP.md W-06):
// stale and unavailable values are labelled in words next to their date,
// never hidden behind a recent retrieval time.
export function describeStaleness(result) {
    if (!result || result.status !== 'stale') return '';
    return Number.isFinite(result.weekdaysOld)
        ? 'stale: no newer observation for ' + result.weekdaysOld + ' weekdays'
        : 'stale: no newer observation';
}

// "Observed 1 Dec 2026", plus the stale label when it applies.
export function describeObservation(result) {
    if (!result || !result.asOf) return '';
    return ['Observed ' + formatObservationDate(result.asOf), describeStaleness(result)].filter(Boolean).join(' · ');
}

function formatNumber(value, decimals) {
    return new Intl.NumberFormat('en-GB', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals
    }).format(value);
}

function signed(text, value) {
    if (value > 0) return '+' + text;
    if (value < 0) return MINUS + text;
    return text;
}

// Rounds to the displayed precision so a change too small to show reads as zero.
function roundTo(value, decimals) {
    const factor = Math.pow(10, decimals);
    const rounded = Math.round(value * factor) / factor;
    return rounded === 0 ? 0 : rounded;
}

// Formats a change in basis points with an explicit sign: "+1 bp", "−3.5 bp", "0 bp".
export function formatBasisPoints(value) {
    if (typeof value !== 'number' || !Number.isFinite(value)) return '';
    const rounded = roundTo(value, 1);
    if (rounded === 0) return '0 bp';
    const magnitude = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 1 }).format(Math.abs(rounded));
    return signed(magnitude + ' bp', rounded);
}

export function formatPercentChange(value) {
    if (typeof value !== 'number' || !Number.isFinite(value)) return '';
    const rounded = roundTo(value, 2);
    return signed(formatNumber(Math.abs(rounded), 2) + '%', rounded);
}

const UNIT_LABELS = Object.freeze({
    percent: 'per cent',
    'basis-points': 'basis points',
    'fx-rate': 'exchange rate',
    index: 'index level',
    'usd-per-barrel': 'US dollars per barrel',
    'usd-per-ounce': 'US dollars per troy ounce'
});

export function describeUnit(unit) {
    return UNIT_LABELS[unit] || '';
}

// Formats a level in the indicator's unit: "5.01%", "22 bp", "1.0841", "$86.72".
export function formatValue(indicator, value) {
    if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
    const decimals = Number.isInteger(indicator.decimals) ? indicator.decimals : 2;
    const number = formatNumber(Math.abs(value), decimals);
    const sign = value < 0 && roundTo(value, decimals) !== 0 ? MINUS : '';

    switch (indicator.unit) {
        case 'percent':
            return sign + number + '%';
        case 'basis-points':
            return sign + number + ' bp';
        case 'usd-per-barrel':
        case 'usd-per-ounce':
            return sign + '$' + number;
        default:
            return sign + number;
    }
}

// Formats an absolute move in the indicator's unit, signed: "+0.0022", "−$1.20".
function formatAbsoluteChange(indicator, change) {
    const decimals = Number.isInteger(indicator.decimals) ? indicator.decimals : 2;
    const rounded = roundTo(change, decimals);
    const magnitude = formatNumber(Math.abs(rounded), decimals);
    const prefix = indicator.unit === 'usd-per-barrel' || indicator.unit === 'usd-per-ounce' ? '$' : '';
    return signed(prefix + magnitude, rounded);
}

// Describes the move since the previous observation.
// Yields and spreads move in basis points; prices move in their own unit and in per cent.
// Returns null when no comparable previous observation exists.
// direction is 'up', 'down' or 'flat' at the displayed precision.
export function describeMove(indicator, move) {
    if (!move) return null;

    if (indicator.unit === 'percent' || indicator.unit === 'basis-points') {
        if (typeof move.changeBasisPoints !== 'number' || !Number.isFinite(move.changeBasisPoints)) return null;
        const rounded = roundTo(move.changeBasisPoints, 1);
        return {
            text: formatBasisPoints(rounded),
            direction: rounded > 0 ? 'up' : rounded < 0 ? 'down' : 'flat',
            spoken: rounded === 0
                ? 'unchanged'
                : (rounded > 0 ? 'up ' : 'down ') + Math.abs(rounded) + (Math.abs(rounded) === 1 ? ' basis point' : ' basis points')
        };
    }

    if (typeof move.change !== 'number' || !Number.isFinite(move.change)) return null;
    const decimals = Number.isInteger(indicator.decimals) ? indicator.decimals : 2;
    const rounded = roundTo(move.change, decimals);
    const percent = typeof move.changePercent === 'number' && Number.isFinite(move.changePercent)
        ? move.changePercent
        : null;
    const parts = [formatAbsoluteChange(indicator, move.change)];
    if (percent !== null) parts.push('(' + formatPercentChange(percent) + ')');
    return {
        text: parts.join(' '),
        direction: rounded > 0 ? 'up' : rounded < 0 ? 'down' : 'flat',
        spoken: rounded === 0
            ? 'unchanged'
            : (rounded > 0 ? 'up ' : 'down ') + formatNumber(Math.abs(rounded), decimals)
                + (percent !== null ? ', ' + formatNumber(Math.abs(roundTo(percent, 2)), 2) + ' per cent' : '')
    };
}

export const DIRECTION_MARKS = Object.freeze({ up: '▲', down: '▼', flat: '●' });

export function formatFrequency(frequency) {
    if (frequency === 'daily') return 'Daily data';
    if (frequency === 'weekly') return 'Weekly data';
    if (frequency === 'monthly') return 'Monthly data';
    return '';
}
