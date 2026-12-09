const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

export function isDateOnly(value) {
    return typeof value === 'string' && DATE_ONLY.test(value);
}

// Parses an observation timestamp from the API.
// Date-only values ("2026-12-03") are calendar dates with no time of day:
// they are anchored at 00:00 UTC purely for arithmetic and must never be
// displayed with a time. Returns null for anything that is not a real date.
export function parseObservation(value) {
    if (typeof value !== 'string' || !value.trim()) return null;

    if (isDateOnly(value)) {
        const time = Date.parse(value + 'T00:00:00Z');
        if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== value) {
            return null;
        }
        return { time: time, dateOnly: true };
    }

    // Full timestamps must carry an explicit time zone to be unambiguous.
    if (!/T\d{2}:\d{2}/.test(value) || !/(Z|[+-]\d{2}:?\d{2})$/.test(value)) return null;
    const time = Date.parse(value);
    return Number.isFinite(time) ? { time: time, dateOnly: false } : null;
}

function utcMidnight(time) {
    const date = new Date(time);
    return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

// Counts weekdays (Monday to Friday) strictly after the observation's UTC
// calendar date, up to and including the UTC calendar date of `now`.
// Holidays are not excluded, so the count errs towards staleness, never away from it.
export function weekdaysAfter(observationTime, now) {
    let day = utcMidnight(observationTime) + DAY_MS;
    const today = utcMidnight(now);
    let count = 0;
    while (day <= today) {
        const weekday = new Date(day).getUTCDay();
        if (weekday !== 0 && weekday !== 6) count += 1;
        day += DAY_MS;
    }
    return count;
}

// Returns true when an observation is older than the indicator's freshness rule
// allows. Indicators without a rule are never marked stale here.
export function isStale(asOf, freshness, now) {
    if (!freshness || !Number.isFinite(freshness.maxWeekdaysAfterObservation)) return false;
    const observation = parseObservation(asOf);
    if (!observation || !Number.isFinite(now)) return false;
    return weekdaysAfter(observation.time, now) > freshness.maxWeekdaysAfterObservation;
}
