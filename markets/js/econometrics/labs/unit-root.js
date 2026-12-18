// Topic 4 labs (ROADMAP.md M8, topic 4; CLAUDE.md §6A):
// - random-walk: a seeded, labelled AR(1) simulation with a φ slider, the Dickey–Fuller test on the
//   draw, and a Monte Carlo of how often the 5% test rejects (its size when φ = 1, its power below);
// - unit-root: the augmented Dickey–Fuller test on ten years of weekly FRED data, on the level and
//   on the weekly changes, with a constant or a constant and trend.
// The tests are analytics/unitroot.js, validated against statsmodels adfuller.
import { resample } from '../../analytics/align.js';
import { simulateAr1 } from '../../analytics/random.js';
import { changesFor } from '../../analytics/transforms.js';
import { adf } from '../../analytics/unitroot.js';
import { resolveEndpoint } from '../../dashboard.js';
import { isoDate, SeriesClient, seriesEndpointFor, shiftDate } from '../../data/seriesClient.js';
import { observeWidth } from '../../ui/charts.js';
import { h } from '../../ui/dom.js';
import { formatObservationDate, formatRetrievedAt, MINUS } from '../../ui/format.js';
import { renderMath, texNumber } from '../../ui/math.js';
import { createPlot, svg } from '../plot.js';

// Numbers for prose (true minus sign) and for formulas (ASCII hyphen; texNumber converts).
export function fixed(value, decimals) {
    if (value === null || value === undefined || !Number.isFinite(value)) return '—';
    const text = value.toFixed(decimals);
    return Number(text) === 0 ? (0).toFixed(decimals) : text.replace('-', MINUS);
}

function tex(value, decimals) {
    return texNumber(fixed(value, decimals));
}

function formatP(p) {
    return p < 0.001 ? '\\(p < 0.001\\)' : '\\(p = ' + tex(p, 3) + '\\)';
}

// The worked example: eight constructed observations, the Dickey–Fuller regression with a
// constant and no lagged differences. Not observations. Checked against statsmodels
// (test/fixtures/analytics/unitroot-reference.json, worked).
export const WORKED = Object.freeze({ y: Object.freeze([10, 8, 11, 10, 12, 13, 13, 10]) });

// Rejects a unit root at 5%: the statistic lies below MacKinnon's finite-sample 5% critical value.
export function rejects(test) {
    return Boolean(test) && test.statistic < test.criticalValues['5%'];
}

// ——— Simulation ———

export const SIMULATION = Object.freeze({
    phi: Object.freeze({ min: 0, max: 1, step: 0.01, initial: 1 }),
    sizes: Object.freeze([100, 250, 500]),
    n: 250,
    seed: 1,
    draws: 500
});

// The half-life of a shock in an AR(1) with coefficient phi: the periods until it has halved.
export function halfLife(phi) {
    if (phi >= 1) return Infinity;
    if (phi <= 0) return 0;
    return Math.log(0.5) / Math.log(phi);
}

// One simulated series and its Dickey–Fuller test. The simulated errors are independent, so the
// plain Dickey–Fuller regression (constant, no lagged differences) is the appropriate test.
export function simulate({ phi, n, seed }) {
    const series = simulateAr1({ phi: phi, n: n, seed: seed });
    return { phi: phi, n: n, seed: seed, series: series, test: adf(series, { regression: 'c', maxLag: 0, autolag: null }) };
}

// How often the 5% Dickey–Fuller test rejects a unit root across `draws` simulated series with
// seeds seed + 1 … seed + draws.
export function monteCarlo({ phi, n, seed, draws = SIMULATION.draws }) {
    let rejected = 0;
    for (let index = 1; index <= draws; index += 1) {
        if (rejects(simulate({ phi: phi, n: n, seed: seed + index }).test)) rejected += 1;
    }
    return { phi: phi, n: n, firstSeed: seed + 1, lastSeed: seed + draws, draws: draws, rejected: rejected, share: rejected / draws };
}

