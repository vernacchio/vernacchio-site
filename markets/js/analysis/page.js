// The Analysis page: compare up to four series (ROADMAP.md M3.1; DECISIONS.md D-021, D-022).
import { resolveEndpoint } from '../dashboard.js';
import { isoDate, SeriesClient, seriesEndpointFor } from '../data/seriesClient.js';
import { getIndicator } from '../indicators.js';
import { MULTI_COLORS, MULTI_DASHES, observeWidth, renderMultiSeriesChart, renderTimeSeriesChart } from '../ui/charts.js';
import { clear, h } from '../ui/dom.js';
import { formatObservationDate, formatRetrievedAt, formatValue } from '../ui/format.js';
import { prepareComparison, toCsv } from './prepare.js';
import { analysableIndicators, MAX_SERIES, parseState, PERIODS, rangeFor, serializeState } from './state.js';

const FREQUENCY_TEXT = Object.freeze({
    daily: 'daily observations',
    weekly: 'weekly: the last observation in each Monday-to-Sunday week, labelled by its Friday',
    monthly: 'monthly: the last observation in each calendar month, labelled by its last day'
});

function swatch(index) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'chart-legend__swatch');
    svg.setAttribute('viewBox', '0 0 24 8');
    svg.setAttribute('aria-hidden', 'true');
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    [['x1', 0], ['x2', 24], ['y1', 4], ['y2', 4], ['stroke-width', 2]].forEach(function (pair) { line.setAttribute(pair[0], String(pair[1])); });
    line.setAttribute('stroke', MULTI_COLORS[index % MULTI_COLORS.length]);
    if (MULTI_DASHES[index]) line.setAttribute('stroke-dasharray', MULTI_DASHES[index]);
    svg.appendChild(line);
    return svg;
}

// "Sample: 6 Dec 2021 – 5 Dec 2026 · weekly … · N = 261 common periods (260 changes) · …"
export function describeSample(prepared) {
    const sample = prepared.sample;
    if (!sample.n) return 'No period has an observation for every selected series.';
    const parts = [
        'Sample: ' + formatObservationDate(sample.firstPeriod) + ' – ' + formatObservationDate(sample.lastPeriod),
        FREQUENCY_TEXT[prepared.frequency.id],
        'N = ' + sample.n + ' common ' + prepared.frequency.noun + (sample.n === 1 ? '' : 's')
            + (prepared.display === 'changes' ? ' (' + sample.changes + ' changes)' : '')
    ];
    const dropped = prepared.columns.map(function (column, index) {
        return sample.dropped[index] ? column.indicator.shortName + ' ' + sample.dropped[index] : '';
    }).filter(Boolean);
    parts.push(dropped.length
        ? 'periods dropped because another series had no observation: ' + dropped.join(', ')
        : 'no periods dropped by alignment');
    parts.push(prepared.display === 'changes'
        ? 'shown as changes between consecutive periods: basis points for yields and spreads, percentage returns for prices'
        : 'shown as levels');
    return parts.join(' · ') + '.';
}

