import { parseObservation } from '../data/freshness.js';

const MINUS = '−';

const dateFormatter = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC'
});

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

// Formats a retrieval timestamp (always a full timestamp) in UTC.
export function formatRetrievedAt(fetchedAt) {
    const parsed = parseObservation(fetchedAt);
    if (!parsed || parsed.dateOnly) return '';
    return dateTimeFormatter.format(new Date(parsed.time)) + ' UTC';
}

// Formats a change in basis points with an explicit sign: "+1 bp", "−3.5 bp", "0 bp".
export function formatBasisPoints(value) {
    if (typeof value !== 'number' || !Number.isFinite(value)) return '';
    const rounded = Math.round(value * 10) / 10;
    if (rounded === 0) return '0 bp';
    const magnitude = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 1 }).format(Math.abs(rounded));
    return (rounded > 0 ? '+' : MINUS) + magnitude + ' bp';
}

export function formatValue(indicator, value) {
    if (typeof value !== 'number' || !Number.isFinite(value)) return '—';

    if (indicator.format.type === 'currency') {
        const formatted = new Intl.NumberFormat('en-GB', {
            style: 'currency',
            currency: indicator.format.currency,
            minimumFractionDigits: indicator.format.decimals,
            maximumFractionDigits: indicator.format.decimals
        }).format(value);
        return formatted + (indicator.format.suffix || '');
    }

    return new Intl.NumberFormat('en-GB', {
        minimumFractionDigits: indicator.format.decimals,
        maximumFractionDigits: indicator.format.decimals
    }).format(value);
}

export function formatFrequency(frequency) {
    if (frequency === 'daily') return 'Daily data';
    if (frequency === 'weekly') return 'Weekly data';
    if (frequency === 'monthly') return 'Monthly data';
    return '';
}