export function describeSimulation(result) {
    const test = result.test;
    const sentences = [];
    const life = halfLife(result.phi);
    sentences.push(result.phi >= 1
        ? 'With \\(\\phi = 1\\) the series is a random walk: every shock is permanent, and the series has no average to return to.'
        : result.phi <= 0
            ? 'With \\(\\phi = 0\\) each value is a fresh draw: shocks vanish at once, and the series stays close to its mean of 0.'
            : 'With \\(\\phi = ' + tex(result.phi, 2) + '\\) the series is stationary: a shock halves in about ' + fixed(life, life < 10 ? 1 : 0)
                + ' periods, and the series keeps returning towards its mean of 0.');
    sentences.push('Dickey–Fuller statistic \\(\\tau = ' + tex(test.statistic, 2) + '\\) against a 5% critical value of \\(' + tex(test.criticalValues['5%'], 2)
        + '\\) (' + formatP(test.pValue) + '): ' + (rejects(test)
            ? 'the test rejects a unit root for this draw.'
            : 'the test does not reject a unit root for this draw.')
        + (result.phi >= 1 && rejects(test) ? ' The series really has a unit root, so this rejection is a false alarm, which a 5% test makes about once in twenty draws.' : '')
        + (result.phi < 1 && !rejects(test) ? ' The series really is stationary, so the test has missed it: with ' + result.n + ' observations, slow mean reversion is hard to tell from a random walk.' : ''));
    return sentences;
}

export function describeMonteCarlo(run) {
    const percent = Math.round(run.share * 1000) / 10;
    const head = 'Rejected a unit root in ' + run.rejected + ' of ' + run.draws + ' simulated series (' + percent + '%; seeds ' + run.firstSeed + ' to ' + run.lastSeed + '). ';
    if (run.phi >= 1) {
        return head + 'Every series here has a unit root, so each rejection is a false alarm. A test at the 5% level should give about 5%: this is its size.';
    }
    return head + 'Every series here is stationary, so each non-rejection is a miss. The share rejected is the test’s power for \\(\\phi = '
        + tex(run.phi, 2) + '\\) and \\(N = ' + run.n + '\\)' + (run.share < 0.5 ? ': most of the time, the test cannot tell this series from a random walk.' : '.');
}

// ——— Real data ———

export const SERIES = Object.freeze([
    Object.freeze({ id: 'us10y', label: 'US 10Y yield', name: 'the US 10-year yield', unit: 'percent', fred: 'DGS10', level: 'Yield (%)', change: 'Weekly change (bp)', levelDecimals: 1 }),
    Object.freeze({ id: 'usdjpy', label: 'USD/JPY', name: 'USD/JPY', unit: 'fx-rate', fred: 'DEXJPUS', level: 'Yen per dollar', change: 'Weekly return (%)', levelDecimals: 0 }),
    Object.freeze({ id: 'us2s10s', label: '2s10s spread', name: 'the 2s10s spread (10-year minus 2-year yield)', unit: 'basis-points', fred: 'DGS10 − DGS2', level: 'Spread (bp)', change: 'Weekly change (bp)', levelDecimals: 0 })
]);

export const DETERMINISTIC = Object.freeze([
    Object.freeze({ id: 'c', label: 'Constant', words: 'a constant' }),
    Object.freeze({ id: 'ct', label: 'Constant and trend', words: 'a constant and a linear trend' })
]);

export const YEARS = 10;

export function seriesById(id) {
    return SERIES.find(function (series) { return series.id === id; }) || SERIES[0];
}

// Ten years of weekly levels (the last observation of each week) and their weekly changes, each
// tested with the ADF regression (lags chosen by AIC).
export function unitRootAnalysis(series, points, { regression, today }) {
    const from = shiftDate(today, { years: YEARS });
    const weekly = resample(points.filter(function (point) { return point.date >= from && point.date <= today; }), 'weekly');
    const levels = weekly.map(function (point) { return point.value; });
    const keys = weekly.map(function (point) { return point.key; });
    const changes = levels.length > 1 ? changesFor(levels, series.unit) : [];
    return {
        series: series,
        regression: regression,
        keys: keys,
        levels: levels,
        changeKeys: keys.slice(1),
        changes: changes,
        level: adf(levels, { regression: regression, autolag: 'aic' }),
        change: adf(changes, { regression: regression, autolag: 'aic' })
    };
}

