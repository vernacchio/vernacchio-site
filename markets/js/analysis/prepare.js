// Turns fetched series into what the Analysis page shows (ROADMAP.md M3.1).
// Pure: no DOM and no network. Every number shown comes from an aligned observation.
import { alignSeries, FREQUENCIES, resample } from '../analytics/align.js';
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
