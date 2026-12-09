import { getIndicator } from '../indicators.js';
import { daysBefore, shiftDate, valueOnOrBefore } from '../data/seriesClient.js';
import { renderCurveChart, renderTimeSeriesChart, observeWidth, SERIES_COLORS, SERIES_DASHES } from './charts.js';
import { h, clear } from './dom.js';
import { describeMove, DIRECTION_MARKS, formatObservationDate, formatRetrievedAt, formatValue } from './format.js';
import { hasValue, renderQuote } from './renderOverview.js';
import { mountTradingViewWidget } from './tradingview.js';

export const RANGES = Object.freeze([
    Object.freeze({ id: '1m', label: '1M', days: 31, name: '1 month' }),
    Object.freeze({ id: '3m', label: '3M', days: 92, name: '3 months' }),
    Object.freeze({ id: '1y', label: '1Y', days: 366, name: '1 year' }),
    Object.freeze({ id: '5y', label: '5Y', days: 1827, name: '5 years' }),
    Object.freeze({ id: '10y', label: '10Y', days: 3653, name: '10 years' })
]);

const DEFAULT_RANGE = '1y';
const CURVE_LOOKBACK_DAYS = 400;

const SOURCE_NOTES = Object.freeze({
    rates: 'Source: Federal Reserve H.15 via FRED (Federal Reserve Bank of St. Louis). End-of-day yields, published the next business day. Spreads are calculated here from same-day observations.',
    fx: 'Source: Federal Reserve H.10 via FRED. Noon buying rates in New York, published weekly with a lag. The broad dollar index is the Fed’s trade-weighted index, not the ICE US Dollar Index (DXY).',
    commodities: 'Source: U.S. Energy Information Administration (EIA) spot prices, via FRED. Each date is the trading day the price refers to.',
    equities: 'No equity index data source is connected.'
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

// The curve on three dates: the latest common observation, one month and one year earlier.
export function buildCurveSnapshots(tenorSeries) {
    if (tenorSeries.some(function (series) { return !series.points.length; })) return [];
    const latest = tenorSeries.map(function (series) {
        return series.points[series.points.length - 1].date;
    }).sort()[0];
    const targets = [
        { label: 'Latest', date: latest },
        { label: '1 month earlier', date: shiftDate(latest, { months: 1 }) },
        { label: '1 year earlier', date: shiftDate(latest, { years: 1 }) }
    ];
    return targets.map(function (target) {
        const observations = tenorSeries.map(function (series) {
            return valueOnOrBefore(series.points, target.date);
        });
        if (observations.some(function (observation) { return !observation; })) return null;
        const dates = observations.map(function (observation) { return observation.date; }).sort();
        return {
            label: target.label,
            date: dates[dates.length - 1],
            values: observations.map(function (observation) { return observation.value; })
        };
    }).filter(Boolean);
}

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

    const tableBlock = h('div', { className: 'detail__table' }, [
        table,
        h('p', { className: 'detail__footnote', text: 'Change is measured from the previous published observation. Yields and spreads move in basis points (1 bp = 0.01 percentage points); prices in their own unit and per cent.' }),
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
            rangeButtons: rangeButtons
        };
        body.appendChild(h('figure', { className: 'detail-chart' }, [
            h('div', { className: 'detail-chart__head' }, [
                h('figcaption', null, [chartElements.title, chartElements.summary]),
                h('div', { className: 'range', role: 'group', 'aria-label': 'Chart range' }, rangeButtons)
            ]),
            chartElements.chart,
            chartElements.note
        ]));
        observeWidth(chartElements.chart, function () {
            if (chartData && !panel.hidden) renderTimeSeriesChart(chartElements.chart, chartData);
        });
    }

    // Yield curve
    let curveElements = null;
    if (assetClass.curve) {
        curveElements = {
            chart: h('div', { className: 'chart', dataset: { curveChart: '' } }),
            legend: h('ul', { className: 'chart-legend' }),
            data: null
        };
        panel.appendChild(h('figure', { className: 'detail-curve' }, [
            h('div', { className: 'detail-chart__head' }, [
                h('figcaption', null, [
                    h('span', { className: 'detail-chart__title', text: 'Treasury yield curve' }),
                    h('span', { className: 'detail-chart__summary', text: 'Yield by maturity, latest against one month and one year earlier' })
                ]),
                curveElements.legend
            ]),
            curveElements.chart,
            h('p', { className: 'chart__note', text: 'Maturities are spaced in proportion to their length. A curve that slopes upwards pays more for lending longer; when short yields sit above long yields the curve is inverted, which markets often read as an expectation of future rate cuts.' })
        ]));
        observeWidth(curveElements.chart, function () {
            if (curveElements.data && !panel.hidden) renderCurveChart(curveElements.chart, curveElements.data);
        });
    }

    // Third-party display widgets
    let widgetHost = null;
    if (assetClass.widgets.length) {
        widgetHost = h('div', { className: 'detail-widgets__grid' });
        panel.appendChild(h('section', { className: 'detail-widgets', 'aria-label': 'Indicative third-party charts' }, [
            h('div', { className: 'detail-widgets__head' }, [
                h('h3', { text: 'Indicative charts' }),
                h('p', { text: 'Displayed by TradingView for context only. These are third-party indicative quotes (index CFDs and spot FX quotes), not verified observations, and are never used in any figure or calculation on this site.' })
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

    async function loadCurve() {
        if (!curveElements || !seriesClient) return;
        setLoading(curveElements.chart, 'Loading the yield curve…');
        try {
            const from = daysBefore(now(), CURVE_LOOKBACK_DAYS);
            const tenorSeries = await Promise.all(assetClass.curve.map(function (tenor) {
                return seriesClient.fetchSeries(tenor.id, { from: from });
            }));
            const snapshots = buildCurveSnapshots(tenorSeries);
            curveElements.data = {
                tenors: assetClass.curve.map(function (tenor) {
                    return { label: tenor.label, years: Number.parseInt(tenor.label, 10) };
                }),
                snapshots: snapshots,
                meta: getIndicator('us10y')
            };
            clear(curveElements.legend);
            snapshots.forEach(function (snapshot, index) {
                curveElements.legend.appendChild(h('li', null, [
                    svgSwatch(index),
                    h('span', { text: snapshot.label }),
                    h('span', { className: 'chart-legend__date', text: formatObservationDate(snapshot.date) })
                ]));
            });
            renderCurveChart(curveElements.chart, curveElements.data);
        } catch (error) {
            console.error('Unable to load the yield curve.', error);
            setLoading(curveElements.chart, 'The yield curve is temporarily unavailable.');
        }
    }

    function selectIndicator(id) {
        if (!getIndicator(id) || !getIndicator(id).connected || assetClass.indicators.indexOf(id) < 0) return;
        selectedId = id;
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
                        const slot = h('figure', { className: 'detail-widget' }, [
                            h('figcaption', { text: widget.title + ' · indicative, via ' + widget.provider })
                        ]);
                        widgetHost.appendChild(slot);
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

function svgSwatch(index) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'chart-legend__swatch');
    svg.setAttribute('viewBox', '0 0 24 8');
    svg.setAttribute('aria-hidden', 'true');
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line.setAttribute('x1', '0');
    line.setAttribute('x2', '24');
    line.setAttribute('y1', '4');
    line.setAttribute('y2', '4');
    line.setAttribute('stroke', SERIES_COLORS[index % SERIES_COLORS.length]);
    line.setAttribute('stroke-width', '2');
    const dash = SERIES_DASHES[index % SERIES_DASHES.length];
    if (dash) line.setAttribute('stroke-dasharray', dash);
    svg.appendChild(line);
    return svg;
}
