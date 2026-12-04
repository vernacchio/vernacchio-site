import { INDICATORS } from '../indicators.js';

function formatValue(indicator, value) {
    if (!Number.isFinite(value)) return '—';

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

function updateValue(element, value) {
    const textNode = Array.from(element.childNodes).find(function (node) {
        return node.nodeType === Node.TEXT_NODE;
    });

    if (textNode) {
        textNode.nodeValue = value;
    } else {
        element.insertBefore(document.createTextNode(value), element.firstChild);
    }
}

function formatTimestamp(asOf) {
    const date = new Date(asOf);
    return new Intl.DateTimeFormat('en-GB', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'UTC'
    }).format(date) + ' UTC';
}

function resultDescription(result, indicator) {
    if (result.status === 'loading') return 'Loading market data…';
    if (result.status === 'missing') return 'No data available';
    if (result.status === 'error') return 'Market data unavailable';

    const source = result.source || indicator.source;
    const timestamp = result.asOf ? ' · as of ' + formatTimestamp(result.asOf) : '';
    return (result.status === 'stale' ? 'Stale · ' : '') + source + timestamp;
}

export function renderOverview(results, indicators = INDICATORS) {
    const resultsById = new Map(results.map(function (result) {
        return [result.id, result];
    }));

    indicators.forEach(function (indicator) {
        const card = Array.from(document.querySelectorAll('.market-card')).find(function (candidate) {
            const symbol = candidate.querySelector('.market-card__symbol');
            return symbol && symbol.textContent.trim() === indicator.symbol;
        });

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

        const result = resultsById.get(indicator.id) || {
            id: indicator.id,
            status: 'missing',
            value: null,
            source: null,
            asOf: null
        };
        const hasValue = result.status === 'success' || result.status === 'stale';
        updateValue(valueElement, hasValue ? formatValue(indicator, result.value) : '—');
        valueElement.setAttribute('aria-label', indicator.name + ': ' + (hasValue ? formatValue(indicator, result.value) : result.status));
        noteElement.textContent = resultDescription(result, indicator);
        card.dataset.status = result.status;
    });
}