export function describeTest(test, { what, regression }) {
    if (!test) return 'There are too few observations for the test.';
    const words = DETERMINISTIC.find(function (d) { return d.id === regression; }).words;
    const head = 'ADF on ' + what + ' (' + words + ', ' + test.usedLag + ' lagged ' + (test.usedLag === 1 ? 'difference' : 'differences') + ' chosen by AIC, \\(N = '
        + test.nobs + '\\)): \\(\\tau = ' + tex(test.statistic, 2) + '\\), 5% critical value \\(' + tex(test.criticalValues['5%'], 2) + '\\), ' + formatP(test.pValue) + '. ';
    return head + (rejects(test)
        ? 'The test rejects a unit root at the 5% level: over this sample the series has behaved as if it reverts to '
            + (regression === 'ct' ? 'a trend' : 'a constant mean') + '. That does not rule out breaks, or a relationship that changes later.'
        : 'The test does not reject a unit root. That does not prove one exists: a series that reverts very slowly looks almost the same over ten years. '
            + 'It does mean this sample gives no support for treating the series as stationary.');
}

function segmented(label, options, onChoose) {
    const buttons = options.map(function (option) {
        const button = h('button', { type: 'button', className: 'range__button', 'aria-pressed': 'false', dataset: { choice: String(option.id) }, text: option.label });
        button.addEventListener('click', function () { onChoose(option.id); });
        return button;
    });
    return {
        element: h('div', { className: 'lab__control' }, [
            h('span', { className: 'lab__control-label', text: label }),
            h('div', { className: 'range', role: 'group', 'aria-label': label }, buttons)
        ]),
        select: function (id) {
            buttons.forEach(function (button) { button.setAttribute('aria-pressed', String(button.dataset.choice === String(id))); });
        }
    };
}

// Extra room above the plotting area, so the axis title never meets the top tick label.
const MARGIN = Object.freeze({ top: 26, right: 16, bottom: 44, left: 56 });
const MARGIN_NO_X_TITLE = Object.freeze({ top: 26, right: 16, bottom: 28, left: 56 });

function linePath(frame, xs, ys) {
    return ys.map(function (value, index) {
        return (index ? 'L' : 'M') + frame.x(xs[index]).toFixed(1) + ' ' + frame.y(value).toFixed(1);
    }).join(' ');
}

function paddedDomain(values, includeZero) {
    let low = Math.min.apply(null, values);
    let high = Math.max.apply(null, values);
    if (includeZero) { low = Math.min(low, 0); high = Math.max(high, 0); }
    const pad = (high - low) * 0.08 || 1;
    return [low - pad, high + pad];
}

function yearPosition(key) {
    const time = Date.parse(key + 'T00:00:00Z');
    const year = new Date(time).getUTCFullYear();
    const start = Date.UTC(year, 0, 1);
    return year + (time - start) / (Date.UTC(year + 1, 0, 1) - start);
}

function dl(rows) {
    return rows.map(function (row) { return h('div', null, [h('dt', { text: row[0] }), h('dd', { text: row[1] })]); });
}

