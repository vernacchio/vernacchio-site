import { getIndicator } from '../indicators.js';
import { daysBefore, isoDate } from '../data/seriesClient.js';
import { COMPARISON_COLOR, COMPARISON_DASHES, renderCurveChart, renderTimeSeriesChart, observeWidth, SEGMENT_COLORS } from './charts.js';
import { buildCurveSnapshots, curveSpreads, describeCurveShape, MAX_SNAPSHOT_GAP_DAYS, snapshotAt } from './curve.js';
import { h, clear } from './dom.js';
import { describeMove, DIRECTION_MARKS, formatBasisPoints, formatObservationDate, formatRetrievedAt, formatValue } from './format.js';
import { hasValue, renderQuote } from './renderOverview.js';
import { mountTradingViewQuote, mountTradingViewWidget } from './tradingview.js';

export const RANGES = Object.freeze([
    Object.freeze({ id: '1m', label: '1M', days: 31, name: '1 month' }),
    Object.freeze({ id: '3m', label: '3M', days: 92, name: '3 months' }),
    Object.freeze({ id: '1y', label: '1Y', days: 366, name: '1 year' }),
    Object.freeze({ id: '5y', label: '5Y', days: 1827, name: '5 years' }),
    Object.freeze({ id: '10y', label: '10Y', days: 3653, name: '10 years' })
]);

const DEFAULT_RANGE = '1y';
const CURVE_LOOKBACK_DAYS = 400;
// Earliest date with every curve tenor on FRED (DGS30 starts 15 Feb 1977).
const CURVE_EARLIEST_DATE = '1977-02-15';
const CURVE_PRESETS = Object.freeze([
    Object.freeze({ id: '1m', label: '1M earlier', name: 'Compare with one month earlier' }),
    Object.freeze({ id: '1y', label: '1Y earlier', name: 'Compare with one year earlier' })
]);

const SOURCE_NOTES = Object.freeze({
    rates: 'Source: Federal Reserve H.15 via FRED (Federal Reserve Bank of St. Louis). End-of-day yields, published the next business day. Spreads are calculated here from same-day observations.',
    fx: 'Source: Federal Reserve H.10 via FRED. Noon buying rates in New York, published weekly with a lag. The broad dollar index is the Fed’s trade-weighted index, not the ICE US Dollar Index (DXY).',
    commodities: 'Source: U.S. Energy Information Administration (EIA) spot prices, via FRED. Each date is the trading day the price refers to.',
    equities: 'No equity data source of this site’s own is connected: the quotes below are displayed by TradingView.'
});

// Change between the first and last observation of a range, in the indicator's convention.
export function describePeriodChange(meta, points) {
    if (points.length < 2) return null;
    const first = points[0].value;
    const last = points[points.length - 1].value;
    const change = last - first;
    return describeMove(meta, {
        change: change,
        changeBasisPoints: meta.unit === 'percent' ? change * 100 : meta.unit === 'basis-points' ? change : null,
        changePercent: first !== 0 && meta.unit !== 'percent' && meta.unit !== 'basis-points' ? (change / Math.abs(first)) * 100 : null
    });
}

function rangeSummary(meta, points, range) {
    const move = describePeriodChange(meta, points);
    if (!move) return '';
    const values = points.map(function (point) { return point.value; });
    return range.name + ': ' + DIRECTION_MARKS[move.direction] + ' ' + move.text
        + ' · High ' + formatValue(meta, Math.max.apply(null, values))
        + ' · Low ' + formatValue(meta, Math.min.apply(null, values));
}

// Re-exported for existing callers; the curve rules live in curve.js.
export { buildCurveSnapshots };

