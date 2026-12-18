// Topic 3 lab: the correlation of weekly changes over ten years, against the rolling correlation
// for a chosen window length, with the range a constant correlation would produce by sampling
// alone (ROADMAP.md M8, topic 3; CLAUDE.md §6A).
//
// The band is the Fisher interval for a window of w changes centred on the full-sample r: if the
// correlation had been constant at that value, about 95% of windows would fall inside it, under
// the same assumptions as the interval (independent, roughly normal changes). Successive windows
// share w − 1 changes, so the share outside the band is a description, not a test.
import { fisherInterval, pairChanges, pearson, rollingCorrelation, meanRolling } from '../../analytics/correlation.js';
import { relationshipFor } from '../../analysis/relationships.js';
import { resolveEndpoint } from '../../dashboard.js';
import { isoDate, SeriesClient, seriesEndpointFor, shiftDate } from '../../data/seriesClient.js';
import { observeWidth } from '../../ui/charts.js';
import { h } from '../../ui/dom.js';
import { formatObservationDate, formatRetrievedAt, MINUS } from '../../ui/format.js';
import { renderMath, texNumber } from '../../ui/math.js';
import { createPlot, svg } from '../plot.js';

// Three pairs from three desks, all daily FRED series with ten years of history. Units decide the
// changes: basis points for yields, percentage returns for exchange rates (analytics/transforms.js).
export const PAIRS = Object.freeze([
    Object.freeze({
        id: 'fx-rates', label: 'USD/JPY and US 2Y', desk: 'FX',
        a: Object.freeze({ id: 'us2y', name: 'the US 2-year yield', short: 'US 2Y', unit: 'percent', fred: 'DGS2' }),
        b: Object.freeze({ id: 'usdjpy', name: 'USD/JPY', short: 'USD/JPY', unit: 'fx-rate', fred: 'DEXJPUS' })
    }),
    Object.freeze({
        id: 'curve', label: 'US 2Y and US 10Y', desk: 'Rates',
        a: Object.freeze({ id: 'us2y', name: 'the US 2-year yield', short: 'US 2Y', unit: 'percent', fred: 'DGS2' }),
        b: Object.freeze({ id: 'us10y', name: 'the US 10-year yield', short: 'US 10Y', unit: 'percent', fred: 'DGS10' })
    }),
    Object.freeze({
        id: 'fx-cross', label: 'EUR/USD and GBP/USD', desk: 'FX',
        a: Object.freeze({ id: 'eurusd', name: 'EUR/USD', short: 'EUR/USD', unit: 'fx-rate', fred: 'DEXUSEU' }),
        b: Object.freeze({ id: 'gbpusd', name: 'GBP/USD', short: 'GBP/USD', unit: 'fx-rate', fred: 'DEXUSUK' })
    })
]);

export function pairById(id) {
    return PAIRS.find(function (pair) { return pair.id === id; }) || PAIRS[0];
}

// Ten years of weekly changes: long enough for windows up to two years to slide a long way.
export const YEARS = 10;
export const FREQUENCY = 'weekly';
export const WINDOW = Object.freeze({ min: 13, max: 104, step: 1, initial: 26 });
export const DEFAULT_PAIR = 'fx-rates';

// The worked example: eight weeks of changes, constructed so that the link reverses halfway and
// every step can be done by hand. Not observations. Checked against pandas and scipy
// (test/fixtures/econometrics).
export const WORKED = Object.freeze({
    x: Object.freeze([4, -2, 6, -4, 3, -5, 1, -3]),
    y: Object.freeze([0.3, -0.2, 0.2, -0.3, -0.3, 0.3, -0.1, 0.1]),
    window: 4
});

function centred(values) {
    const mean = values.reduce(function (sum, value) { return sum + value; }, 0) / values.length;
    return values.map(function (value) { return value - mean; });
}

// The sums behind r, for the calculation steps: S_xy, S_xx, S_yy around the sample means.
export function sums(x, y) {
    const dx = centred(x);
    const dy = centred(y);
    let sxy = 0;
    let sxx = 0;
    let syy = 0;
    dx.forEach(function (value, index) {
        sxy += value * dy[index];
        sxx += value * value;
        syy += dy[index] * dy[index];
    });
    return { sxy: sxy, sxx: sxx, syy: syy };
}

