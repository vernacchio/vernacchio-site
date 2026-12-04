function missingResult(indicator) {
    return {
        id: indicator.id,
        status: 'missing',
        value: null,
        source: null,
        asOf: null
    };
}

function normalizeIndicator(indicator, record, now) {
    if (!record) {
        return missingResult(indicator);
    }

    if (record.status === 'error') {
        return {
            id: indicator.id,
            status: 'error',
            value: null,
            source: record.source || null,
            asOf: record.asOf || null,
            error: typeof record.error === 'string' ? record.error : 'The provider could not return this indicator.'
        };
    }

    if (record.status === 'missing' || record.value === null || record.value === undefined) {
        return missingResult(indicator);
    }

    if (record.status && record.status !== 'ok' && record.status !== 'success' && record.status !== 'stale') {
        return {
            id: indicator.id,
            status: 'error',
            value: null,
            source: record.source || null,
            asOf: record.asOf || null,
            error: 'The provider returned an unsupported indicator status.'
        };
    }

    const asOfTime = typeof record.asOf === 'string' ? Date.parse(record.asOf) : NaN;
    if (!Number.isFinite(record.value) || !Number.isFinite(asOfTime) || typeof record.source !== 'string' || !record.source.trim()) {
        return {
            id: indicator.id,
            status: 'error',
            value: null,
            source: record.source || null,
            asOf: record.asOf || null,
            error: 'The provider response is missing a valid value, source, or timestamp.'
        };
    }

    const isPastMaxAge = Number.isFinite(indicator.maxAgeMs)
        && indicator.maxAgeMs > 0
        && now - asOfTime > indicator.maxAgeMs;

    return {
        id: indicator.id,
        status: record.status === 'stale' || isPastMaxAge ? 'stale' : 'success',
        value: record.value,
        source: record.source,
        asOf: record.asOf
    };
}

export function createLoadingResults(indicators) {
    return indicators.map(function (indicator) {
        return {
            id: indicator.id,
            status: 'loading',
            value: null,
            source: null,
            asOf: null
        };
    });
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

    async fetchIndicators(indicators, { signal } = {}) {
        // Expected response: { indicators: [{ id, value, source, asOf, status?, error? }] }.
        const url = new URL(this.endpoint, window.location.href);
        url.searchParams.set('ids', indicators.map(function (indicator) {
            return indicator.id;
        }).join(','));

        const response = await this.fetchImpl(url.toString(), {
            headers: { Accept: 'application/json' },
            signal
        });

        if (!response.ok) {
            throw new Error('Market data request failed with HTTP ' + response.status + '.');
        }

        const payload = await response.json();
        if (!payload || !Array.isArray(payload.indicators)) {
            throw new TypeError('Market data response must contain an indicators array.');
        }

        const recordsById = new Map();
        payload.indicators.forEach(function (record) {
            if (!record || typeof record.id !== 'string') {
                throw new TypeError('Market data response contains an indicator without an ID.');
            }
            if (recordsById.has(record.id)) {
                throw new TypeError('Market data response contains a duplicate indicator ID: ' + record.id);
            }
            recordsById.set(record.id, record);
        });

        const now = Date.now();
        return indicators.map(function (indicator) {
            return normalizeIndicator(indicator, recordsById.get(indicator.id), now);
        });
    }
}
