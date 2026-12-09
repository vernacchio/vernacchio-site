import { INDICATORS } from '../indicators.js';
import {
    formatBasisPoints,
    formatFrequency,
    formatObservationDate,
    formatRetrievedAt,
    formatValue
} from './format.js';

const HAS_VALUE = new Set(['success', 'stale']);

function findCard(root, indicator) {
    const byId = root.querySelector('.market-card[data-indicator="' + indicator.id + '"]');
    if (byId) return byId;
    return Array.from(root.querySelectorAll('.market-card')).find(function (candidate) {
        const symbol = candidate.querySelector('.market-card__symbol');
        return symbol && symbol.textContent.trim() === indicator.symbol;
    }) || null;
}

// Replaces the value's leading text node while keeping unit elements such as <span>%</span>.
function setValueText(element, text) {
    const textNode = Array.from(element.childNodes).find(function (node) {
        return node.nodeType === 3;
    });
    if (textNode) {
        textNode.nodeValue = text;
    } else {
        element.insertBefore(element.ownerDocument.createTextNode(text), element.firstChild);
    }
}

function setOptionalText(element, text) {
    if (!element) return;
    element.textContent = text;
    element.hidden = !text;
}

function joinParts(parts) {
    return parts.filter(Boolean).join(' · ');
}

export function describeNote(result, indicator) {
    switch (result.status) {
        case 'loading':
            return 'Loading market data…';
        case 'success':
            return joinParts([result.source, formatFrequency(indicator.frequency)]);
        case 'stale':
            return joinParts(['Stale', result.source, 'no newer observation available']);
        case 'missing':
            return result.reason === 'not-connected'
                ? 'Data source not yet connected'
                : joinParts(['No observations available', result.source]);
        default:
            return 'Data temporarily unavailable';
    }
}

export function describeChange(result, indicator) {
    if (!HAS_VALUE.has(result.status) || !indicator.change) return '';
    if (indicator.change.display === 'basis-points' && result.changeBasisPoints !== null && result.previousAsOf) {
        return formatBasisPoints(result.changeBasisPoints) + ' vs ' + formatObservationDate(result.previousAsOf);
    }
    return '';
}

function valueLabel(indicator, result) {
    if (!HAS_VALUE.has(result.status)) {
        return indicator.name + ': ' + describeNote(result, indicator);
    }
    const unit = indicator.unit === 'percent' ? '%' : '';
    return indicator.name + ': ' + formatValue(indicator, result.value) + unit
        + (result.status === 'stale' ? ' (stale)' : '');
}

export function renderOverview(results, indicators = INDICATORS, root = document) {
    const resultsById = new Map(results.map(function (result) {
        return [result.id, result];
    }));

    indicators.forEach(function (indicator) {
        const card = findCard(root, indicator);
        if (!card) {
            console.warn('No market overview card found for indicator "' + indicator.id + '".');
            return;
        }

        const valueElement = card.querySelector('.market-card__value');
        const noteElement = card.querySelector('.market-card__note');
        if (!valueElement || !noteElement) {
            console.warn('Market overview card "' + indicator.id + '" is missing its value or note element.');
            return;
        }

        const result = resultsById.get(indicator.id)
            || { id: indicator.id, status: 'missing', reason: 'no-observations', value: null, source: null };
        const hasValue = HAS_VALUE.has(result.status);

        setValueText(valueElement, hasValue ? formatValue(indicator, result.value) : '—');
        // Unit marks (for example the "%" span) only make sense next to a number.
        Array.from(valueElement.children).forEach(function (unit) {
            unit.hidden = !hasValue;
        });
        valueElement.setAttribute('aria-label', valueLabel(indicator, result));
        noteElement.textContent = describeNote(result, indicator);
        setOptionalText(card.querySelector('[data-card-change]'), describeChange(result, indicator));

        const meta = card.querySelector('[data-card-meta]');
        if (meta) {
            const observed = hasValue ? formatObservationDate(result.asOf) : '';
            const retrieved = hasValue ? formatRetrievedAt(result.fetchedAt) : '';
            const observedElement = meta.querySelector('[data-card-observed]');
            const retrievedElement = meta.querySelector('[data-card-retrieved]');
            if (observedElement) {
                observedElement.textContent = observed;
                observedElement.parentElement.hidden = !observed;
            }
            if (retrievedElement) {
                retrievedElement.textContent = retrieved;
                retrievedElement.parentElement.hidden = !retrieved;
            }
            meta.hidden = !observed && !retrieved;
        }

        card.dataset.status = result.status;
    });
}

// Summarises the overall data-feed state for the status indicator.
// requestFailed: the whole request failed (no usable response).
export function summarizeFeed(results, { requestFailed = false } = {}) {
    const total = results.length;
    const count = function (status) {
        return results.filter(function (result) { return result.status === status; }).length;
    };
    const loading = count('loading');
    const stale = count('stale');
    const available = count('success') + stale;
    const unavailable = count('error');

    if (loading > 0) {
        return { state: 'loading', text: 'Connecting to data feed…' };
    }
    if (requestFailed) {
        return { state: 'error', text: 'Data feed unavailable' };
    }
    if (available === 0) {
        return unavailable > 0
            ? { state: 'error', text: 'Data feed connected · no data available' }
            : { state: 'partial', text: 'Data feed connected · no indicators available yet' };
    }

    const details = [];
    if (stale > 0) details.push(stale + ' stale');
    if (unavailable > 0) details.push(unavailable + ' unavailable');
    return {
        state: stale > 0 || unavailable > 0 ? 'degraded' : 'ok',
        text: joinParts(['Data feed connected', available + ' of ' + total + ' indicators'].concat(details))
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
