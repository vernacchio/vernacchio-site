// Frequency conversion and date alignment for analysis (ROADMAP.md M3.1; DECISIONS.md D-021).
// Pure functions. Nothing is interpolated or filled: a period with no observation is
// simply absent, and alignment keeps only periods present in every series.

const DAY_MS = 24 * 60 * 60 * 1000;

export const FREQUENCIES = Object.freeze({
    daily: Object.freeze({ id: 'daily', code: 'd', label: 'Daily', noun: 'day', periodsPerYear: 252 }),
    weekly: Object.freeze({ id: 'weekly', code: 'w', label: 'Weekly', noun: 'week', periodsPerYear: 52 }),
    monthly: Object.freeze({ id: 'monthly', code: 'm', label: 'Monthly', noun: 'month', periodsPerYear: 12 })
});

function utcTime(date) {
    return Date.parse(date + 'T00:00:00Z');
}

function isoDate(time) {
    return new Date(time).toISOString().slice(0, 10);
}

// The key of the period a date falls in:
// daily → the date itself; weekly → the Friday of its Monday-to-Sunday week;
// monthly → the last calendar day of its month.
export function periodKey(date, frequency) {
    if (frequency === 'daily') return date;
    const time = utcTime(date);
    if (frequency === 'weekly') {
        const weekday = new Date(time).getUTCDay(); // 0 Sunday … 6 Saturday
        const daysSinceMonday = (weekday + 6) % 7;
        return isoDate(time + (4 - daysSinceMonday) * DAY_MS);
    }
    if (frequency === 'monthly') {
        const value = new Date(time);
        return isoDate(Date.UTC(value.getUTCFullYear(), value.getUTCMonth() + 1, 0));
    }
    throw new RangeError('Unknown frequency: ' + frequency);
}

// Keeps the last observation in each period. Input: [{ date, value }] ascending.
// Output: [{ key, date, value }], where `date` is the date actually observed.
export function resample(points, frequency) {
    const byKey = new Map();
    points.forEach(function (point) {
        if (!Number.isFinite(point.value)) return;
        const key = periodKey(point.date, frequency);
        const existing = byKey.get(key);
        if (!existing || point.date >= existing.date) byKey.set(key, { key: key, date: point.date, value: point.value });
    });
    return Array.from(byKey.values()).sort(function (a, b) { return a.key < b.key ? -1 : a.key > b.key ? 1 : 0; });
}

// Inner join of several resampled series on their period keys.
// Returns rows of { key, dates: [...], values: [...] } in key order, with the count of
// each series' periods dropped because another series had no observation then.
export function alignSeries(seriesList) {
    if (!seriesList.length) return { rows: [], dropped: [], n: 0 };
    const maps = seriesList.map(function (series) {
        return new Map(series.map(function (point) { return [point.key, point]; }));
    });
    const keys = seriesList[0].map(function (point) { return point.key; }).filter(function (key) {
        return maps.every(function (map) { return map.has(key); });
    });
    const rows = keys.map(function (key) {
        const points = maps.map(function (map) { return map.get(key); });
        return {
            key: key,
            dates: points.map(function (point) { return point.date; }),
            values: points.map(function (point) { return point.value; })
        };
    });
    return {
        rows: rows,
        dropped: seriesList.map(function (series) { return series.length - rows.length; }),
        n: rows.length
    };
}
