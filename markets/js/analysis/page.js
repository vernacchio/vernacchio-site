// The Analysis page: compare up to four series, correlate their changes and regress
// one on another (ROADMAP.md M3.1 to M3.3; DECISIONS.md D-021, D-022).
import { resolveEndpoint } from '../dashboard.js';
import { isoDate, SeriesClient, seriesEndpointFor } from '../data/seriesClient.js';
import { getIndicator } from '../indicators.js';
import { MULTI_COLORS, MULTI_DASHES, observeWidth, renderMultiSeriesChart, renderTimeSeriesChart } from '../ui/charts.js';
import { clear, h } from '../ui/dom.js';
import { formatObservationDate, formatRetrievedAt, formatValue } from '../ui/format.js';
import { renderMath } from '../ui/math.js';
import { pairFromMatrix, prepareComparison, prepareCorrelation, toCsv } from './prepare.js';
import { horizonCorrelations } from '../analytics/correlation.js';
import { deskQuestions, describeComparison, describeHorizons, describeObserved, describeShifts, MIN_HORIZON_CHANGES, prepareHorizons, rowReading } from './horizons.js';
import { renderRegression } from './regression-view.js';
import { relationshipFor, STATUS } from './relationships.js';
import { analysableIndicators, MAX_SERIES, pairFor, parseState, PERIODS, rangeFor, regressionFor, serializeState, WINDOWS, windowFor } from './state.js';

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

const CORRELATION_META = Object.freeze({ unit: 'correlation', decimals: 2, name: 'Rolling correlation', shortName: 'Rolling r' });

function formatR(r) {
    return r === null || r === undefined ? '—' : formatValue(CORRELATION_META, r);
}

// What was correlated for one series: "change in basis points" or "percentage return".
function changeName(indicator) {
    return ['percent', 'basis-points'].indexOf(indicator.unit) >= 0 ? 'change' : 'return';
}