// Mounts the simulation lab. options (for tests): doc.
export function mountRandomWalkLab(container) {
    const state = { phi: SIMULATION.phi.initial, n: SIMULATION.n, seed: SIMULATION.seed };
    let result = null;
    let run = null;

    const phiInput = h('input', { type: 'range', id: 'lab-phi', min: SIMULATION.phi.min, max: SIMULATION.phi.max, step: SIMULATION.phi.step, dataset: { rwPhi: '' } });
    phiInput.value = String(state.phi);
    const phiValue = h('output', { for: 'lab-phi', className: 'lab__value', dataset: { rwPhiValue: '' } });
    const sizeControl = segmented('Observations \\(N\\)', SIMULATION.sizes.map(function (n) { return { id: n, label: String(n) }; }), function (n) { state.n = n; run = null; update(); });
    const drawButton = h('button', { type: 'button', className: 'range__button lab__button', dataset: { rwDraw: '' }, text: 'New draw' });
    const runButton = h('button', { type: 'button', className: 'range__button lab__button', dataset: { rwRun: '' }, text: 'Repeat ' + SIMULATION.draws + ' times' });
    const title = h('p', { className: 'lab__title', dataset: { rwTitle: '' } });
    const plot = h('div', { className: 'lab__plot', dataset: { rwPlot: '' } });
    const stats = h('dl', { className: 'lab__stats', dataset: { rwStats: '' } });
    const reading = h('div', { className: 'lab__reading', dataset: { rwReading: '' } });
    const runText = h('p', { className: 'lab__caption', dataset: { rwRunText: '' } });
    const announcer = h('p', { className: 'visually-hidden', 'aria-live': 'polite', dataset: { labAnnouncer: '' } });

    container.replaceChildren(
        h('div', { className: 'lab__figure' }, [
            title,
            plot,
            h('p', { className: 'lab__caption', dataset: { rwCaption: '' } }, [
                h('strong', { text: 'Simulated data, not market observations. ' }),
                'Each series is \\(y_t = \\phi\\, y_{t-1} + \\varepsilon_t\\) with \\(y_0 = 0\\) and independent standard normal \\(\\varepsilon_t\\), drawn from a seeded generator, so the same seed always gives the same series. '
                + 'The test is the Dickey–Fuller regression with a constant and no lagged differences, which suits independent errors.'
            ])
        ]),
        h('div', { className: 'lab__panel' }, [
            h('div', { className: 'lab__controls' }, [
                h('label', { className: 'lab__control', for: 'lab-phi' }, [
                    h('span', { className: 'lab__control-label', text: 'Persistence \\(\\phi\\)' }), phiInput, phiValue
                ]),
                sizeControl.element,
                h('div', { className: 'lab__buttons' }, [drawButton, runButton])
            ]),
            h('div', { className: 'lab__results' }, [
                h('p', { className: 'lab__result-label', text: 'The test on this draw' }),
                stats,
                reading,
                runText
            ])
        ]),
        announcer
    );

    let stopPlot = null;

    function update() {
        phiValue.textContent = fixed(state.phi, 2);
        sizeControl.select(state.n);
        result = simulate(state);
        const test = result.test;
        title.replaceChildren('An AR(1) series with \\(\\phi = ' + tex(state.phi, 2) + '\\): ', h('strong', { text: 'simulated data' }), ', seed ' + state.seed);
        stats.replaceChildren.apply(stats, dl([
            ['Statistic \\(\\tau\\)', fixed(test.statistic, 2)],
            ['5% critical value', fixed(test.criticalValues['5%'], 2)],
            ['\\(p\\)-value', test.pValue < 0.001 ? '< 0.001' : fixed(test.pValue, 3)],
            ['Seed', String(state.seed)]
        ]));
        reading.replaceChildren.apply(reading, describeSimulation(result).map(function (sentence) { return h('p', { text: sentence }); }));
        runText.textContent = run ? describeMonteCarlo(run) : 'One draw can mislead. Repeat the experiment ' + SIMULATION.draws + ' times to see how often the test rejects for this \\(\\phi\\) and \\(N\\).';
        renderMath(container);
        draw();
        if (!stopPlot) stopPlot = observeWidth(plot, draw);
        announcer.textContent = 'Phi ' + fixed(state.phi, 2) + ', ' + state.n + ' observations, seed ' + state.seed + ': Dickey–Fuller statistic ' + fixed(test.statistic, 2)
            + (rejects(test) ? ', rejects a unit root at 5%.' : ', does not reject a unit root at 5%.');
    }

    function draw() {
        if (!result) return;
        const xs = result.series.map(function (_, index) { return index + 1; });
        const frame = createPlot(plot, {
            xDomain: [1, result.n], yDomain: paddedDomain(result.series, true), height: plot.clientWidth && plot.clientWidth < 480 ? 260 : 320,
            xLabel: 'Period', yLabel: 'Simulated value', margin: MARGIN,
            formatX: function (value) { return fixed(value, 0); },
            formatY: function (value) { return fixed(value, Math.abs(value) < 10 && !Number.isInteger(value) ? 1 : 0); },
            label: 'Simulated AR(1) series with phi ' + fixed(result.phi, 2) + ', ' + result.n + ' periods, seed ' + result.seed + ', ranging from '
                + fixed(Math.min.apply(null, result.series), 1) + ' to ' + fixed(Math.max.apply(null, result.series), 1) + '.'
        });
        frame.plot.appendChild(svg('line', { class: 'lab__zero', x1: frame.margin.left, x2: frame.width - frame.margin.right, y1: frame.y(0), y2: frame.y(0) }));
        frame.plot.appendChild(svg('path', { class: 'lab__path', d: linePath(frame, xs, result.series) }));
    }

    phiInput.addEventListener('input', function () { state.phi = Number(phiInput.value); run = null; update(); });
    drawButton.addEventListener('click', function () { state.seed += 1; update(); });
    runButton.addEventListener('click', function () { run = monteCarlo(state); update(); });

    update();
    return Promise.resolve(result);
}