export function createDetailPanel(assetClass, { seriesClient, now = Date.now } = {}) {
    const panel = h('section', {
        className: 'detail',
        id: 'panel-' + assetClass.id,
        role: 'tabpanel',
        'aria-labelledby': 'tab-' + assetClass.id,
        tabindex: '-1',
        hidden: true,
        dataset: { panel: assetClass.id }
    });

    let results = new Map();
    let selectedId = assetClass.defaultChart;
    let rangeId = DEFAULT_RANGE;
    let initialised = false;
    let chartRequest = 0;
    let chartData = null;
    let curveCompare = '1y';
    let curveDate = null;
    let curveRequest = 0;

    // Header
    panel.appendChild(h('header', { className: 'detail__head' }, [
        h('h2', { className: 'detail__title', text: assetClass.title }),
        h('p', { className: 'detail__intro', text: assetClass.intro })
    ]));

    // Latest-observation table
    const rows = new Map();
    const tbody = h('tbody');
    assetClass.indicators.forEach(function (id) {
        const indicator = getIndicator(id);
        const nameCell = h('th', { scope: 'row' }, [
            indicator.connected && assetClass.defaultChart
                ? h('button', {
                    type: 'button',
                    className: 'detail-table__select',
                    'aria-pressed': String(id === selectedId),
                    text: indicator.shortName
                })
                : h('span', { className: 'detail-table__name', text: indicator.shortName }),
            indicator.name !== indicator.shortName ? h('span', { className: 'detail-table__sub', text: indicator.name }) : null,
            h('span', { className: 'detail-table__date', dataset: { quoteDate: '' } })
        ]);
        const row = h('tr', { className: 'detail-row', dataset: { indicator: id, status: 'loading' } }, [
            nameCell,
            h('td', { className: 'num', dataset: { quoteValue: '' }, text: '—' }),
            h('td', { className: 'num' }, [h('span', { className: 'quote__change', dataset: { quoteChange: '', direction: 'none' }, text: 'Loading…' })])
        ]);
        const button = nameCell.querySelector('button');
        if (button) {
            button.addEventListener('click', function () { selectIndicator(id); });
        }
        rows.set(id, row);
        tbody.appendChild(row);
    });

    // When this site fetched the data: kept apart from the observation dates above.
    const retrievedNote = h('p', { className: 'detail__retrieved', dataset: { retrieved: '' } });

    const table = h('table', { className: 'detail-table' }, [
        h('caption', { className: 'visually-hidden', text: assetClass.title + ': latest observations and change since the previous observation' }),
        h('thead', null, [h('tr', null, [
            h('th', { scope: 'col', text: 'Series' }),
            h('th', { scope: 'col', className: 'num', text: 'Latest' }),
            h('th', { scope: 'col', className: 'num', text: 'Change' })
        ])]),
        tbody
    ]);

    // A class with no series of our own (equities) shows only its source note, not an empty table.
    const ownData = assetClass.indicators.length > 0;
    const tableBlock = h('div', { className: 'detail__table' }, [
        ownData ? table : null,
        ownData ? h('p', { className: 'detail__footnote', text: 'Change is measured from the previous published observation. Yields and spreads move in basis points (1 bp = 0.01 percentage points); prices in their own unit and per cent.' }) : null,
        h('p', { className: 'detail__source', text: SOURCE_NOTES[assetClass.id] || '' }),
        assetClass.publication ? h('p', { className: 'detail__source', text: assetClass.publication.long }) : null,
        retrievedNote
    ]);

    const body = h('div', { className: 'detail__body' + (assetClass.defaultChart ? '' : ' detail__body--single') }, [tableBlock]);
    panel.appendChild(body);

    // History chart
    let chartElements = null;
    if (assetClass.defaultChart) {
        const rangeButtons = RANGES.map(function (range) {
            const button = h('button', {
                type: 'button',
                className: 'range__button',
                'aria-pressed': String(range.id === rangeId),
                dataset: { range: range.id },
                text: range.label
            });
            button.setAttribute('aria-label', range.name);
            button.addEventListener('click', function () { selectRange(range.id); });
            return button;
        });
        chartElements = {
            title: h('span', { className: 'detail-chart__title' }),
            summary: h('span', { className: 'detail-chart__summary' }),
            chart: h('div', { className: 'chart', dataset: { chart: '' } }),
            note: h('p', { className: 'chart__note' }),
            analyse: h('a', { className: 'detail-chart__analyse', href: '/markets/analysis/?s=' + selectedId, text: 'Compare this series on the Analysis page →' }),
            rangeButtons: rangeButtons
        };
        body.appendChild(h('figure', { className: 'detail-chart' }, [
            h('div', { className: 'detail-chart__head' }, [
                h('figcaption', null, [chartElements.title, chartElements.summary]),
                h('div', { className: 'range', role: 'group', 'aria-label': 'Chart range' }, rangeButtons)
            ]),
            chartElements.chart,
            chartElements.note,
            chartElements.analyse
        ]));
        observeWidth(chartElements.chart, function () {
            if (chartData && !panel.hidden) renderTimeSeriesChart(chartElements.chart, chartData);
        });
    }

    // Yield curve
    let curveElements = null;
    if (assetClass.curve) {
        const presetButtons = CURVE_PRESETS.map(function (preset) {
            const button = h('button', {
                type: 'button',
                className: 'range__button',
                'aria-pressed': String(preset.id === curveCompare),
                dataset: { curveCompare: preset.id },
                text: preset.label
            });
            button.setAttribute('aria-label', preset.name);
            button.addEventListener('click', function () { compareCurveWith(preset.id); });
            return button;
        });
        const dateInput = h('input', {
            type: 'date',
            className: 'curve-compare__date',
            min: CURVE_EARLIEST_DATE,
            dataset: { curveDate: '' }
        });
        dateInput.addEventListener('change', function () {
            if (/^\d{4}-\d{2}-\d{2}$/.test(dateInput.value)) compareCurveWith('date', dateInput.value);
        });
        curveElements = {
            chart: h('div', { className: 'chart', dataset: { curveChart: '' } }),
            legend: h('ul', { className: 'chart-legend chart-legend--curve', dataset: { curveLegend: '' } }),
            shape: h('p', { className: 'curve-shape', dataset: { curveShape: '' } }),
            message: h('p', { className: 'curve-message', role: 'status', dataset: { curveMessage: '' } }),
            presetButtons: presetButtons,
            dateInput: dateInput,
            data: null
        };
        panel.appendChild(h('figure', { className: 'detail-curve' }, [
            h('div', { className: 'detail-chart__head' }, [
                h('figcaption', null, [
                    h('span', { className: 'detail-chart__title', text: 'Treasury yield curve' }),
                    h('span', { className: 'detail-chart__summary', text: 'Yield by maturity, latest against an earlier date' })
                ]),
                h('div', { className: 'curve-compare', role: 'group', 'aria-label': 'Compare the latest curve with' }, [
                    h('span', { className: 'curve-compare__label', text: 'Compare with' }),
                    presetButtons[0],
                    presetButtons[1],
                    h('label', { className: 'curve-compare__other' }, [
                        h('span', { className: 'visually-hidden', text: 'Another date' }),
                        dateInput
                    ])
                ])
            ]),
            curveElements.shape,
            curveElements.chart,
            curveElements.message,
            curveElements.legend,
            curveKey(),
            h('p', { className: 'chart__note', text: 'Maturities are spaced in proportion to their length. A curve that slopes upwards pays more for lending longer. When shorter maturities yield more than longer ones the curve is inverted, which markets often read as an expectation of future rate cuts. Each step of the latest curve is coloured by its direction; flat means within ±5 bp, and the whole curve is called flat when the 2s10s spread is within ±10 bp (a convention of this site, not a market standard).' })
        ]));
        observeWidth(curveElements.chart, function () {
            if (curveElements.data && !panel.hidden) renderCurveChart(curveElements.chart, curveElements.data);
        });
    }

    // Third-party display widgets
    let widgetHost = null;
    if (assetClass.widgets.length) {
        widgetHost = h('div', { className: 'detail-widgets__grid' });
        panel.appendChild(h('section', { className: 'detail-widgets', 'aria-labelledby': 'widgets-' + assetClass.id }, [
            h('div', { className: 'detail-widgets__head' }, [
                h('h3', { id: 'widgets-' + assetClass.id, text: 'Quotes displayed by TradingView' }),
                h('p', { text: 'Third-party quotes, shown for context. TradingView displays each price, its change on the day, whether the market is open and the time of the quote. They are not this site’s verified observations and are never read, stored or used in any figure or calculation here.' })
            ]),
            widgetHost
        ]));
    }

    function setLoading(container, text) {
        clear(container);
        container.appendChild(h('p', { className: 'chart__empty', text: text }));
    }

    async function loadChart() {
        if (!chartElements || !selectedId || !seriesClient) return;
        const request = ++chartRequest;
        const indicator = getIndicator(selectedId);
        const result = results.get(selectedId);
        const meta = result && result.meta ? result.meta : indicator;
        const range = RANGES.find(function (candidate) { return candidate.id === rangeId; });
        chartElements.title.textContent = meta.name;
        chartElements.summary.textContent = '';
        chartElements.note.textContent = '';
        chartData = null;
        setLoading(chartElements.chart, 'Loading history…');
        try {
            const series = await seriesClient.fetchSeries(selectedId, { from: daysBefore(now(), range.days) });
            if (request !== chartRequest) return;
            chartData = { points: series.points, meta: Object.assign({}, meta, { shortName: indicator.shortName }) };
            renderTimeSeriesChart(chartElements.chart, chartData);
            chartElements.summary.textContent = rangeSummary(meta, series.points, range);
            chartElements.note.textContent = [
                series.source,
                series.points.length + ' daily observations',
                series.points.length ? formatObservationDate(series.points[0].date) + ' – ' + formatObservationDate(series.points[series.points.length - 1].date) : ''
            ].filter(Boolean).join(' · ');
        } catch (error) {
            if (request !== chartRequest) return;
            console.error('Unable to load history for "' + selectedId + '".', error);
            setLoading(chartElements.chart, 'History is temporarily unavailable.');
        }
    }

    function compareCurveWith(id, date) {
        curveCompare = id;
        if (id === 'date') curveDate = date;
        curveElements.presetButtons.forEach(function (button) {
            button.setAttribute('aria-pressed', String(button.dataset.curveCompare === id));
        });
        if (id !== 'date') curveElements.dateInput.value = '';
        loadCurve();
    }

    async function loadCurve() {
        if (!curveElements || !seriesClient) return;
        const request = ++curveRequest;
        setLoading(curveElements.chart, 'Loading the yield curve…');
        curveElements.message.textContent = '';
        try {
            const tenors = assetClass.curve.map(function (tenor) {
                return { label: tenor.label, years: Number.parseInt(tenor.label, 10) };
            });
            const from = daysBefore(now(), CURVE_LOOKBACK_DAYS);
            const tenorSeries = await Promise.all(assetClass.curve.map(function (tenor) {
                return seriesClient.fetchSeries(tenor.id, { from: from });
            }));
            let snapshots = buildCurveSnapshots(tenorSeries, curveCompare === 'date' ? [] : [curveCompare]);
            if (!snapshots.length) throw new Error('No complete latest curve.');
            curveElements.dateInput.max = isoDate(Date.parse(snapshots[0].date + 'T00:00:00Z') - 24 * 60 * 60 * 1000);

            if (curveCompare === 'date' && curveDate) {
                if (curveDate >= snapshots[0].date || curveDate < CURVE_EARLIEST_DATE) {
                    curveElements.message.textContent = 'Choose a date between ' + formatObservationDate(CURVE_EARLIEST_DATE)
                        + ' and ' + formatObservationDate(curveElements.dateInput.max) + '.';
                } else {
                    const pastSeries = await Promise.all(assetClass.curve.map(function (tenor) {
                        return seriesClient.fetchSeries(tenor.id, {
                            from: isoDate(Date.parse(curveDate + 'T00:00:00Z') - 2 * MAX_SNAPSHOT_GAP_DAYS * 24 * 60 * 60 * 1000),
                            to: curveDate
                        });
                    }));
                    const past = snapshotAt(pastSeries, curveDate, formatObservationDate(curveDate));
                    if (past.missing) {
                        curveElements.message.textContent = describeMissingCurve(curveDate, past.missing.map(function (index) {
                            return tenors[index].label;
                        }));
                    } else {
                        past.label = 'Chosen date';
                        snapshots = [snapshots[0], past];
                    }
                }
            } else if (snapshots.length < 2) {
                curveElements.message.textContent = 'No complete curve is available for the comparison date.';
            }
            if (request !== curveRequest) return;

            curveElements.data = { tenors: tenors, snapshots: snapshots, meta: getIndicator('us10y') };
            curveElements.shape.textContent = describeCurveShape(tenors, snapshots[0].values);
            clear(curveElements.legend);
            snapshots.forEach(function (snapshot, index) {
                const spreads = curveSpreads(tenors, snapshot.values);
                curveElements.legend.appendChild(h('li', null, [
                    curveSwatch(index),
                    h('span', { className: 'chart-legend__label', text: snapshot.label }),
                    h('span', { className: 'chart-legend__date', text: formatObservationDate(snapshot.date) }),
                    h('span', { className: 'chart-legend__spreads', text: [
                        spreads.twosTens === null ? '' : '2s10s ' + formatBasisPoints(spreads.twosTens),
                        spreads.fivesThirties === null ? '' : '5s30s ' + formatBasisPoints(spreads.fivesThirties)
                    ].filter(Boolean).join(' · ') })
                ]));
            });
            renderCurveChart(curveElements.chart, curveElements.data);
        } catch (error) {
            if (request !== curveRequest) return;
            console.error('Unable to load the yield curve.', error);
            setLoading(curveElements.chart, 'The yield curve is temporarily unavailable.');
        }
    }

    function selectIndicator(id) {
        if (!getIndicator(id) || !getIndicator(id).connected || assetClass.indicators.indexOf(id) < 0) return;
        selectedId = id;
        if (chartElements) chartElements.analyse.setAttribute('href', '/markets/analysis/?s=' + id);
        rows.forEach(function (row, rowId) {
            row.dataset.selected = String(rowId === id);
            const button = row.querySelector('button');
            if (button) button.setAttribute('aria-pressed', String(rowId === id));
        });
        if (initialised) loadChart();
    }

    function selectRange(id) {
        rangeId = id;
        if (chartElements) {
            chartElements.rangeButtons.forEach(function (button) {
                button.setAttribute('aria-pressed', String(button.dataset.range === id));
            });
        }
        loadChart();
    }

    return {
        id: assetClass.id,
        element: panel,
        update(nextResults) {
            results = nextResults;
            const retrieved = [];
            rows.forEach(function (row, id) {
                const result = results.get(id);
                if (result) renderQuote(row, result);
                if (hasValue(result) && result.fetchedAt) retrieved.push(result.fetchedAt);
            });
            retrieved.sort();
            retrievedNote.textContent = retrieved.length
                ? 'Retrieved by this site ' + formatRetrievedAt(retrieved[retrieved.length - 1])
                    + '. This is when the published data was fetched, not when prices were observed.'
                : '';
            if (initialised && chartElements && chartElements.title && selectedId) {
                const result = results.get(selectedId);
                if (hasValue(result)) chartElements.title.textContent = result.meta.name;
            }
        },
        // Called when the panel becomes visible. Network requests for history,
        // the curve and third-party widgets are deferred until then.
        activate(indicatorId) {
            if (indicatorId) selectIndicator(indicatorId);
            if (!initialised) {
                initialised = true;
                selectIndicator(selectedId);
                loadChart();
                loadCurve();
                if (widgetHost) {
                    assetClass.widgets.forEach(function (widget) {
                        const slot = h('figure', { className: 'detail-widget', dataset: { symbol: widget.symbol } }, [
                            h('figcaption', { className: 'detail-widget__caption' }, [
                                h('span', { className: 'detail-widget__benchmark', text: widget.benchmark }),
                                h('span', { className: 'detail-widget__instrument', text: 'Quoted: ' + widget.instrument + (widget.venue ? ' · ' + widget.venue : '') }),
                                h('span', { className: 'detail-widget__note', text: widget.note })
                            ])
                        ]);
                        widgetHost.appendChild(slot);
                        mountTradingViewQuote(slot, widget);
                        mountTradingViewWidget(slot, widget);
                    });
                }
                return;
            }
            if (chartData) renderTimeSeriesChart(chartElements.chart, chartData);
            if (curveElements && curveElements.data) renderCurveChart(curveElements.chart, curveElements.data);
        }
    };
}

