import { isStale, parseObservation, weekdaysAfter } from './freshness.js';

// Normalised result statuses used by the UI:
//   loading  - request in flight
//   success  - valid, fresh observation
//   stale    - valid observation older than the indicator's freshness rule
//   missing  - no observation (reason: 'not-connected' or 'no-observations')
//   error    - the provider or response failed for this indicator

const UNITS = new Set(['percent', 'basis-points', 'fx-rate', 'index', 'usd-per-barrel', 'usd-per-ounce']);

function baseResult(indicator, status) {
    return {
        id: indicator.id,
        status: status,
        value: null,
        source: null,
        asOf: null,
        fetchedAt: null,
        previousValue: null,
        previousAsOf: null,
        change: null,
        changePercent: null,
        changeBasisPoints: null,
        meta: indicator
    };
}

// Display metadata: the API record is authoritative where it supplies valid
// values; the local indicator configuration is the fallback.
export function resolveMeta(indicator, record) {
    const meta = Object.assign({}, indicator);
    if (!record) return meta;
    if (typeof record.name === 'string' && record.name.trim()) meta.name = record.name;
    if (typeof record.unit === 'string' && UNITS.has(record.unit)) meta.unit = record.unit;
    if (Number.isInteger(record.decimals) && record.decimals >= 0 && record.decimals <= 6) meta.decimals = record.decimals;
    if (typeof record.frequency === 'string') meta.frequency = record.frequency;
    if (Number.isInteger(record.maxWeekdaysAfterObservation) && record.maxWeekdaysAfterObservation >= 0) {
        meta.maxWeekdaysAfterObservation = record.maxWeekdaysAfterObservation;
    }
    if (typeof record.message === 'string' && record.message.trim()) meta.message = record.message;
    return meta;
}

function errorResult(indicator, record, message) {
    return Object.assign(baseResult(indicator, 'error'), {
        source: record && typeof record.source === 'string' ? record.source : null,
        fetchedAt: record ? validTimestamp(record.fetchedAt) : null,
        error: message
    });
}

function validTimestamp(value) {
    const parsed = parseObservation(value);
    return parsed && !parsed.dateOnly ? value : null;
}

function validDate(value) {
    return parseObservation(value) ? value : null;
}

