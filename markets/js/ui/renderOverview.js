import { ASSET_CLASSES, getIndicator } from '../indicators.js';
import { h, clear } from './dom.js';
import {
    describeMove,
    describeStaleness,
    DIRECTION_MARKS,
    formatObservationDate,
    formatValue
} from './format.js';

const HAS_VALUE = new Set(['success', 'stale']);

function joinParts(parts) {
    return parts.filter(Boolean).join(' · ');
}

export function hasValue(result) {
    return Boolean(result) && HAS_VALUE.has(result.status);
}

// Short state text shown where a value or change would be.
export function describeState(result) {
    switch (result.status) {
        case 'loading':
            return 'Loading…';
        case 'stale':
            return 'Stale';
        case 'missing':
            return result.reason === 'not-connected' ? 'Not connected' : 'No data';
        case 'error':
            return 'Unavailable';
        default:
            return '';
    }
}

// The move since the previous observation, or null.
export function moveFor(result) {
    if (!hasValue(result)) return null;
    return describeMove(result.meta, result);
}

// Full sentence for screen readers and the native tooltip.
export function describeQuote(result) {
    const meta = result.meta;
    if (!hasValue(result)) {
        const reason = result.status === 'missing' && result.reason === 'not-connected'
            ? 'no free data source is connected yet'
            : describeState(result).toLowerCase();
        return meta.name + ': ' + reason + '.';
    }
    const move = moveFor(result);
    return joinParts([
        meta.name + ' ' + formatValue(meta, result.value),
        move ? move.spoken + ' since ' + formatObservationDate(result.previousAsOf) : '',
        'observed ' + formatObservationDate(result.asOf),
        describeStaleness(result)
    ]) + '.';
}

// Fills a quote element: [data-quote-value], [data-quote-change], optional [data-quote-date].
export function renderQuote(element, result) {
    const valueElement = element.querySelector('[data-quote-value]');
    const changeElement = element.querySelector('[data-quote-change]');
    const dateElement = element.querySelector('[data-quote-date]');
    const showValue = hasValue(result);
    const move = moveFor(result);

    if (valueElement) valueElement.textContent = showValue ? formatValue(result.meta, result.value) : '—';

    if (changeElement) {
        clear(changeElement);
        if (move) {
            changeElement.dataset.direction = move.direction;
            changeElement.appendChild(h('span', { className: 'quote__mark', 'aria-hidden': 'true', text: DIRECTION_MARKS[move.direction] }));
            changeElement.appendChild(document.createTextNode(move.text));
        } else {
            changeElement.dataset.direction = 'none';
            changeElement.textContent = showValue ? 'No prior value' : describeState(result);
        }
    }

    if (dateElement) {
        dateElement.textContent = showValue
            ? joinParts([formatObservationDate(result.asOf), describeStaleness(result)])
            : '';
    }

    const description = describeQuote(result);
    element.setAttribute('title', description);
    if (element.matches('a, button')) element.setAttribute('aria-label', description);
    element.dataset.status = result.status;
}

function quoteLink(assetClass, id) {
    const indicator = getIndicator(id);
    return h('li', null, [
        h('a', {
            className: 'quote',
            href: '#' + assetClass.id + (indicator.connected ? '/' + id : ''),
            dataset: { indicator: id, status: 'loading' }
        }, [
            h('span', { className: 'quote__name', text: indicator.shortName }),
            h('span', { className: 'quote__value', dataset: { quoteValue: '' }, text: '—' }),
            h('span', { className: 'quote__change', dataset: { quoteChange: '', direction: 'none' }, text: 'Loading…' }),
            // Series published on their own schedule show their own observation date.
            assetClass.publication ? h('span', { className: 'quote__date', dataset: { quoteDate: '' } }) : null
        ])
    ]);
}