// A plain-English reading of one pair's correlation, with its sample and caveats
// (CLAUDE.md §6A: the statistic, its sample, an interpretation and its limits; no verdicts).
export function describeCorrelation(prepared) {
    const focus = prepared.focus;
    const noun = prepared.frequency.noun;
    const a = focus.a.shortName;
    const b = focus.b.shortName;
    if (focus.r === null) {
        return ['There are too few common ' + noun + 's (' + focus.n + ' changes) to estimate a correlation for ' + a + ' and ' + b + '.'];
    }
    const sentences = [];
    sentences.push('Over ' + focus.n + ' ' + prepared.frequency.id + ' changes from ' + formatObservationDate(focus.firstKey)
        + ' to ' + formatObservationDate(focus.lastKey) + ', the correlation between the ' + changeName(focus.a) + ' in ' + a
        + ' and the ' + changeName(focus.b) + ' in ' + b + ' was ' + formatR(focus.r)
        + (focus.interval ? ' (95% interval ' + formatR(focus.interval.lower) + ' to ' + formatR(focus.interval.upper) + ')' : '') + '.');
    sentences.push(focus.r >= 0
        ? noun.charAt(0).toUpperCase() + noun.slice(1) + 's in which ' + a + '’s ' + changeName(focus.a) + ' was above its average tended to be '
            + noun + 's in which ' + b + '’s ' + changeName(focus.b) + ' was also above its average.'
        : noun.charAt(0).toUpperCase() + noun.slice(1) + 's in which ' + a + '’s ' + changeName(focus.a) + ' was above its average tended to be '
            + noun + 's in which ' + b + '’s ' + changeName(focus.b) + ' was below its average.');
    sentences.push('\\(r^2 = ' + formatValue({ unit: 'correlation', decimals: 2 }, focus.r * focus.r) + '\\): a straight line relating the two accounts for about '
        + Math.round(focus.r * focus.r * 100) + '% of the variation in either, in this sample. It is \\(r^2\\), not \\(r\\), that reads as a share: a correlation of '
        + formatR(focus.r) + ' does not mean that ' + Math.round(Math.abs(focus.r) * 100) + '% is explained.');
    if (focus.interval && focus.interval.lower <= 0 && focus.interval.upper >= 0) {
        sentences.push('The interval includes zero, so this sample cannot distinguish the relationship from no linear relationship at all.');
    }
    if (prepared.rollingRange) {
        sentences.push('Over rolling ' + prepared.window + '-' + noun + ' windows it ranged from '
            + formatR(prepared.rollingRange.low.r) + ' (' + formatObservationDate(prepared.rollingRange.low.key) + ') to '
            + formatR(prepared.rollingRange.high.r) + ' (' + formatObservationDate(prepared.rollingRange.high.key) + ').');
    }
    sentences.push('This describes co-movement in this sample. It does not show that one market moves the other: both can respond to a shared driver, such as a change in expected US monetary policy, and the relationship can weaken or reverse.');
    return sentences;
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

    // Typeset the teaching notes' mathematics (CLAUDE.md §6B). The notes start closed, so
    // nothing visible moves; results drawn later are typeset as they are drawn.
    renderMath(root.querySelector('.analysis__learn'));

    notice.textContent = parsed.notices.join(' ');
    notice.hidden = !parsed.notices.length;

    // Teaching-note links (#learn-…) open the note they point to, on click and on arrival.
    const openNote = function (id) {
        const note = root.querySelector('details#' + id);
        if (note) note.open = true;
    };
    root.addEventListener('click', function (event) {
        const link = event.target && event.target.closest ? event.target.closest('a[href^="#learn-"]') : null;
        if (link) openNote(link.getAttribute('href').slice(1));
    });
    if (/^#learn-[a-z0-9-]+$/.test(location.hash || '')) openNote(location.hash.slice(1));
    // "Back to the results" links in the notes only make sense when there are results.
    const showBackLinks = function (visible) {
        root.querySelectorAll('[data-back-to-results]').forEach(function (link) { link.hidden = !visible; });
    };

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
            input.addEventListener('change', function () {
                if (!input.checked) return;
                // A rolling window is counted in periods, so a new frequency starts from its default window.
                update(key === 'frequency' ? { frequency: option.value, window: null } : { [key]: option.value });
            });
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
        showBackLinks(false);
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

        if (series.length >= 2) {
            renderCorrelation(series);
            const roles = regressionFor(Object.assign({}, state, { series: series.map(function (item) { return item.indicator.id; }) }));
            observers = observers.concat(renderRegression(output, series, {
                frequency: state.frequency,
                roles: roles,
                onRoles: function (chosen) { update({ regression: chosen }); }
            }));
            showBackLinks(Boolean(output.querySelector('[data-regression-equation]')));
        } else if (state.series.length < 2) {
            output.appendChild(h('p', { className: 'analysis__message', dataset: { analysisSecondSeries: '' }, text:
                'Choose a second series to see how their changes are correlated, and to fit a regression of one on the other.' }));
        }
    }

    // Correlation of changes (ROADMAP.md M3.2). Always on changes, whatever the charts above show.
    function renderCorrelation(series) {
        const windowOption = windowFor(state);
        const prepared = prepareCorrelation(series, { frequency: state.frequency, window: windowOption.periods, pair: pairFor(state) });
        const focus = prepared.focus;
        const noun = prepared.frequency.noun;
        const section = h('section', { className: 'analysis__correlation', dataset: { correlation: '' }, 'aria-labelledby': 'correlation-title' }, [
            h('h2', { id: 'correlation-title', className: 'analysis__heading', text: 'Correlation of changes' }),
            h('p', { className: 'analysis__note', text: 'Computed on ' + prepared.frequency.id + ' changes between consecutive common '
                + noun + 's (basis points for yields and spreads, percentage returns for prices), whatever the charts above show. '
                + 'Each pair uses the ' + noun + 's both series have, so N can differ between pairs.' })
        ]);
        output.appendChild(section);

        if (prepared.indicators.length > 2) {
            const header = h('tr', null, [h('th', { scope: 'col', text: '' })].concat(prepared.indicators.map(function (indicator) {
                return h('th', { scope: 'col', className: 'num', text: indicator.shortName });
            })));
            const rows = prepared.indicators.map(function (row) {
                return h('tr', null, [h('th', { scope: 'row', text: row.shortName })].concat(prepared.indicators.map(function (column) {
                    if (row.id === column.id) return h('td', { className: 'num analysis__matrix-self', text: '1' });
                    const pair = pairFromMatrix(prepared, row.id, column.id);
                    return h('td', { className: 'num' }, [
                        h('span', { className: 'analysis__matrix-r', text: formatR(pair.r) }),
                        h('span', { className: 'analysis__matrix-n', text: 'N ' + pair.n })
                    ]);
                })));
            });
            section.appendChild(h('div', { className: 'analysis__table-wrap' }, [
                h('table', { className: 'analysis__table analysis__matrix', dataset: { correlationMatrix: '' } }, [
                    h('caption', { text: 'Correlation of ' + prepared.frequency.id + ' changes, each pair over its own common ' + noun + 's (N = number of changes)' }),
                    h('thead', null, [header]),
                    h('tbody', null, rows)
                ])
            ]));
        }

        // Focus pair and window controls.
        const controlsRow = h('div', { className: 'analysis__correlation-controls' });
        if (prepared.indicators.length > 2) {
            const pairSelect = h('select', { id: 'correlation-pair', dataset: { correlationPair: '' } }, prepared.pairs.map(function (pair) {
                const option = h('option', { value: pair.a.id + ',' + pair.b.id, text: pair.a.shortName + ' and ' + pair.b.shortName });
                option.selected = pair === focus;
                return option;
            }));
            pairSelect.addEventListener('change', function () { update({ pair: pairSelect.value.split(',') }); });
            controlsRow.appendChild(h('label', { className: 'analysis__date', for: 'correlation-pair' }, [h('span', { text: 'Pair in detail' }), pairSelect]));
        }
        const windowSelect = h('select', { id: 'correlation-window', dataset: { correlationWindow: '' } }, WINDOWS[state.frequency].map(function (option) {
            const element = h('option', { value: String(option.periods), text: option.label });
            element.selected = option.periods === windowOption.periods;
            return element;
        }));
        windowSelect.addEventListener('change', function () { update({ window: Number(windowSelect.value) }); });
        controlsRow.appendChild(h('label', { className: 'analysis__date', for: 'correlation-window' }, [h('span', { text: 'Rolling window' }), windowSelect]));
        section.appendChild(controlsRow);

        section.appendChild(h('h3', { className: 'analysis__subheading', text: focus.a.name + ' and ' + focus.b.name }));
        const relationship = relationshipFor(focus.a.id, focus.b.id);
        const horizons = focus.r === null ? null : prepareHorizons(focus, prepared.frequency.id);
        const andList = function (items) { return items.length > 1 ? items.slice(0, -1).join(', ') + ' and ' + items[items.length - 1] : items.join(''); };
        if (horizons) {
            // The headline: the latest reading for the chosen rolling window, beside the full sample.
            const changes = focus.changes;
            const latest = horizonCorrelations(changes.keys, changes.x, changes.y, changes.firstKey, [windowOption.periods], MIN_HORIZON_CHANGES)[0];
            const figure = function (label, value, note) {
                return h('div', null, [h('dt', { text: label }), h('dd', null, [value, ' ', h('span', { className: 'analysis__stat-note', text: note })])]);
            };
            section.appendChild(h('dl', { className: 'analysis__stats analysis__stats--lead', dataset: { correlationLead: String(windowOption.periods) } }, [
                figure('Latest ' + windowOption.periods + ' ' + noun + 's', formatR(latest.r),
                    latest.r === null ? 'not enough changes' : latest.n + ' changes to ' + formatObservationDate(latest.toKey)),
                figure('Full sample', formatR(focus.r), focus.n + ' changes, ' + formatObservationDate(focus.firstKey) + ' – ' + formatObservationDate(focus.lastKey))
            ]));
        }
        const compared = describeComparison(focus.a, focus.b, prepared.frequency);
        section.appendChild(h('div', { className: 'analysis__compared', dataset: { correlationCompared: '' } }, [
            h('h4', { className: 'analysis__minor', text: 'What is being compared' })
        ].concat(compared.series.map(function (item) {
            return h('p', null, [h('strong', { text: item.name + '. ' }), item.text]);
        }), [compared.direction ? h('p', { text: compared.direction }) : null])));
        section.appendChild(h('h4', { className: 'analysis__minor', text: 'Full sample: the benchmark' }));
        section.appendChild(h('dl', { className: 'analysis__stats', dataset: { correlationStats: '' } }, [
            h('div', null, [h('dt', { text: 'Correlation \\(r\\)' }), h('dd', { text: formatR(focus.r) })]),
            h('div', null, [h('dt', { text: '95% interval' }), h('dd', { text: focus.interval ? formatR(focus.interval.lower) + ' to ' + formatR(focus.interval.upper) : '—' })]),
            h('div', null, [h('dt', { text: 'N (changes)' }), h('dd', { text: String(focus.n) })]),
            h('div', null, [h('dt', { text: 'Period' }), h('dd', { text: focus.firstKey ? formatObservationDate(focus.firstKey) + ' – ' + formatObservationDate(focus.lastKey) : '—' })])
        ]));
        section.appendChild(h('div', { className: 'analysis__reading', dataset: { correlationReading: '' } }, describeCorrelation(prepared).map(function (sentence) {
            return h('p', { text: sentence });
        })));
        let horizonPattern = null;
        if (horizons) {
            section.appendChild(h('h4', { className: 'analysis__minor', id: 'correlation-horizons', text: 'The latest ' + andList(horizons.rows.map(function (row) { return row.label.replace(/ \w+$/, ''); }))
                + ' ' + prepared.frequency.noun + 's, against the full sample' }));
            const cell = function (label, attributes, text) { return h('td', Object.assign({ 'data-label': label }, attributes), [text]); };
            const rows = horizons.rows.map(function (row) {
                return h('tr', { dataset: { horizon: String(row.window) } }, [
                    h('th', { scope: 'row', 'data-label': 'Horizon' }, [row.label + (row.span ? ' (' + row.span + ')' : '')]),
                    cell('r', { className: 'num' }, formatR(row.r)),
                    cell('95% interval', { className: 'num' }, row.interval ? formatR(row.interval.lower) + ' to ' + formatR(row.interval.upper) : '—'),
                    cell('N', { className: 'num' }, String(row.n)),
                    cell('Changes', null, row.r === null ? '—' : formatObservationDate(row.fromKey) + ' – ' + formatObservationDate(row.toKey)),
                    cell('Reading', { className: 'analysis__horizon-reading' }, rowReading(row, horizons))
                ]);
            });
            rows.push(h('tr', { className: 'analysis__horizons-full', dataset: { horizon: 'full' } }, [
                h('th', { scope: 'row', 'data-label': 'Horizon' }, ['Full sample']),
                cell('r', { className: 'num' }, formatR(horizons.full.r)),
                cell('95% interval', { className: 'num' }, horizons.full.interval ? formatR(horizons.full.interval.lower) + ' to ' + formatR(horizons.full.interval.upper) : '—'),
                cell('N', { className: 'num' }, String(horizons.full.n)),
                cell('Changes', null, formatObservationDate(horizons.full.fromKey) + ' – ' + formatObservationDate(horizons.full.toKey)),
                cell('Reading', { className: 'analysis__horizon-reading' }, 'The benchmark: every aligned change in the sample, computed once.')
            ]));
            section.appendChild(h('div', { className: 'analysis__table-wrap analysis__table-wrap--horizons' }, [
                h('table', { className: 'analysis__table analysis__horizons', dataset: { correlationHorizons: '' } }, [
                    h('caption', { text: 'Each latest reading ends with the last common ' + prepared.frequency.noun + ' and uses the stated number of ' + prepared.frequency.id + ' changes.' }),
                    h('thead', null, [h('tr', null, ['Horizon', '\\(r\\)', '95% interval', '\\(N\\)', 'Changes', 'Reading'].map(function (label, index) {
                        return h('th', { scope: 'col', className: index && index < 4 ? 'num' : '', text: label });
                    }))]),
                    h('tbody', null, rows)
                ])
            ]));
            const horizonReading = describeHorizons(horizons, { noun: noun, rolling: prepared.rolling, window: windowOption.periods });
            horizonPattern = horizonReading.pattern;
            section.appendChild(h('div', { className: 'analysis__reading', dataset: { horizonReading: horizonReading.pattern } }, horizonReading.sentences.map(function (sentence) {
                return h('p', { text: sentence });
            })));
            section.appendChild(h('p', { className: 'analysis__note' }, [
                h('a', { href: '#learn-horizons', text: 'Reading the horizons together' }), ' · ',
                h('a', { href: '#learn-correlation-reading', text: 'What a correlation of a given size means' })
            ]));

            section.appendChild(h('h4', { className: 'analysis__minor', text: 'What the numbers show' }));
            section.appendChild(h('div', { className: 'analysis__reading', dataset: { correlationObserved: '' } }, describeObserved({
                a: focus.a, b: focus.b, focus: focus, horizons: horizons, byYear: prepared.byYear, relationship: relationship, frequency: prepared.frequency
            }).map(function (sentence) { return h('p', { text: sentence }); })));
        }

        // The economics of the pair and how a desk would use it: authored mechanisms, labelled by
        // how well established they are (relationships.js), opened on demand.
        section.appendChild(h('details', { className: 'analysis__explainer analysis__pair-detail', dataset: { correlationMechanisms: relationship.id } }, [
            h('summary', { text: relationship.generic ? 'Why these markets might be related: no established link' : 'Why these markets might be related' })
        ].concat(relationship.mechanisms.map(function (item) {
            return h('p', null, [h('strong', { text: item.title + '. ' }), h('span', { className: 'analysis__status', text: STATUS[item.status] + '. ' }), item.text]);
        }), relationship.limits.map(function (text) {
            return h('p', null, [h('strong', { text: 'What this page cannot show. ' }), text]);
        }), [h('p', { className: 'analysis__note', text: 'How firm each point is: “by construction” is arithmetic; “no-arbitrage pricing” holds because traders would otherwise profit without risk; '
            + 'a “standard framework” is the usual economic account; an “observed tendency” has often held but is not a rule; a “possible explanation” is plausible but unproven.' })])));
        const questions = horizons ? deskQuestions(relationship, horizons, horizonPattern) : relationship.desk.questions;
        section.appendChild(h('details', { className: 'analysis__explainer analysis__pair-detail', dataset: { correlationDesk: '' } }, [
            h('summary', { text: 'How a Markets desk would use this' }),
            h('ul', null, relationship.desk.uses.map(function (text) { return h('li', { text: text }); })),
            h('p', null, [h('strong', { text: 'Questions an analyst might ask next' })]),
            h('ul', null, questions.map(function (text) { return h('li', { text: text }); })),
            h('p', { text: 'None of this is a trading signal or a forecast: a correlation describes how two markets moved together in this sample, and relationships change.' })
        ]));

        if (focus.levelsR !== null && focus.r !== null) {
            section.appendChild(h('p', { className: 'analysis__note', dataset: { correlationLevels: '' }, text: 'For contrast, the correlation of the levels over the same '
                + noun + 's is ' + formatR(focus.levelsR) + '. Levels that trend can be highly correlated even when the markets move independently; see “Why correlate changes, not levels” below.' }));
        }

        // Rolling correlation.
        const figure = h('figure', { className: 'analysis__chart analysis__chart--rolling' });
        section.appendChild(figure);
        if (prepared.rolling.length >= 2) {
            const container = h('div', { className: 'chart' });
            figure.appendChild(h('figcaption', { className: 'detail-chart__title', text: 'Rolling ' + windowOption.periods + '-' + noun + ' correlation of ' + prepared.frequency.id + ' changes' }));
            figure.appendChild(container);
            figure.appendChild(h('p', { className: 'analysis__note', text: 'Each point is the correlation over the ' + windowOption.periods + ' ' + noun
                + 's ending that ' + noun + '. Dashed line: the full-sample value (' + formatR(focus.r) + ').' }));
            const points = prepared.rolling.map(function (point) {
                return { date: point.key, time: Date.parse(point.key + 'T00:00:00Z'), value: point.r };
            });
            const render = function () {
                renderTimeSeriesChart(container, {
                    points: points,
                    meta: CORRELATION_META,
                    domain: [-1, 1],
                    zeroLine: true,
                    reference: focus.r === null ? null : { value: focus.r, label: 'full sample ' + formatR(focus.r) }
                });
            };
            render();
            observers.push(observeWidth(container, render));
            const shifts = describeShifts(prepared.rolling, focus.changes.keys, windowOption.periods, focus.r, noun);
            if (shifts.length) {
                figure.appendChild(h('div', { className: 'analysis__reading analysis__shifts', dataset: { correlationShifts: '' } }, [
                    h('h4', { className: 'analysis__minor', text: 'How the relationship has shifted' })
                ].concat(shifts.map(function (sentence) { return h('p', { text: sentence }); }))));
            }
        } else {
            figure.appendChild(h('p', { className: 'analysis__message', text: 'The sample has fewer than ' + (windowOption.periods + 1) + ' changes, too few for a rolling ' + windowOption.label + ' window. Choose a shorter window, a longer period or a higher frequency.' }));
        }

        // By calendar year.
        section.appendChild(h('div', { className: 'analysis__table-wrap' }, [
            h('table', { className: 'analysis__table analysis__years', dataset: { correlationYears: '' } }, [
                h('caption', { text: 'By calendar year: the same pair, each year on its own' }),
                h('thead', null, [h('tr', null, ['Year', '\\(r\\)', '95% interval', '\\(N\\)'].map(function (label, index) {
                    return h('th', { scope: 'col', className: index ? 'num' : '', text: label });
                }))]),
                h('tbody', null, prepared.byYear.map(function (year) {
                    return h('tr', null, [
                        h('th', { scope: 'row', text: year.year }),
                        h('td', { className: 'num', text: year.r === null ? 'too few' : formatR(year.r) }),
                        h('td', { className: 'num', text: year.interval ? formatR(year.interval.lower) + ' to ' + formatR(year.interval.upper) : '—' }),
                        h('td', { className: 'num', text: String(year.n) })
                    ]);
                }))
            ])
        ]));
        section.appendChild(h('p', { className: 'analysis__note', text: 'Years with fewer than 10 changes are shown without a coefficient. '
            + 'The 95% intervals use the Fisher z-transformation, which assumes independent observations from a roughly normal distribution; '
            + 'market changes have fat tails and changing volatility, so read the intervals as approximate.' }));
        renderMath(section);
    }

    syncControls();
    if (history && history.replaceState) history.replaceState(null, '', serializeState(state) + (location.hash || ''));
    return load();
}