// Calendar position of a period key, in fractional years, for a time axis with year ticks.
export function yearPosition(key) {
    const time = Date.parse(key + 'T00:00:00Z');
    const year = new Date(time).getUTCFullYear();
    const start = Date.UTC(year, 0, 1);
    return year + (time - start) / (Date.UTC(year + 1, 0, 1) - start);
}

// The full-sample correlation of one pair and its rolling correlation for a window of `window`
// changes. a, b: [{ date, value }] ascending; today: ISO date the ten years end on.
export function rollingAnalysis(pair, a, b, { window, today }) {
    const from = shiftDate(today, { years: YEARS });
    const within = function (points) { return points.filter(function (point) { return point.date >= from && point.date <= today; }); };
    const changes = pairChanges({ points: within(a), unit: pair.a.unit }, { points: within(b), unit: pair.b.unit }, FREQUENCY);
    const n = changes.x.length;
    const r = pearson(changes.x, changes.y);
    const rolling = r === null || n < window ? [] : rollingCorrelation(changes.keys, changes.x, changes.y, window);
    const band = r === null ? null : fisherInterval(r, window);
    const outside = band ? rolling.filter(function (point) { return point.r < band.lower || point.r > band.upper; }).length : 0;
    let low = null;
    let high = null;
    rolling.forEach(function (point) {
        if (!low || point.r < low.r) low = point;
        if (!high || point.r > high.r) high = point;
    });
    return {
        pair: pair,
        window: window,
        from: from,
        keys: changes.keys,
        x: changes.x,
        y: changes.y,
        n: n,
        firstKey: changes.firstKey,
        lastKey: changes.lastKey,
        r: r,
        interval: fisherInterval(r, n),
        sums: r === null ? null : sums(changes.x, changes.y),
        rolling: rolling,
        mean: meanRolling(rolling),
        band: band,
        outside: outside,
        share: rolling.length ? outside / rolling.length : null,
        low: low,
        high: high,
        signChanges: rolling.filter(function (point) { return r !== null && Math.sign(point.r) !== Math.sign(r) && point.r !== 0; }).length
    };
}

// Numbers for prose (true minus sign) and for formulas (ASCII hyphen; texNumber converts).
export function fixed(value, decimals) {
    if (value === null || value === undefined || !Number.isFinite(value)) return '—';
    const text = value.toFixed(decimals);
    return Number(text) === 0 ? (0).toFixed(decimals) : text.replace('-', MINUS);
}

function tex(value, decimals) {
    return texNumber(fixed(value, decimals));
}

function weekEnding(key) {
    return 'the week ending ' + formatObservationDate(key);
}

// How the share of windows outside the band compares with the roughly 5% a constant correlation
// would give. The cut-offs are descriptive conventions for the wording only, not a test.
function shareWords(share) {
    if (share <= 0.1) return 'not far from';
    if (share <= 0.2) return 'above';
    return 'far above';
}

// The written reading of one result, generated only from its statistics. Returns sentences.
export function describeRolling(result) {
    if (result.r === null) return ['There are too few common observations in this sample for a correlation.'];
    if (!result.rolling.length) return ['The sample has fewer changes than the window, so there is no rolling correlation to show.'];
    const sentences = [];
    sentences.push('Over the full sample, ' + result.n + ' weekly changes (' + formatObservationDate(result.firstKey) + ' – '
        + formatObservationDate(result.lastKey) + '), the correlation is \\(r = ' + tex(result.r, 2) + '\\), with a 95% interval of \\('
        + tex(result.interval.lower, 2) + '\\) to \\(' + tex(result.interval.upper, 2) + '\\).');
    sentences.push('With a ' + result.window + '-week window, the rolling correlation ranged from \\(' + tex(result.low.r, 2) + '\\) in '
        + weekEnding(result.low.key) + ' to \\(' + tex(result.high.r, 2) + '\\) in ' + weekEnding(result.high.key)
        + '. Its average, \\(' + tex(result.mean, 2) + '\\), is not the full-sample \\(r\\): each window measures deviations from its own averages.');
    const percent = Math.round(result.share * 100);
    sentences.push('Had the correlation stayed at \\(' + tex(result.r, 2) + '\\) throughout, a ' + result.window + '-week window would give a value between \\('
        + tex(result.band.lower, 2) + '\\) and \\(' + tex(result.band.upper, 2) + '\\) about 95% of the time. ' + percent + '% of the '
        + result.rolling.length + ' windows fall outside that band, ' + shareWords(result.share) + ' the roughly 5% that sampling alone would give. '
        + (result.share > 0.1
            ? 'That is hard to put down to sampling noise alone: the relationship itself appears to have changed during the sample.'
            : 'On this evidence the wandering of the rolling line is largely what sampling noise around a steady relationship would produce.'));
    sentences.push(result.signChanges
        ? result.signChanges + ' of the windows have the opposite sign to the full sample.'
        : 'Every window has the same sign as the full sample.');
    return sentences;
}

