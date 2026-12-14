// Turns fetched series into what the Analysis page shows (ROADMAP.md M3.1).
// Pure: no DOM and no network. Every number shown comes from an aligned observation.
import { alignSeries, FREQUENCIES, resample } from '../analytics/align.js';
import { correlationByYear, fisherInterval, pairChanges, pearson, rollingCorrelation } from '../analytics/correlation.js';
import { ols } from '../analytics/regression.js';
import { changesFor, rebase, seriesKind } from '../analytics/transforms.js';

const DAY_MS = 24 * 60 * 60 * 1000;

function timeOf(date) {
    return Date.parse(date + 'T00:00:00Z');
}

// series: [{ indicator, points: [{ date, value }], source, fetchedAt }]
export function prepareComparison(series, { frequency, display }) {
    const resampled = series.map(function (item) { return resample(item.points, frequency); });
    const aligned = alignSeries(resampled);
    const rows = aligned.rows;
    const enough = display === 'changes' ? rows.length >= 3 : rows.length >= 2;

    const columns = series.map(function (item, index) {
        const levels = rows.map(function (row) { return row.values[index]; });
        const kind = seriesKind(item.indicator.unit);
        return {
            indicator: item.indicator,
            kind: kind,
            source: item.source,
            fetchedAt: item.fetchedAt,
            dates: rows.map(function (row) { return row.dates[index]; }),
            levels: levels,
            changes: levels.length > 1 ? changesFor(levels, item.indicator.unit) : [],
            changeUnit: kind === 'rate' ? 'bp' : '%'
        };
    });

    const charts = [];
    if (enough && display === 'levels') {
        const prices = columns.filter(function (column) { return column.kind === 'price'; });
        if (prices.length > 1) {
            // Prices on different scales are compared by rebasing each to 100 at the first common period.
            charts.push({
                type: 'rebased',
                title: 'Prices rebased to 100 at ' + rows[0].key,
                keys: rows.map(function (row) { return row.key; }),
                lines: prices.map(function (column) { return { indicator: column.indicator, values: rebase(column.levels) }; })
            });
        }
        columns.forEach(function (column) {
            if (column.kind === 'price' && prices.length > 1) return;
            charts.push({
                type: 'single',
                title: column.indicator.name,
                meta: column.indicator,
                points: column.dates.map(function (date, index) { return { date: date, time: timeOf(date), value: column.levels[index] }; })
            });
        });
    } else if (enough) {
        columns.forEach(function (column) {
            charts.push({
                type: 'single',
                title: column.indicator.name + ': ' + (column.kind === 'rate' ? 'change in basis points' : 'percentage return'),
                meta: column.kind === 'rate'
                    ? { unit: 'basis-points', decimals: 1, name: column.indicator.name, shortName: column.indicator.shortName + ' change' }
                    : { unit: 'percent', decimals: 2, name: column.indicator.name, shortName: column.indicator.shortName + ' return' },
                points: column.changes.map(function (value, index) {
                    const date = column.dates[index + 1];
                    return { date: date, time: timeOf(date), value: value };
                })
            });
        });
    }

    return {
        frequency: FREQUENCIES[frequency],
        display: display,
        columns: columns,
        charts: charts,
        enough: enough,
        sample: {
            firstPeriod: rows.length ? rows[0].key : null,
            lastPeriod: rows.length ? rows[rows.length - 1].key : null,
            n: rows.length,
            changes: Math.max(0, rows.length - 1),
            dropped: aligned.dropped,
            spanDays: rows.length > 1 ? Math.round((timeOf(rows[rows.length - 1].key) - timeOf(rows[0].key)) / DAY_MS) : 0
        },
        keys: rows.map(function (row) { return row.key; })
    };
}