function finiteOrNull(value) {
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function normalizeIndicator(indicator, record, now) {
    if (!record) {
        return Object.assign(baseResult(indicator, 'missing'), { reason: 'no-observations' });
    }

    if (record.status === 'error') {
        return errorResult(
            indicator,
            record,
            typeof record.error === 'string' ? record.error : 'The provider could not return this indicator.'
        );
    }

    if (record.status === 'missing' || ((record.status === undefined) && (record.value === null || record.value === undefined))) {
        const hasSource = typeof record.source === 'string' && record.source.trim() !== '';
        return Object.assign(baseResult(indicator, 'missing'), {
            meta: resolveMeta(indicator, record),
            source: hasSource ? record.source : null,
            fetchedAt: validTimestamp(record.fetchedAt),
            // The API returns source: null for indicators whose provider is not integrated yet.
            reason: hasSource ? 'no-observations' : 'not-connected'
        });
    }

    if (record.status !== undefined && record.status !== 'ok' && record.status !== 'success' && record.status !== 'stale') {
        return errorResult(indicator, record, 'The provider returned an unsupported indicator status.');
    }

    const asOf = validDate(record.asOf);
    if (!Number.isFinite(record.value) || !asOf || typeof record.source !== 'string' || !record.source.trim()) {
        return errorResult(indicator, record, 'The provider response is missing a valid value, source, or observation date.');
    }

    const meta = resolveMeta(indicator, record);
    const previousAsOf = validDate(record.previousAsOf);
    const hasPrevious = Boolean(previousAsOf) && previousAsOf < asOf;
    const stale = record.status === 'stale'
        || isStale(asOf, { maxWeekdaysAfterObservation: meta.maxWeekdaysAfterObservation }, now);

    const observation = parseObservation(asOf);

    return {
        id: indicator.id,
        status: stale ? 'stale' : 'success',
        value: record.value,
        source: record.source,
        asOf: asOf,
        // Weekdays since the observation date, so labels can say how old a value is.
        weekdaysOld: observation && Number.isFinite(now) ? weekdaysAfter(observation.time, now) : null,
        fetchedAt: validTimestamp(record.fetchedAt),
        previousValue: hasPrevious ? finiteOrNull(record.previousValue) : null,
        previousAsOf: hasPrevious ? previousAsOf : null,
        change: hasPrevious ? finiteOrNull(record.change) : null,
        changePercent: hasPrevious ? finiteOrNull(record.changePercent) : null,
        changeBasisPoints: hasPrevious ? finiteOrNull(record.changeBasisPoints) : null,
        meta: meta
    };
}

export function createLoadingResults(indicators) {
    return indicators.map(function (indicator) {
        return baseResult(indicator, 'loading');
    });
}

export function createFailedResults(indicators, message) {
    return indicators.map(function (indicator) {
        return errorResult(indicator, null, message);
    });
}

export class MarketDataRequestError extends Error {
    constructor(message, httpStatus) {
        super(message);
        this.name = 'MarketDataRequestError';
        this.httpStatus = httpStatus === undefined ? null : httpStatus;
    }
}

export class MarketDataClient {
    constructor({ endpoint, fetchImpl } = {}) {
        if (typeof endpoint !== 'string' || !endpoint.trim()) {
            throw new TypeError('A market data endpoint must be configured.');
        }
        const request = fetchImpl || (typeof globalThis.fetch === 'function'
            ? globalThis.fetch.bind(globalThis)
            : null);
        if (typeof request !== 'function') {
            throw new TypeError('A fetch implementation is required.');
        }

        this.endpoint = endpoint;
        this.fetchImpl = request;
    }

    // Resolves to one normalised result per requested indicator, in order.
    // Rejects with MarketDataRequestError only when the response as a whole is
    // unusable (network failure, no indicators array, malformed JSON).
    // A provider error for some indicators (HTTP 502/503 with an indicators array)
    // still resolves, so valid indicators are never hidden by a failing one.
    async fetchIndicators(indicators, { signal, now = Date.now() } = {}) {
        const base = globalThis.location && globalThis.location.href ? globalThis.location.href : undefined;
        const url = new URL(this.endpoint, base);
        url.searchParams.set('ids', indicators.map(function (indicator) {
            return indicator.id;
        }).join(','));

        let response;
        try {
            response = await this.fetchImpl(url.toString(), {
                headers: { Accept: 'application/json' },
                signal: signal
            });
        } catch (error) {
            if (error && error.name === 'AbortError') throw error;
            throw new MarketDataRequestError('The market data service could not be reached.');
        }

        let payload = null;
        try {
            payload = await response.json();
        } catch (error) {
            payload = null;
        }

        if (!payload || !Array.isArray(payload.indicators)) {
            throw new MarketDataRequestError(
                response.ok
                    ? 'The market data response did not contain an indicators array.'
                    : 'The market data request failed with HTTP ' + response.status + '.',
                response.status
            );
        }

        const recordsById = new Map();
        const duplicateIds = new Set();
        payload.indicators.forEach(function (record) {
            if (!record || typeof record.id !== 'string') {
                console.warn('Ignoring a market data record without an ID.');
                return;
            }
            if (recordsById.has(record.id)) {
                duplicateIds.add(record.id);
                return;
            }
            recordsById.set(record.id, record);
        });

        return indicators.map(function (indicator) {
            if (duplicateIds.has(indicator.id)) {
                return errorResult(indicator, null, 'The market data response contained duplicate records for this indicator.');
            }
            return normalizeIndicator(indicator, recordsById.get(indicator.id), now);
        });
    }
}