// The full-sample calculation and the band, step by step, as display equations with the sample's numbers.
export function calculationSteps(result) {
    const s = result.sums;
    const z = Math.atanh(result.r);
    const halfN = 1.96 / Math.sqrt(result.n - 3);
    const halfW = 1.96 / Math.sqrt(result.window - 3);
    // Two or three lines each, so every step fits a 375 px screen (CLAUDE.md §6B).
    return [
        '\\begin{aligned} r &= \\frac{S_{xy}}{\\sqrt{S_{xx} S_{yy}}} \\\\ &= \\frac{' + tex(s.sxy, 1) + '}{\\sqrt{' + tex(s.sxx, 0) + ' \\times ' + tex(s.syy, 1) + '}} \\\\ &= ' + tex(result.r, 3) + ' \\end{aligned}',
        '\\begin{aligned} z &= \\tfrac{1}{2} \\ln \\frac{1 + r}{1 - r} \\\\ &= ' + tex(z, 3) + ' \\end{aligned}',
        '\\begin{aligned} &\\tanh\\!\\Big(z \\pm \\frac{1.96}{\\sqrt{N - 3}}\\Big) \\\\ &\\quad = \\tanh(' + tex(z, 3) + ' \\pm ' + tex(halfN, 3) + ') \\\\ &\\quad = [' + tex(result.interval.lower, 3) + ',\\ ' + tex(result.interval.upper, 3) + '] \\end{aligned}',
        '\\begin{aligned} &\\tanh\\!\\Big(z \\pm \\frac{1.96}{\\sqrt{w - 3}}\\Big) \\\\ &\\quad = \\tanh(' + tex(z, 3) + ' \\pm ' + tex(halfW, 3) + ') \\\\ &\\quad = [' + tex(result.band.lower, 3) + ',\\ ' + tex(result.band.upper, 3) + '] \\end{aligned}'
    ];
}

// The same pair on the Analysis page: ten years, weekly, with its horizons and calendar years.
export function analysisHref(pair) {
    return '/markets/analysis/?s=' + pair.a.id + ',' + pair.b.id + '&p=10y&f=w&t=changes';
}

function segmented(label, options, onChoose) {
    const buttons = options.map(function (option) {
        const button = h('button', { type: 'button', className: 'range__button', 'aria-pressed': 'false', dataset: { choice: option.id }, text: option.label });
        button.addEventListener('click', function () { onChoose(option.id); });
        return button;
    });
    return {
        element: h('div', { className: 'lab__control' }, [
            h('span', { className: 'lab__control-label', text: label }),
            h('div', { className: 'range', role: 'group', 'aria-label': label }, buttons)
        ]),
        select: function (id) {
            buttons.forEach(function (button) { button.setAttribute('aria-pressed', String(button.dataset.choice === id)); });
        }
    };
}