// Builds the overview: one compact group of quotes per asset class.
export function buildOverview(container, classes = ASSET_CLASSES) {
    clear(container);
    classes.forEach(function (assetClass) {
        const headingId = 'snapshot-' + assetClass.id;
        container.appendChild(h('section', { className: 'snapshot', 'aria-labelledby': headingId, dataset: { assetClass: assetClass.id } }, [
            h('div', { className: 'snapshot__head' }, [
                h('h2', { className: 'snapshot__title', id: headingId, text: assetClass.label }),
                h('a', { className: 'snapshot__more', href: '#' + assetClass.id }, [
                    'Details',
                    h('span', { className: 'visually-hidden', text: ' on ' + assetClass.title }),
                    h('span', { 'aria-hidden': 'true', text: ' →' })
                ])
            ]),
            h('ul', { className: 'snapshot__list' }, assetClass.snapshot.map(function (id) {
                return quoteLink(assetClass, id);
            })),
            h('p', { className: 'snapshot__asof', dataset: { snapshotAsof: '' } }),
            assetClass.publication ? h('p', { className: 'snapshot__publication', text: assetClass.publication.short }) : null
        ]));
    });
}

// "Observed 7 Dec 2026" or "Observed 1 Dec – 7 Dec 2026" across a group's results.
export function describeObservedRange(results) {
    const dates = results.filter(hasValue).map(function (result) { return result.asOf; }).sort();
    if (!dates.length) return '';
    const first = formatObservationDate(dates[0]);
    const last = formatObservationDate(dates[dates.length - 1]);
    return 'Observed ' + (first === last ? last : first + ' – ' + last);
}

export function renderOverview(resultsById, root = document) {
    root.querySelectorAll('.quote[data-indicator]').forEach(function (element) {
        const result = resultsById.get(element.dataset.indicator);
        if (result) renderQuote(element, result);
    });
    root.querySelectorAll('.snapshot').forEach(function (group) {
        const asOf = group.querySelector('[data-snapshot-asof]');
        if (!asOf) return;
        const results = Array.from(group.querySelectorAll('.quote[data-indicator]')).map(function (element) {
            return resultsById.get(element.dataset.indicator);
        }).filter(Boolean);
        // Groups whose quotes carry their own dates do not repeat them as a range.
        asOf.textContent = group.querySelector('[data-quote-date]') ? '' : describeObservedRange(results);
    });
}

// Summarises the overall data-feed state for the status indicator.
// Indicators with no connected source are not counted as failures.
// requestFailed: the whole request failed (no usable response).
export function summarizeFeed(results, { requestFailed = false } = {}) {
    const count = function (status) {
        return results.filter(function (result) { return result.status === status; }).length;
    };
    const notConnected = results.filter(function (result) {
        return result.status === 'missing' && result.reason === 'not-connected';
    }).length;
    const total = results.length - notConnected;
    const stale = count('stale');
    const available = count('success') + stale;
    const unavailable = total - available;

    if (count('loading') > 0) return { state: 'loading', text: 'Connecting to data feed…' };
    if (requestFailed) return { state: 'error', text: 'Data feed unavailable' };
    if (available === 0) {
        return total > 0
            ? { state: 'error', text: 'Data feed connected · no data available' }
            : { state: 'partial', text: 'Data feed connected · no indicators available yet' };
    }

    const details = [];
    if (stale > 0) details.push(stale + ' stale');
    if (unavailable > 0) details.push(unavailable + ' unavailable');
    return {
        state: stale > 0 || unavailable > 0 ? 'degraded' : 'ok',
        text: joinParts(['Data feed connected', available + ' of ' + total + ' series'].concat(details))
    };
}

export function renderFeedStatus(summary, root = document) {
    const status = root.querySelector('[data-feed-status]');
    if (status) {
        status.dataset.state = summary.state;
        const text = status.querySelector('[data-feed-status-text]');
        if (text) text.textContent = summary.text;
    }

    const notice = root.querySelector('[data-overview-notice]');
    if (notice) {
        notice.textContent = summary.state === 'error'
            ? 'Market data could not be loaded. Please try again later.'
            : notice.dataset.defaultText || notice.textContent;
    }
}