export function startAnalysisPage(root = document, location = globalThis.location, { fetchImpl, now = Date.now, history = globalThis.history } = {}) {
    const today = isoDate(now());
    const parsed = parseState(location.search, today);
    let state = parsed.state;
    const notice = root.querySelector('[data-analysis-notice]');
    const controls = root.querySelector('[data-analysis-controls]');
    const output = root.querySelector('[data-analysis-output]');
    const endpoint = resolveEndpoint(root, location);
    const client = endpoint ? new SeriesClient({ endpoint: seriesEndpointFor(endpoint, location.href), fetchImpl: fetchImpl }) : null;
    let request = 0;
    // Resize observers of the charts currently shown; disconnected before each redraw.
    let observers = [];

    notice.textContent = parsed.notices.join(' ');
    notice.hidden = !parsed.notices.length;

    // Controls
    const selects = [];
    for (let index = 0; index < MAX_SERIES; index += 1) {
        const select = h('select', { id: 'analysis-series-' + index, dataset: { seriesSlot: String(index) } }, [
            index === 0 ? null : h('option', { value: '', text: '— none —' })
        ].concat(analysableIndicators().map(function (indicator) {
            return h('option', { value: indicator.id, text: indicator.shortName + ' · ' + indicator.name });
        })));
        select.addEventListener('change', function () {
            const chosen = selects.map(function (item) { return item.value; }).filter(Boolean);
            update({ series: chosen.filter(function (id, position) { return chosen.indexOf(id) === position; }) });
        });
        selects.push(select);
    }
    const periodButtons = PERIODS.map(function (period) {
        const button = h('button', { type: 'button', className: 'range__button', dataset: { period: period.id }, text: period.label });
        button.addEventListener('click', function () { update({ period: period.id, from: null, to: null }); });
        return button;
    });
    const fromInput = h('input', { type: 'date', id: 'analysis-from', min: '1990-01-01', max: today, dataset: { from: '' } });
    const toInput = h('input', { type: 'date', id: 'analysis-to', min: '1990-01-01', max: today, dataset: { to: '' } });
    const applyDates = function () {
        if (fromInput.value && toInput.value && fromInput.value < toInput.value) {
            update({ period: 'custom', from: fromInput.value, to: toInput.value });
        }
    };
    fromInput.addEventListener('change', applyDates);
    toInput.addEventListener('change', applyDates);
    const radios = function (name, options, current, key) {
        return options.map(function (option) {
            const input = h('input', { type: 'radio', name: name, value: option.value, dataset: { [key]: option.value } });
            input.checked = option.value === current;
            input.addEventListener('change', function () { if (input.checked) update({ [key]: option.value }); });
            return h('label', { className: 'analysis__choice' }, [input, h('span', { text: option.label })]);
        });
    };

    clear(controls);
    controls.appendChild(h('fieldset', { className: 'analysis__group' }, [
        h('legend', { text: 'Series (up to ' + MAX_SERIES + ')' }),
        h('div', { className: 'analysis__series' }, selects.map(function (select, index) {
            return h('label', { className: 'analysis__select', for: select.id }, [
                swatch(index),
                h('span', { className: 'visually-hidden', text: 'Series ' + (index + 1) }),
                select
            ]);
        }))
    ]));
    controls.appendChild(h('fieldset', { className: 'analysis__group' }, [
        h('legend', { text: 'Period' }),
        h('div', { className: 'analysis__period' }, periodButtons.concat([
            h('label', { className: 'analysis__date', for: 'analysis-from' }, [h('span', { text: 'From' }), fromInput]),
            h('label', { className: 'analysis__date', for: 'analysis-to' }, [h('span', { text: 'To' }), toInput])
        ]))
    ]));
    controls.appendChild(h('fieldset', { className: 'analysis__group' }, [
        h('legend', { text: 'Frequency' }),
        h('div', { className: 'analysis__choices' }, radios('frequency', [
            { value: 'daily', label: 'Daily' }, { value: 'weekly', label: 'Weekly' }, { value: 'monthly', label: 'Monthly' }
        ], state.frequency, 'frequency'))
    ]));
    controls.appendChild(h('fieldset', { className: 'analysis__group' }, [
        h('legend', { text: 'Show' }),
        h('div', { className: 'analysis__choices' }, radios('display', [
            { value: 'levels', label: 'Levels' }, { value: 'changes', label: 'Changes' }
        ], state.display, 'display'))
    ]));

    function syncControls() {
        selects.forEach(function (select, index) { select.value = state.series[index] || ''; });
        periodButtons.forEach(function (button) { button.setAttribute('aria-pressed', String(button.dataset.period === state.period)); });
        const range = rangeFor(state, today);
        fromInput.value = range.from;
        toInput.value = range.to;
        controls.querySelectorAll('input[type="radio"]').forEach(function (input) {
            input.checked = input.value === state[input.name];
        });
    }

    function update(changes) {
        state = Object.assign({}, state, changes);
        if (!state.series.length) state.series = parsed.state.series.slice(0, 1);
        if (history && history.replaceState) history.replaceState(null, '', serializeState(state));
        notice.hidden = true;
        syncControls();
        load();
    }

    async function load() {
        const current = ++request;
        observers.forEach(function (disconnect) { disconnect(); });
        observers = [];
        clear(output);
        if (!client) {
            output.appendChild(h('p', { className: 'analysis__message', text: 'The data service is not configured.' }));
            return;
        }
        output.appendChild(h('p', { className: 'analysis__message', text: 'Loading history…' }));
        const range = rangeFor(state, today);
        const results = await Promise.allSettled(state.series.map(function (id) {
            return client.fetchSeries(id, { from: range.from, to: range.to });
        }));
        if (current !== request) return;
        clear(output);

        const failed = [];
        const series = [];
        results.forEach(function (result, index) {
            const indicator = getIndicator(state.series[index]);
            if (result.status === 'fulfilled' && result.value.points.length) {
                series.push({ indicator: indicator, points: result.value.points, source: result.value.source, fetchedAt: result.value.fetchedAt });
            } else {
                failed.push(indicator.shortName);
            }
        });
        if (failed.length) {
            output.appendChild(h('p', { className: 'analysis__message analysis__message--error', role: 'status', text:
                'Could not load: ' + failed.join(', ') + '. ' + (series.length ? 'The comparison below uses the remaining series.' : 'Please try again later.') }));
        }
        if (!series.length) return;

        const prepared = prepareComparison(series, { frequency: state.frequency, display: state.display });
        output.appendChild(h('p', { className: 'analysis__sample', dataset: { analysisSample: '' }, text: describeSample(prepared) }));
        output.appendChild(h('ul', { className: 'chart-legend analysis__legend' }, prepared.columns.map(function (column) {
            const index = state.series.indexOf(column.indicator.id);
            return h('li', null, [
                swatch(index),
                h('span', { text: column.indicator.name }),
                h('span', { className: 'chart-legend__date', text: [column.source, column.fetchedAt ? 'retrieved ' + formatRetrievedAt(column.fetchedAt) : ''].filter(Boolean).join(', ') })
            ]);
        })));

        if (!prepared.enough) {
            output.appendChild(h('p', { className: 'analysis__message', text: 'Too few common observations to chart. Try a longer period or a higher frequency.' }));
            return;
        }

        const grid = h('div', { className: 'analysis__charts' + (prepared.charts.length > 1 ? ' analysis__charts--multiple' : '') });
        output.appendChild(grid);
        prepared.charts.forEach(function (chart) {
            const container = h('div', { className: 'chart' });
            grid.appendChild(h('figure', { className: 'analysis__chart' }, [
                h('figcaption', { className: 'detail-chart__title', text: chart.title }),
                container
            ]));
            const render = chart.type === 'rebased'
                ? function () {
                    renderMultiSeriesChart(container, {
                        keys: chart.keys,
                        lines: chart.lines.map(function (line) { return { label: line.indicator.shortName, values: line.values }; }),
                        meta: { unit: 'index', decimals: 1 },
                        summary: chart.title + ': ' + chart.lines.map(function (line) {
                            return line.indicator.shortName + ' ' + formatValue({ unit: 'index', decimals: 1 }, line.values[line.values.length - 1]);
                        }).join(', ') + ' at the last period'
                    });
                }
                : function () { renderTimeSeriesChart(container, { points: chart.points, meta: chart.meta }); };
            render();
            observers.push(observeWidth(container, render));
        });

        // The aligned data, inspectable and downloadable.
        const csv = toCsv(prepared);
        const download = h('a', {
            className: 'analysis__download',
            href: 'data:text/csv;charset=utf-8,' + encodeURIComponent(csv),
            download: 'vernacchio-analysis-' + state.series.join('-') + '-' + state.frequency + '.csv',
            text: 'Download the aligned data (CSV)'
        });
        const tableRows = prepared.keys.map(function (key, row) {
            return h('tr', null, [h('th', { scope: 'row', text: key })].concat(prepared.columns.map(function (column) {
                const value = prepared.display === 'changes'
                    ? (row === 0 ? '—' : column.changes[row - 1].toFixed(column.changeUnit === 'bp' ? 1 : 3))
                    : formatValue(column.indicator, column.levels[row]);
                return h('td', { className: 'num', title: 'observed ' + column.dates[row], text: value });
            })));
        });
        output.appendChild(h('details', { className: 'analysis__data' }, [
            h('summary', { text: 'Inspect the data (' + prepared.sample.n + ' rows)' }),
            h('p', { className: 'analysis__note', text: prepared.display === 'changes'
                ? 'Changes between consecutive periods: basis points for yields and spreads, per cent for prices. Hover a cell for the date actually observed.'
                : 'Levels in each series’ own unit. Hover a cell for the date actually observed.' }),
            h('div', { className: 'analysis__table-wrap' }, [
                h('table', { className: 'analysis__table' }, [
                    h('thead', null, [h('tr', null, [h('th', { scope: 'col', text: 'Period' })].concat(prepared.columns.map(function (column) {
                        return h('th', { scope: 'col', className: 'num', text: column.indicator.shortName + (prepared.display === 'changes' ? ' (' + column.changeUnit + ')' : '') });
                    })))]),
                    h('tbody', null, tableRows)
                ])
            ]),
            download
        ]));
    }

    syncControls();
    if (history && history.replaceState) history.replaceState(null, '', serializeState(state) + (location.hash || ''));
    return load();
}