// Mounts the lab in container. options (for tests): fetchImpl, now, doc, location.
export function mountRollingCorrelationLab(container, options = {}) {
    const doc = options.doc || globalThis.document;
    const location = options.location || globalThis.location;
    const now = options.now || Date.now;
    const today = isoDate(now());
    const from = shiftDate(today, { years: YEARS });
    const state = { pair: DEFAULT_PAIR, window: WINDOW.initial };
    const loaded = new Map();
    let result = null;
    let client = null;
    let request = 0;

    const pairControl = segmented('Pair', PAIRS, function (id) { state.pair = id; load(); });
    const windowInput = h('input', { type: 'range', id: 'lab-window', min: WINDOW.min, max: WINDOW.max, step: WINDOW.step, value: String(WINDOW.initial), dataset: { rcWindow: '' } });
    windowInput.value = String(WINDOW.initial);
    const windowValue = h('output', { for: 'lab-window', className: 'lab__value', dataset: { rcWindowValue: '' } });
    const title = h('p', { className: 'lab__title', dataset: { rcTitle: '' } });
    const plot = h('div', { className: 'lab__plot', dataset: { rcPlot: '' } });
    const stats = h('dl', { className: 'lab__stats', dataset: { rcStats: '' } });
    const reading = h('div', { className: 'lab__reading', dataset: { rcReading: '' } });
    const why = h('p', { className: 'lab__caption', dataset: { rcWhy: '' } });
    const steps = h('div', { className: 'lab__steps', dataset: { rcSteps: '' } });
    const source = h('p', { className: 'lab__caption', dataset: { rcSource: '' } });
    const status = h('p', { className: 'lab__status', dataset: { rcStatus: '' }, text: 'Loading ten years of market data…' });
    const announcer = h('p', { className: 'visually-hidden', 'aria-live': 'polite', dataset: { labAnnouncer: '' } });

    container.replaceChildren(
        h('div', { className: 'lab__figure' }, [
            title,
            status,
            plot,
            h('p', { className: 'lab__legend' }, [
                h('span', { className: 'lab__key lab__key--line' }), ' rolling correlation ',
                h('span', { className: 'lab__key lab__key--dashed' }), ' full sample ',
                h('span', { className: 'lab__key lab__key--band' }), ' range from sampling alone, if the correlation were constant'
            ]),
            source
        ]),
        h('div', { className: 'lab__panel' }, [
            h('div', { className: 'lab__controls' }, [
                pairControl.element,
                h('label', { className: 'lab__control', for: 'lab-window' }, [
                    h('span', { className: 'lab__control-label', text: 'Window: weekly changes in each correlation' }), windowInput, windowValue
                ])
            ]),
            h('div', { className: 'lab__results' }, [
                h('p', { className: 'lab__result-label', text: 'The estimates' }),
                stats,
                reading,
                why
            ])
        ]),
        h('details', { className: 'lesson__details lab__details' }, [
            h('summary', { text: 'The calculation on this sample' }),
            steps
        ]),
        announcer
    );

    let stopPlot = null;

    function update() {
        pairControl.select(state.pair);
        windowValue.textContent = state.window + ' weeks';
        const pair = pairById(state.pair);
        const data = loaded.get(state.pair);
        if (!data) return;
        result = rollingAnalysis(pair, data.a.points, data.b.points, { window: state.window, today: today });
        render(data);
    }

    function render(data) {
        const pair = result.pair;
        title.replaceChildren('Correlation of weekly changes in ' + pair.a.short + ' and ' + pair.b.short + ': ', h('strong', { text: 'market data' }),
            ', ' + result.window + '-week rolling window');
        stats.replaceChildren.apply(stats, result.r === null ? [] : [
            ['Full sample \\(r\\)', fixed(result.r, 2)],
            ['95% interval', fixed(result.interval.lower, 2) + ' to ' + fixed(result.interval.upper, 2)],
            ['\\(N\\)', String(result.n)],
            ['Rolling range', result.low ? fixed(result.low.r, 2) + ' to ' + fixed(result.high.r, 2) : '—']
        ].map(function (row) {
            return h('div', null, [h('dt', { text: row[0] }), h('dd', { text: row[1] })]);
        }));
        reading.replaceChildren.apply(reading, describeRolling(result).map(function (sentence) { return h('p', { text: sentence }); }));
        const relationship = relationshipFor(pair.a.id, pair.b.id);
        why.replaceChildren(h('strong', { text: 'Why this pair. ' }), relationship.summary + ' ' + relationship.expected.text + ' ',
            h('a', { href: analysisHref(pair), dataset: { rcAnalysis: '' }, text: 'See this pair on the Analysis page' }), '.');
        steps.replaceChildren.apply(steps, result.r === null || !result.band ? [] : [
            h('p', { text: 'With \\(x_t\\) the weekly change in ' + pair.a.name + ' and \\(y_t\\) in ' + pair.b.name + ' (basis points for yields, per cent for exchange rates), \\(N = '
                + result.n + '\\) changes and a window of \\(w = ' + result.window + '\\): first the full-sample \\(r\\), then its 95% interval, then the band for one window, centred on the full-sample value.' })
        ].concat(calculationSteps(result).map(function (step) { return h('div', { className: 'equation', text: '\\[ ' + step + ' \\]' }); }), [
            h('p', { text: 'The worked example below follows the same steps with eight numbers you can check by hand.' })
        ]));
        const retrieved = [data.a.fetchedAt, data.b.fetchedAt].filter(Boolean).sort()[0];
        source.textContent = 'Source: FRED (' + pair.a.fred + ', ' + pair.a.short + '; ' + pair.b.fred + ', ' + pair.b.short + ')'
            + (retrieved ? ', retrieved ' + formatRetrievedAt(retrieved) : '') + '. Friday-to-Friday changes from end-of-week observations; nothing is interpolated.'
            + (pair.a.unit === 'fx-rate' || pair.b.unit === 'fx-rate' ? ' Exchange rates are the noon New York rates (H.10), published weekly, so the latest week may be missing.' : '');
        renderMath(container);
        draw();
        if (!stopPlot) stopPlot = observeWidth(plot, draw);
        announcer.textContent = result.r === null ? 'Too few observations for a correlation.'
            : pair.label + ', ' + result.window + '-week window: full-sample correlation ' + fixed(result.r, 2) + '; rolling correlation from '
                + (result.low ? fixed(result.low.r, 2) + ' to ' + fixed(result.high.r, 2) : 'none') + '.';
    }

    function draw() {
        if (!result || !result.rolling.length) { plot.replaceChildren(); return; }
        const first = yearPosition(result.firstKey);
        const last = yearPosition(result.lastKey);
        const frame = createPlot(plot, {
            xDomain: [first, last], yDomain: [-1, 1.15], height: plot.clientWidth && plot.clientWidth < 480 ? 280 : 340,
            xLabel: 'Week the window ends', yLabel: 'Correlation  r', yTickCount: 5,
            formatX: function (value) { return Number.isInteger(value) ? String(value) : ''; },
            formatY: function (value) { return fixed(value, 1); },
            label: 'Rolling ' + result.window + '-week correlation of weekly changes in ' + result.pair.a.short + ' and ' + result.pair.b.short + ', '
                + formatObservationDate(result.firstKey) + ' to ' + formatObservationDate(result.lastKey) + ', ranging from '
                + fixed(result.low.r, 2) + ' to ' + fixed(result.high.r, 2) + ', against the full-sample correlation of ' + fixed(result.r, 2)
                + ' and the band from ' + fixed(result.band.lower, 2) + ' to ' + fixed(result.band.upper, 2) + ' that sampling alone would give.'
        });
        const left = frame.margin.left;
        const right = frame.width - frame.margin.right;
        frame.plot.appendChild(svg('rect', {
            class: 'lab__band', x: left, width: right - left,
            y: frame.y(result.band.upper), height: frame.y(result.band.lower) - frame.y(result.band.upper)
        }));
        frame.plot.appendChild(svg('line', { class: 'lab__zero', x1: left, x2: right, y1: frame.y(0), y2: frame.y(0) }));
        frame.plot.appendChild(svg('line', { class: 'lab__ols', x1: left, x2: right, y1: frame.y(result.r), y2: frame.y(result.r) }));
        const d = result.rolling.map(function (point, index) {
            return (index ? 'L' : 'M') + frame.x(yearPosition(point.key)).toFixed(1) + ' ' + frame.y(point.r).toFixed(1);
        }).join(' ');
        frame.plot.appendChild(svg('path', { class: 'lab__path', d: d }));
    }

    function load() {
        update();
        const pair = pairById(state.pair);
        if (loaded.has(pair.id) || !client) return Promise.resolve(result);
        const current = ++request;
        status.textContent = 'Loading ten years of ' + pair.a.short + ' and ' + pair.b.short + '…';
        if (!status.isConnected) container.querySelector('.lab__figure').insertBefore(status, plot);
        return Promise.all([pair.a.id, pair.b.id].map(function (id) { return client.fetchSeries(id, { from: from, to: today }); })).then(function (responses) {
            loaded.set(pair.id, { a: responses[0], b: responses[1] });
            if (current !== request) return result;
            status.remove();
            update();
            return result;
        }).catch(function () {
            if (current === request) status.textContent = 'The market data could not be loaded, so the experiment cannot run. Try again later; the worked example below does not need it.';
            return null;
        });
    }

    windowInput.addEventListener('input', function () {
        state.window = Number(windowInput.value);
        update();
    });

    update();

    const endpoint = resolveEndpoint(doc, location);
    if (!endpoint) {
        status.textContent = 'The market-data service is not configured on this page, so the experiment cannot run. The worked example below does not need it.';
        return Promise.resolve(null);
    }
    client = new SeriesClient({ endpoint: seriesEndpointFor(endpoint, location.href), fetchImpl: options.fetchImpl });
    return load();
}
