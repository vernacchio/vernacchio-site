import { isDateOnly, parseObservation } from './freshness.js';

const DAY_MS = 24 * 60 * 60 * 1000;

export class SeriesRequestError extends Error {
    constructor(message, httpStatus) {
        super(message);
        this.name = 'SeriesRequestError';
        this.httpStatus = httpStatus === undefined ? null : httpStatus;
    }
}

// The series endpoint sits beside the market-data endpoint: …/api/market-data → …/api/series.
export function seriesEndpointFor(marketDataEndpoint, base) {
    return new URL('series', new URL(marketDataEndpoint, base)).toString();
}

export function isoDate(time) {
    return new Date(time).toISOString().slice(0, 10);
}

export function daysBefore(time, days) {
    return isoDate(time - days * DAY_MS);
}

// Keeps only well-formed [date, value] pairs, in ascending date order.
export function parseSeriesObservations(raw) {
    if (!Array.isArray(raw)) return [];
    const points = [];
    raw.forEach(function (pair) {
        if (!Array.isArray(pair) || !isDateOnly(pair[0])) return;
        if (typeof pair[1] !== 'number' || !Number.isFinite(pair[1])) return;
        // parseObservation rejects impossible dates such as 2026-02-30.
        const parsed = parseObservation(pair[0]);
        if (parsed) points.push({ date: pair[0], time: parsed.time, value: pair[1] });
    });
    points.sort(function (a, b) { return a.time - b.time; });
    return points.filter(function (point, index) {
        return index === 0 || point.date !== points[index - 1].date;
    });
}

// Fetches historical observations from GET /api/series?id=&from=&to=.
// Responses are kept in memory for the page's lifetime, keyed by id and range,
// so switching back and forth between ranges does not repeat requests.
export class SeriesClient {
    constructor({ endpoint, fetchImpl } = {}) {
        if (typeof endpoint !== 'string' || !endpoint.trim()) {
            throw new TypeError('A series endpoint must be configured.');
        }
        const request = fetchImpl || (typeof globalThis.fetch === 'function'
            ? globalThis.fetch.bind(globalThis)
            : null);
        if (typeof request !== 'function') throw new TypeError('A fetch implementation is required.');
        this.endpoint = endpoint;
        this.fetchImpl = request;
        this.cache = new Map();
    }

    fetchSeries(id, { from, to } = {}) {
        const key = id + '|' + (from || '') + '|' + (to || '');
        if (!this.cache.has(key)) {
            const pending = this.request(id, from, to).catch((error) => {
                this.cache.delete(key);
                throw error;
            });
            this.cache.set(key, pending);
        }
        return this.cache.get(key);
    }

    async request(id, from, to) {
        const url = new URL(this.endpoint);
        url.searchParams.set('id', id);
        if (from) url.searchParams.set('from', from);
        if (to) url.searchParams.set('to', to);

        let response;
        try {
            response = await this.fetchImpl(url.toString(), { headers: { Accept: 'application/json' } });
        } catch (error) {
            throw new SeriesRequestError('The history service could not be reached.');
        }

        let payload = null;
        try {
            payload = await response.json();
        } catch (error) {
            payload = null;
        }

        if (!response.ok || !payload || !Array.isArray(payload.observations)) {
            const message = payload && typeof payload.error === 'string'
                ? payload.error
                : 'The history request failed with HTTP ' + response.status + '.';
            throw new SeriesRequestError(message, response.status);
        }

        return {
            id: id,
            source: typeof payload.source === 'string' ? payload.source : null,
            // The citation a provider's licence requires, when it requires one (MoF data: PDL 1.0, D-037).
            attribution: typeof payload.attribution === 'string' ? payload.attribution : null,
            fetchedAt: typeof payload.fetchedAt === 'string' ? payload.fetchedAt : null,
            from: typeof payload.from === 'string' ? payload.from : from,
            to: typeof payload.to === 'string' ? payload.to : to,
            points: parseSeriesObservations(payload.observations)
        };
    }
}

// The last observation on or before a date (ISO yyyy-mm-dd), or null.
export function valueOnOrBefore(points, date) {
    for (let index = points.length - 1; index >= 0; index -= 1) {
        if (points[index].date <= date) return points[index];
    }
    return null;
}

// Shifts an ISO date back by whole calendar months or years, clamping the day
// (31 March minus one month is 28 or 29 February).
export function shiftDate(date, { months = 0, years = 0 } = {}) {
    const [year, month, day] = date.split('-').map(Number);
    const totalMonths = (year - years) * 12 + (month - 1) - months;
    const targetYear = Math.floor(totalMonths / 12);
    const targetMonth = totalMonths - targetYear * 12;
    const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
    return isoDate(Date.UTC(targetYear, targetMonth, Math.min(day, lastDay)));
}