function swatchLine(stroke, dash, width) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'chart-legend__swatch');
    svg.setAttribute('viewBox', '0 0 24 8');
    svg.setAttribute('aria-hidden', 'true');
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line.setAttribute('x1', '0');
    line.setAttribute('x2', '24');
    line.setAttribute('y1', '4');
    line.setAttribute('y2', '4');
    line.setAttribute('stroke', stroke);
    line.setAttribute('stroke-width', String(width));
    if (dash) line.setAttribute('stroke-dasharray', dash);
    svg.appendChild(line);
    return svg;
}

// Legend swatch: the latest curve solid and dark, comparisons muted and dashed.
function curveSwatch(index) {
    return index === 0
        ? swatchLine('#2f2d2d', '', 2.5)
        : swatchLine(COMPARISON_COLOR, COMPARISON_DASHES[(index - 1) % COMPARISON_DASHES.length], 1.5);
}

// Key to the colours of the latest curve's segments (DECISIONS.md D-023).
function curveKey() {
    return h('ul', { className: 'chart-legend curve-key', 'aria-label': 'Colour key for the latest curve' }, [
        ['rising', 'Rising between maturities'],
        ['flat', 'Flat (within ±5 bp)'],
        ['falling', 'Falling: inverted']
    ].map(function (entry) {
        return h('li', null, [swatchLine(SEGMENT_COLORS[entry[0]], '', 2.5), h('span', { text: entry[1] })]);
    }));
}

// Why a past curve cannot be drawn. FRED's DGS30 has no observations from
// 19 Feb 2002 to 8 Feb 2006: the Treasury had suspended 30-year bond issuance.
export function describeMissingCurve(date, missingLabels) {
    let text = 'No complete curve on ' + formatObservationDate(date) + ': no ' + missingLabels.join(', ')
        + ' observation within ' + MAX_SNAPSHOT_GAP_DAYS + ' days before that date.';
    if (missingLabels.indexOf('30Y') >= 0 && date >= '2002-02-19' && date <= '2006-02-08') {
        text += ' The US Treasury did not issue 30-year bonds between February 2002 and February 2006.';
    }
    return text;
}