// Mounts the real-data lab. options (for tests): fetchImpl, now, doc, location.
export function mountUnitRootLab(container, options = {}) {
    const doc = options.doc || globalThis.document;
    const location = options.location || globalThis.location;
    const now = options.now || Date.now;
    const today = isoDate(now());
    const from = shiftDate(today, { years: YEARS });
    const state = { series: SERIES[0].id, regression: 'c' };
    const loaded = new Map();
    let result = null;
    let client = null;
    let request = 0;

    const seriesControl = segmented('Series', SERIES, function (id) { state.series = id; load(); });
    const deterministicControl = segmented('Deterministic terms', DETERMINISTIC, function (id) { state.regression = id; update(); });
    const levelTitle = h('p', { className: 'lab__title', dataset: { urLevelTitle: '' } });
    const levelPlot = h('div', { className: 'lab__plot lab__plot--small', dataset: { urLevelPlot: '' } });
    const changeTitle = h('p', { className: 'lab__title', dataset: { urChangeTitle: '' } });
    const changePlot = h('div', { className: 'lab__plot lab__plot--small', dataset: { urChangePlot: '' } });
    const stats = h('dl', { className: 'lab__stats', dataset: { urStats: '' } });
    const reading = h('div', { className: 'lab__reading', dataset: { urReading: '' } });
    const source = h('p', { className: 'lab__caption', dataset: { urSource: '' } });
    const status = h('p', { className: 'lab__status', dataset: { urStatus: '' }, text: 'Loading ten years of market data…' });
    const announcer = h('p', { className: 'visually-hidden', 'aria-live': 'polite', dataset: { labAnnouncer: '' } });

    container.replaceChildren(
        h('div', { className: 'lab__figure' }, [status, levelTitle, levelPlot, changeTitle, changePlot, source]),
        h('div', { className: 'lab__panel' }, [
            h('div', { className: 'lab__controls' }, [seriesControl.element, deterministicControl.element]),
            h('div', { className: 'lab__results' }, [
                h('p', { className: 'lab__result-label', text: 'The tests' }),
                stats,
                reading
            ])
        ]),
        announcer
    );

    let stopLevel = null;
    let stopChange = null;

    function update() {
        seriesControl.select(state.series);
        deterministicControl.select(state.regression);
        const series = seriesById(state.series);
        const data = loaded.get(series.id);
        if (!data) return;
        result = unitRootAnalysis(series, data.points, { regression: state.regression, today: today });
        render(data);
    }

    function render(data) {
        const series = result.series;
        levelTitle.replaceChildren('Level of ' + series.label + ', weekly: ', h('strong', { text: 'market data' }));
        changeTitle.replaceChildren('Its weekly ' + (series.unit === 'fx-rate' ? 'returns' : 'changes') + ': ', h('strong', { text: 'market data' }));
        stats.replaceChildren.apply(stats, dl([
            ['Level \\(\\tau\\)', result.level ? fixed(result.level.statistic, 2) : '—'],
            ['Changes \\(\\tau\\)', result.change ? fixed(result.change.statistic, 2) : '—'],
            ['5% critical value', result.level ? fixed(result.level.criticalValues['5%'], 2) : '—'],
            ['\\(N\\) (weeks)', String(result.levels.length)]
        ]));
        reading.replaceChildren(
            h('p', { text: describeTest(result.level, { what: 'the level', regression: result.regression }) }),
            h('p', { text: describeTest(result.change, { what: 'the weekly ' + (series.unit === 'fx-rate' ? 'returns' : 'changes'), regression: result.regression }) })
        );
        const retrieved = data.fetchedAt;
        source.textContent = 'Source: FRED (' + series.fred + ')' + (retrieved ? ', retrieved ' + formatRetrievedAt(retrieved) : '') + '. '
            + (result.keys.length ? formatObservationDate(result.keys[0]) + ' – ' + formatObservationDate(result.keys[result.keys.length - 1]) + '. ' : '')
            + 'Weekly values are each week’s last observation; nothing is interpolated.'
            + (series.unit === 'fx-rate' ? ' USD/JPY is the noon New York rate (H.10), published weekly, so the latest week may be missing.' : '');
        renderMath(container);
        drawLevel();
        drawChange();
        if (!stopLevel) stopLevel = observeWidth(levelPlot, drawLevel);
        if (!stopChange) stopChange = observeWidth(changePlot, drawChange);
        announcer.textContent = series.label + ', ' + DETERMINISTIC.find(function (d) { return d.id === result.regression; }).label.toLowerCase()
            + ': level statistic ' + (result.level ? fixed(result.level.statistic, 2) : 'none') + ', changes statistic ' + (result.change ? fixed(result.change.statistic, 2) : 'none') + '.';
    }

    function drawSeries(plot, keys, values, yLabel, decimals, label, zero) {
        if (!result || values.length < 2) { plot.replaceChildren(); return; }
        const xs = keys.map(yearPosition);
        const frame = createPlot(plot, {
            xDomain: [xs[0], xs[xs.length - 1]], yDomain: paddedDomain(values, zero), height: 210,
            xLabel: null, yLabel: yLabel, margin: MARGIN_NO_X_TITLE,
            formatX: function (value) { return Number.isInteger(value) ? String(value) : ''; },
            formatY: function (value) { return fixed(value, decimals); },
            label: label
        });
        if (zero) frame.plot.appendChild(svg('line', { class: 'lab__zero', x1: frame.margin.left, x2: frame.width - frame.margin.right, y1: frame.y(0), y2: frame.y(0) }));
        frame.plot.appendChild(svg('path', { class: 'lab__path', d: linePath(frame, xs, values) }));
    }

    function drawLevel() {
        const series = result && result.series;
        if (!series) return;
        drawSeries(levelPlot, result.keys, result.levels, series.level, series.levelDecimals,
            'Weekly level of ' + series.name + ' over ten years, from ' + fixed(result.levels[0], 2) + ' to ' + fixed(result.levels[result.levels.length - 1], 2) + '.',
            series.unit === 'basis-points');
    }

    function drawChange() {
        const series = result && result.series;
        if (!series) return;
        drawSeries(changePlot, result.changeKeys, result.changes, series.change, series.unit === 'fx-rate' ? 1 : 0,
            'Weekly ' + (series.unit === 'fx-rate' ? 'returns' : 'changes') + ' of ' + series.name + ' over ten years.', true);
    }

    function load() {
        update();
        const series = seriesById(state.series);
        if (loaded.has(series.id) || !client) return Promise.resolve(result);
        const current = ++request;
        status.textContent = 'Loading ten years of ' + series.label + '…';
        if (!status.isConnected) container.querySelector('.lab__figure').prepend(status);
        return client.fetchSeries(series.id, { from: from, to: today }).then(function (response) {
            loaded.set(series.id, response);
            if (current !== request) return result;
            status.remove();
            update();
            return result;
        }).catch(function () {
            if (current === request) status.textContent = 'The market data could not be loaded, so this experiment cannot run. Try again later; the simulation above does not need it.';
            return null;
        });
    }

    update();

    const endpoint = resolveEndpoint(doc, location);
    if (!endpoint) {
        status.textContent = 'The market-data service is not configured on this page, so this experiment cannot run. The simulation above does not need it.';
        return Promise.resolve(null);
    }
    client = new SeriesClient({ endpoint: seriesEndpointFor(endpoint, location.href), fetchImpl: options.fetchImpl });
    return load();
}