function csvCell(value) {
    const text = String(value);
    return /[",\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}

// The aligned data as CSV: period, then for each series its observation date and value
// (and its change when changes are shown). Values are exactly those used on the page.
export function toCsv(prepared) {
    const header = ['period'];
    prepared.columns.forEach(function (column) {
        const id = column.indicator.id;
        header.push(id + '_observed', id + '_value');
        if (prepared.display === 'changes') header.push(id + '_change_' + (column.changeUnit === 'bp' ? 'bp' : 'pct'));
    });
    const lines = [header.join(',')];
    prepared.keys.forEach(function (key, row) {
        const cells = [key];
        prepared.columns.forEach(function (column) {
            cells.push(column.dates[row], column.levels[row]);
            if (prepared.display === 'changes') cells.push(row === 0 ? '' : column.changes[row - 1]);
        });
        lines.push(cells.map(csvCell).join(','));
    });
    return lines.join('\n') + '\n';
}

// One pair's full-sample statistics, aligned on its own (ROADMAP.md M3.2).
function pairStatistics(a, b, frequency) {
    const changes = pairChanges(
        { points: a.points, unit: a.indicator.unit },
        { points: b.points, unit: b.indicator.unit },
        frequency
    );
    const n = changes.x.length;
    const r = pearson(changes.x, changes.y);
    return {
        a: a.indicator,
        b: b.indicator,
        changes: changes,
        n: n,
        r: r,
        interval: fisherInterval(r, n),
        levelsR: pearson(changes.levelsX, changes.levelsY),
        firstKey: changes.firstKey,
        lastKey: changes.lastKey
    };
}

// Correlation of changes for every pair of the loaded series, plus the rolling and
// by-year view of one focus pair. Each pair keeps its own sample and N.
// series: as for prepareComparison; pair: [idA, idB]; window: periods in the rolling window.
export function prepareCorrelation(series, { frequency, window, pair }) {
    if (series.length < 2) return null;
    const pairs = [];
    for (let i = 0; i < series.length; i += 1) {
        for (let j = i + 1; j < series.length; j += 1) pairs.push(pairStatistics(series[i], series[j], frequency));
    }
    const ids = series.map(function (item) { return item.indicator.id; });
    const focusIds = pair && pair.every(function (id) { return ids.indexOf(id) >= 0; }) ? pair : ids.slice(0, 2);
    const focus = pairs.find(function (item) {
        return (item.a.id === focusIds[0] && item.b.id === focusIds[1]) || (item.a.id === focusIds[1] && item.b.id === focusIds[0]);
    });
    const rolling = rollingCorrelation(focus.changes.keys, focus.changes.x, focus.changes.y, window);
    let low = null;
    let high = null;
    rolling.forEach(function (point) {
        if (!low || point.r < low.r) low = point;
        if (!high || point.r > high.r) high = point;
    });
    return {
        frequency: FREQUENCIES[frequency],
        indicators: series.map(function (item) { return item.indicator; }),
        pairs: pairs,
        focus: focus,
        window: window,
        rolling: rolling,
        rollingRange: rolling.length ? { low: low, high: high } : null,
        byYear: correlationByYear(focus.changes.keys, focus.changes.x, focus.changes.y)
    };
}

// The statistic for a pair in the matrix, whichever order the ids are given.
export function pairFromMatrix(prepared, idA, idB) {
    return prepared.pairs.find(function (item) {
        return (item.a.id === idA && item.b.id === idB) || (item.a.id === idB && item.b.id === idA);
    }) || null;
}

// What a series' change is measured in: basis points for yields and spreads, per cent for prices.
export function changeMeasure(indicator) {
    return seriesKind(indicator.unit) === 'rate'
        ? { unit: 'bp', noun: 'change', meta: { unit: 'basis-points', decimals: 1 } }
        : { unit: '%', noun: 'return', meta: { unit: 'percent', decimals: 2 } };
}

// Simple regression of one series' changes on another's (ROADMAP.md M3.3). The pair is
// aligned on its own, exactly as for its correlation, so N and the sample match.
// series: as for prepareComparison; y, x: indicator ids (y is explained by x).
export function prepareRegression(series, { frequency, y, x }) {
    const ySeries = series.find(function (item) { return item.indicator.id === y; });
    const xSeries = series.find(function (item) { return item.indicator.id === x; });
    if (!ySeries || !xSeries || y === x) return null;
    const changes = pairChanges(
        { points: xSeries.points, unit: xSeries.indicator.unit },
        { points: ySeries.points, unit: ySeries.indicator.unit },
        frequency
    );
    return {
        frequency: FREQUENCIES[frequency],
        y: ySeries.indicator,
        x: xSeries.indicator,
        yMeasure: changeMeasure(ySeries.indicator),
        xMeasure: changeMeasure(xSeries.indicator),
        keys: changes.keys,
        xValues: changes.x,
        yValues: changes.y,
        firstKey: changes.firstKey,
        lastKey: changes.lastKey,
        model: ols(changes.x, changes.y),
        r: pearson(changes.x, changes.y)
    };
}
