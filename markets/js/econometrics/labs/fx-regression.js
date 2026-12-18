// Topic 2 lab: USD/JPY returns regressed on changes in the US–Japan 2-year yield differential,
// or on the US 2-year yield alone, for a chosen period and frequency, with the slope's interval,
// the slope year by year and the calculation on the sample (ROADMAP.md M8, topic 2; CLAUDE.md §6A).
//
// The differential (usjp2y) is FRED DGS2 minus the Ministry of Finance JGB 2-year yield on the same
// date, in bp, computed by the API (DECISIONS.md D-037). Its licence requires the MoF citation
// wherever the data appear: the lab shows the attribution the API returns.
import { pairChanges } from '../../analytics/correlation.js';
import { ols, regressionByYear } from '../../analytics/regression.js';
import { resolveEndpoint } from '../../dashboard.js';
import { isoDate, SeriesClient, seriesEndpointFor, shiftDate } from '../../data/seriesClient.js';
import { observeWidth } from '../../ui/charts.js';
import { h } from '../../ui/dom.js';
import { formatObservationDate, formatRetrievedAt, MINUS } from '../../ui/format.js';
import { renderMath, texNumber } from '../../ui/math.js';
import { createPlot, svg } from '../plot.js';

// The explained series, and the two specifications of the explanatory one. Units decide the
// changes: basis points for yields and spreads, percentage returns for the exchange rate
// (analytics/transforms.js).
export const SERIES = Object.freeze({
    y: Object.freeze({ id: 'usdjpy', name: 'USD/JPY', short: 'USD/JPY', unit: 'fx-rate' })
});

export const SPECIFICATIONS = Object.freeze([
    Object.freeze({
        id: 'differential', seriesId: 'usjp2y', unit: 'basis-points', label: 'US–Japan differential',
        name: 'the US–Japan 2-year yield differential', axis: 'Change in the US–Japan 2-year differential (bp)',
        move: 'widened', short: 'the differential'
    }),
    Object.freeze({
        id: 'us', seriesId: 'us2y', unit: 'percent', label: 'US 2-year yield only',
        name: 'the US 2-year yield alone', axis: 'Change in the US 2-year yield (bp)',
        move: 'rose', short: 'the US 2-year yield'
    })
]);

export function specificationById(id) {
    return SPECIFICATIONS.find(function (spec) { return spec.id === id; }) || SPECIFICATIONS[0];
}

export const PERIODS = Object.freeze([
    Object.freeze({ id: '1y', label: '1Y', years: 1 }),
    Object.freeze({ id: '5y', label: '5Y', years: 5 }),
    Object.freeze({ id: '10y', label: '10Y', years: 10 })
]);

export const FREQUENCIES = Object.freeze([
    Object.freeze({ id: 'daily', code: 'd', label: 'Daily', noun: 'day', adjective: 'daily' }),
    Object.freeze({ id: 'weekly', code: 'w', label: 'Weekly', noun: 'week', adjective: 'weekly' }),
    Object.freeze({ id: 'monthly', code: 'm', label: 'Monthly', noun: 'month', adjective: 'monthly' })
]);

export const DEFAULT_CHOICE = Object.freeze({ period: '5y', frequency: 'weekly', spec: 'differential' });

// A calendar year gets its own slope only with at least this many changes (as on the
// Analysis page, prepare.js MIN_CHANGES_PER_YEAR): fewer give an interval too wide to read.
export const MIN_CHANGES_PER_YEAR = 20;

// The worked example: six weeks of changes, constructed so that every step can be done by
// hand. Not observations. Checked against statsmodels (test/fixtures/econometrics).
export const WORKED = Object.freeze({
    yieldChanges: Object.freeze([-10, -6, -2, 2, 6, 10]),
    returns: Object.freeze([-0.6, -0.1, -0.3, 0.2, 0.5, 0.3])
});

function periodById(id) {
    return PERIODS.find(function (period) { return period.id === id; }) || PERIODS[1];
}

function frequencyById(id) {
    return FREQUENCIES.find(function (frequency) { return frequency.id === id; }) || FREQUENCIES[1];
}

// The regression for one choice of specification, period and frequency. xPoints: the explanatory
// series of the specification (the differential or the US 2-year yield); usdjpy: USD/JPY; both
// [{ date, value }] ascending, covering at least the longest period. today: ISO date the periods end on.
export function fxRegression(xPoints, usdjpy, { period, frequency, today, spec = DEFAULT_CHOICE.spec }) {
    const specification = specificationById(spec);
    const from = shiftDate(today, { years: periodById(period).years });
    const within = function (points) { return points.filter(function (point) { return point.date >= from && point.date <= today; }); };
    const changes = pairChanges(
        { points: within(xPoints), unit: specification.unit },
        { points: within(usdjpy), unit: SERIES.y.unit },
        frequency
    );
    const model = ols(changes.x, changes.y);
    return {
        spec: specification,
        period: periodById(period),
        frequency: frequencyById(frequency),
        from: from,
        keys: changes.keys,
        x: changes.x,
        y: changes.y,
        firstKey: changes.firstKey,
        lastKey: changes.lastKey,
        model: model,
        byYear: model ? regressionByYear(changes.keys, changes.x, changes.y, MIN_CHANGES_PER_YEAR) : []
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

function formatP(p) {
    return p < 0.001 ? '\\(p < 0.001\\)' : '\\(p = ' + tex(p, 3) + '\\)';
}

// The written reading of one result, generated only from its statistics. Returns sentences.
export function describeResult(result) {
    const model = result.model;
    if (!model) return ['There are too few common observations in this sample for a regression.'];
    const noun = result.frequency.noun;
    const adjective = result.frequency.adjective;
    const slope = model.slope;
    const direction = slope >= 0 ? 'rose' : 'fell';
    const sentences = [];
    sentences.push('Over these ' + model.n + ' ' + adjective + ' changes (' + formatObservationDate(result.firstKey) + ' – '
        + formatObservationDate(result.lastKey) + '), USD/JPY ' + direction + ' on average by \\(' + tex(Math.abs(slope), 3)
        + '\\%\\) for each basis point ' + result.spec.short + ' ' + result.spec.move + ': \\(\\hat{\\beta} = ' + tex(slope, 3) + '\\).');
    const ci = model.ciSlope;
    const coversZero = ci.lower <= 0 && ci.upper >= 0;
    sentences.push('Its 95% confidence interval runs from \\(' + tex(ci.lower, 3) + '\\) to \\(' + tex(ci.upper, 3) + '\\)'
        + (coversZero
            ? ', which includes zero: this sample cannot distinguish the slope from no relationship at all (\\(t = ' + tex(model.tSlope, 2) + '\\), ' + formatP(model.pSlope) + ').'
            : ' (\\(t = ' + tex(model.tSlope, 2) + '\\), ' + formatP(model.pSlope) + '). The interval describes the uncertainty from sampling alone, under the regression’s assumptions.'));
    const typicalX = model.sdX;
    sentences.push('A typical ' + adjective + ' move in ' + result.spec.short + ', one standard deviation or \\(s_x = ' + tex(typicalX, 1)
        + '\\) bp, goes with a USD/JPY move of \\(\\hat{\\beta} s_x = ' + tex(slope * typicalX, 2) + '\\%\\), against a typical USD/JPY move of \\(s_y = '
        + tex(model.sdY, 2) + '\\%\\). \\(R^2 = ' + tex(model.r2, 2) + '\\): the line accounts for ' + Math.round(model.r2 * 100)
        + '% of the ' + noun + '-to-' + noun + ' variation in USD/JPY in this sample, and leaves the rest to everything '
        + (result.spec.id === 'us' ? 'the US yield' : 'the differential') + ' does not capture.');
    return sentences;
}

// How the slope varied between calendar years. Returns sentences (empty with fewer than two years).
export function describeYears(result) {
    const years = result.byYear.filter(function (entry) { return entry.model; });
    if (!result.model) return [];
    if (years.length < 2) {
        return ['Too few calendar years have ' + MIN_CHANGES_PER_YEAR + ' or more ' + result.frequency.adjective
            + ' changes for a year-by-year comparison. Choose a longer period or a higher frequency.'];
    }
    const sorted = years.slice().sort(function (a, b) { return a.model.slope - b.model.slope; });
    const low = sorted[0];
    const high = sorted[sorted.length - 1];
    const zero = years.filter(function (entry) { return entry.model.ciSlope.lower <= 0 && entry.model.ciSlope.upper >= 0; });
    const omitted = result.byYear.filter(function (entry) { return !entry.model; }).map(function (entry) { return entry.year; });
    const sentences = ['Estimated within each calendar year, the slope ranged from \\(' + tex(low.model.slope, 3) + '\\) in ' + low.year
        + ' to \\(' + tex(high.model.slope, 3) + '\\) in ' + high.year + '.'
        + (omitted.length ? ' ' + omitted.join(' and ') + (omitted.length > 1 ? ' are' : ' is') + ' left out: fewer than ' + MIN_CHANGES_PER_YEAR + ' changes fall in the sample.' : '')];
    sentences.push(zero.length
        ? 'In ' + zero.length + ' of ' + years.length + ' years the interval includes zero. '
            + 'Each year has far fewer observations than the whole sample, so some of this variation is sampling noise; the rest is the relationship changing.'
        : 'In every year the interval excludes zero, but the slopes still differ: each year has far fewer observations than the whole sample, so some of the difference is sampling noise, and some is the relationship changing.');
    return sentences;
}

// The full-sample calculation, step by step, as display equations with the sample's numbers.
export function calculationSteps(model) {
    const se = model.seSlope;
    // Two lines each, so every step fits a 375 px screen (CLAUDE.md §6B).
    const twoLines = function (left, first, second) {
        return '\\begin{aligned} ' + left + ' &= ' + first + ' \\\\ &= ' + second + ' \\end{aligned}';
    };
    return [
        twoLines('\\hat{\\beta}', '\\frac{S_{xy}}{S_{xx}}', '\\frac{' + tex(model.sxy, 2) + '}{' + tex(model.sxx, 1) + '} = ' + tex(model.slope, 4)),
        '\\hat{\\alpha} = \\bar{y} - \\hat{\\beta}\\bar{x} = ' + tex(model.intercept, 4),
        twoLines('s', '\\sqrt{\\frac{\\RSS}{N - 2}}', '\\sqrt{\\frac{' + tex(model.rss, 2) + '}{' + model.df + '}} = ' + tex(model.residualSE, 4)),
        twoLines('\\SE(\\hat{\\beta})', '\\frac{s}{\\sqrt{S_{xx}}}', '\\frac{' + tex(model.residualSE, 4) + '}{\\sqrt{' + tex(model.sxx, 1) + '}} = ' + tex(se, 5)),
        't = \\frac{\\hat{\\beta}}{\\SE(\\hat{\\beta})} = ' + tex(model.tSlope, 2),
        '\\begin{aligned} &\\hat{\\beta} \\pm t^{*}\\,\\SE(\\hat{\\beta}) \\\\ &\\quad = ' + tex(model.slope, 4) + ' \\pm ' + tex(model.tCritical, 3) + ' \\times ' + tex(se, 5)
            + ' \\\\ &\\quad = [' + tex(model.ciSlope.lower, 4) + ',\\ ' + tex(model.ciSlope.upper, 4) + '] \\end{aligned}'
    ];
}

// A link that runs the same sample on the Analysis page. The Analysis page does not offer the
// differential yet, so only the US-yield specification has one.
export function analysisHref(result) {
    if (result.spec.id !== 'us') return null;
    return '/markets/analysis/?s=us2y,' + SERIES.y.id + '&p=' + result.period.id + '&f=' + result.frequency.code + '&t=levels';
}

// One sentence comparing the two specifications on the same period and frequency. Each keeps its
// own sample: the differential exists only on dates with both a US and a Japanese yield.
export function describeComparison(differential, usOnly) {
    if (!differential.model || !usOnly.model) return null;
    const d = differential.model;
    const u = usOnly.model;
    const gap = d.slope - u.slope;
    const relation = Math.abs(gap) < 0.1 * Math.max(Math.abs(d.slope), Math.abs(u.slope), 1e-9)
        ? 'close to'
        : gap > 0 ? 'larger than' : 'smaller than';
    return 'Same period and frequency, other specification: on the differential the slope is \\(' + tex(d.slope, 3)
        + '\\) (\\(R^2 = ' + tex(d.r2, 2) + '\\), ' + d.n + ' changes); on the US yield alone it is \\(' + tex(u.slope, 3)
        + '\\) (\\(R^2 = ' + tex(u.r2, 2) + '\\), ' + u.n + ' changes). The slope on the differential is ' + relation
        + ' the slope on the US yield alone.';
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
export function mountFxRegressionLab(container, options = {}) {
    const doc = options.doc || globalThis.document;
    const location = options.location || globalThis.location;
    const now = options.now || Date.now;
    const today = isoDate(now());
    const state = { period: DEFAULT_CHOICE.period, frequency: DEFAULT_CHOICE.frequency, spec: DEFAULT_CHOICE.spec };
    let data = null;
    let result = null;

    const specControl = segmented('Explanatory variable', SPECIFICATIONS, function (id) { state.spec = id; update(); });
    const periodControl = segmented('Period', PERIODS, function (id) { state.period = id; update(); });
    const frequencyControl = segmented('Frequency', FREQUENCIES, function (id) { state.frequency = id; update(); });
    const title = h('p', { className: 'lab__title', dataset: { fxTitle: '' } });
    const scatter = h('div', { className: 'lab__plot', dataset: { fxScatter: '' } });
    const yearsPlot = h('div', { className: 'lab__plot lab__plot--small', dataset: { fxYears: '' } });
    const stats = h('dl', { className: 'lab__stats', dataset: { fxStats: '' } });
    const reading = h('div', { className: 'lab__reading', dataset: { fxReading: '' } });
    const comparison = h('p', { className: 'lab__caption', dataset: { fxComparison: '' } });
    const specNote = h('p', { className: 'lab__caption', dataset: { fxSpecNote: '' } });
    const yearsReading = h('div', { className: 'lab__caption', dataset: { fxYearsReading: '' } });
    const steps = h('div', { className: 'lab__steps', dataset: { fxSteps: '' } });
    const source = h('p', { className: 'lab__caption', dataset: { fxSource: '' } });
    const status = h('p', { className: 'lab__status', dataset: { fxStatus: '' }, text: 'Loading the US and Japanese 2-year yields and USD/JPY…' });
    const announcer = h('p', { className: 'visually-hidden', 'aria-live': 'polite', dataset: { labAnnouncer: '' } });

    container.replaceChildren(
        h('div', { className: 'lab__figure' }, [
            title,
            status,
            scatter,
            h('p', { className: 'lab__legend' }, [
                h('span', { className: 'lab__key lab__key--point' }), ' one ', h('span', { dataset: { fxNoun: '' }, text: 'week' }), ' ',
                h('span', { className: 'lab__key lab__key--line' }), ' least-squares line'
            ]),
            source
        ]),
        h('div', { className: 'lab__panel' }, [
            h('div', { className: 'lab__controls' }, [specControl.element, periodControl.element, frequencyControl.element]),
            h('div', { className: 'lab__results' }, [
                h('p', { className: 'lab__result-label', text: 'The estimate' }),
                stats,
                reading,
                comparison,
                specNote
            ])
        ]),
        h('div', { className: 'lab__figure lab__figure--small' }, [
            h('p', { className: 'lab__title', text: 'The slope estimated within each calendar year, with its 95% interval' }),
            yearsPlot,
            yearsReading
        ]),
        h('details', { className: 'lesson__details lab__details' }, [
            h('summary', { text: 'The calculation on this sample' }),
            steps
        ]),
        announcer
    );

    let stopScatter = null;
    let stopYears = null;

    function compute(spec) {
        const xPoints = spec === 'us' ? data.us2y.points : data.usjp2y.points;
        return fxRegression(xPoints, data.usdjpy.points, { period: state.period, frequency: state.frequency, today: today, spec: spec });
    }

    function update() {
        specControl.select(state.spec);
        periodControl.select(state.period);
        frequencyControl.select(state.frequency);
        if (!data) return;
        result = compute(state.spec);
        render(compute(state.spec === 'us' ? 'differential' : 'us'));
    }

    function render(other) {
        const model = result.model;
        const spec = result.spec;
        title.replaceChildren('USD/JPY returns against changes in ' + spec.name + ': ', h('strong', { text: 'market data' }), ', with the least-squares line');
        container.querySelector('[data-fx-noun]').textContent = result.frequency.noun;
        stats.replaceChildren.apply(stats, model ? [
            ['Slope \\(\\hat{\\beta}\\)', fixed(model.slope, 3) + '% per bp'],
            ['95% interval', fixed(model.ciSlope.lower, 3) + ' to ' + fixed(model.ciSlope.upper, 3)],
            ['\\(R^2\\)', fixed(model.r2, 2)],
            ['\\(N\\)', String(model.n)]
        ].map(function (pair) {
            return h('div', null, [h('dt', { text: pair[0] }), h('dd', { text: pair[1] })]);
        }) : []);
        reading.replaceChildren.apply(reading, describeResult(result).map(function (sentence) { return h('p', { text: sentence }); }));
        const pair = spec.id === 'us' ? [other, result] : [result, other];
        comparison.textContent = describeComparison(pair[0], pair[1]) || '';
        const href = analysisHref(result);
        specNote.replaceChildren.apply(specNote, spec.id === 'us'
            ? ['This specification leaves Japanese yields out, so their moves sit in the error term. ', h('a', { href: href, dataset: { fxAnalysis: '' }, text: 'Run this sample on the Analysis page' }), '.']
            : ['The differential is the US 2-year yield minus the Japanese 2-year yield on the same date, in basis points. Each yield is taken at its own market’s close, about 15 hours apart.']);
        yearsReading.replaceChildren.apply(yearsReading, describeYears(result).map(function (sentence) { return h('p', { text: sentence }); }));
        steps.replaceChildren.apply(steps, model ? [
            h('p', { text: 'With \\(x_t\\) the change in ' + spec.short + ' in basis points and \\(y_t\\) the USD/JPY return in per cent, over the '
                + model.n + ' changes shown, and \\(t^{*}\\) the 97.5th percentile of the \\(t\\) distribution with \\(N - 2 = ' + model.df + '\\) degrees of freedom:' })
        ].concat(calculationSteps(model).map(function (step) { return h('div', { className: 'equation', text: '\\[ ' + step + ' \\]' }); }), [
            h('p', { text: 'The worked example below follows the same steps with six numbers you can check by hand.' })
        ]) : []);
        renderMath(container);
        drawScatter();
        drawYears();
        if (!stopScatter) stopScatter = observeWidth(scatter, drawScatter);
        if (!stopYears) stopYears = observeWidth(yearsPlot, drawYears);
        announcer.textContent = model
            ? spec.label + ', ' + result.period.label + ', ' + result.frequency.adjective + ': slope ' + fixed(model.slope, 3) + '% per basis point, R squared ' + fixed(model.r2, 2) + ', ' + model.n + ' changes.'
            : 'Too few observations for a regression.';
    }

    function drawScatter() {
        const model = result.model;
        if (!model) { scatter.replaceChildren(); return; }
        const spread = function (values) {
            const sorted = values.slice().sort(function (a, b) { return a - b; });
            return Math.max(Math.abs(sorted[0]), Math.abs(sorted[sorted.length - 1])) * 1.08 || 1;
        };
        const xMax = spread(result.x);
        const yMax = spread(result.y);
        const frame = createPlot(scatter, {
            xDomain: [-xMax, xMax], yDomain: [-yMax, yMax], height: scatter.clientWidth && scatter.clientWidth < 480 ? 300 : 360,
            xLabel: result.spec.axis, yLabel: 'USD/JPY return (%)',
            formatX: function (value) { return fixed(value, 0); },
            formatY: function (value) { return fixed(value, Math.abs(yMax) < 2 ? 1 : 0); },
            label: 'Scatter plot of ' + model.n + ' ' + result.frequency.adjective + ' USD/JPY returns against changes in ' + result.spec.name + ', '
                + formatObservationDate(result.firstKey) + ' to ' + formatObservationDate(result.lastKey) + ', with the least-squares line: slope '
                + fixed(model.slope, 3) + '% per basis point, R squared ' + fixed(model.r2, 2) + '.'
        });
        const radius = model.n > 600 ? 1.8 : model.n > 150 ? 2.6 : 3.4;
        const points = svg('g', { class: 'lab__points', 'aria-hidden': 'true' });
        result.x.forEach(function (value, index) {
            points.appendChild(svg('circle', { class: 'lab__point lab__point--market', cx: frame.x(value), cy: frame.y(result.y[index]), r: radius }));
        });
        frame.plot.appendChild(points);
        frame.plot.appendChild(svg('line', {
            class: 'lab__line', x1: frame.x(-xMax), y1: frame.y(model.intercept - model.slope * xMax),
            x2: frame.x(xMax), y2: frame.y(model.intercept + model.slope * xMax)
        }));
    }

    function drawYears() {
        const years = result.byYear.filter(function (entry) { return entry.model; });
        if (!result.model || years.length < 2) { yearsPlot.replaceChildren(); return; }
        const lows = years.map(function (entry) { return entry.model.ciSlope.lower; }).concat([0, result.model.slope]);
        const highs = years.map(function (entry) { return entry.model.ciSlope.upper; }).concat([0, result.model.slope]);
        const pad = (Math.max.apply(null, highs) - Math.min.apply(null, lows)) * 0.08 || 0.01;
        const first = Number(years[0].year);
        const last = Number(years[years.length - 1].year);
        const frame = createPlot(yearsPlot, {
            xDomain: [first - 0.6, last + 0.6], yDomain: [Math.min.apply(null, lows) - pad, Math.max.apply(null, highs) + pad], height: 240,
            xLabel: 'Calendar year', yLabel: 'Slope (% per bp)', xTickCount: years.length + 2,
            formatX: function (value) { return Number.isInteger(value) ? String(value) : ''; },
            formatY: function (value) { return fixed(value, 2); },
            label: 'The slope estimated in each calendar year from ' + years[0].year + ' to ' + years[years.length - 1].year
                + ', with 95% intervals, against the full-sample slope of ' + fixed(result.model.slope, 3) + '.'
        });
        const right = frame.width - frame.margin.right;
        frame.plot.appendChild(svg('line', { class: 'lab__zero', x1: frame.margin.left, x2: right, y1: frame.y(0), y2: frame.y(0) }));
        frame.plot.appendChild(svg('line', { class: 'lab__ols', x1: frame.margin.left, x2: right, y1: frame.y(result.model.slope), y2: frame.y(result.model.slope) }));
        const marks = svg('g', { 'aria-hidden': 'true' });
        years.forEach(function (entry) {
            const cx = frame.x(Number(entry.year));
            marks.appendChild(svg('line', { class: 'lab__interval', x1: cx, x2: cx, y1: frame.y(entry.model.ciSlope.lower), y2: frame.y(entry.model.ciSlope.upper) }));
            marks.appendChild(svg('circle', { class: 'lab__point', cx: cx, cy: frame.y(entry.model.slope), r: 4 }));
        });
        frame.plot.appendChild(marks);
    }

    update();

    const endpoint = resolveEndpoint(doc, location);
    if (!endpoint) {
        status.textContent = 'The market-data service is not configured on this page, so the experiment cannot run. The worked example below does not need it.';
        return Promise.resolve(null);
    }
    const client = new SeriesClient({ endpoint: seriesEndpointFor(endpoint, location.href), fetchImpl: options.fetchImpl });
    const from = shiftDate(today, { years: PERIODS[PERIODS.length - 1].years });
    const ids = ['usjp2y', 'us2y', SERIES.y.id];
    return Promise.all(ids.map(function (id) { return client.fetchSeries(id, { from: from, to: today }); })).then(function (responses) {
        data = { usjp2y: responses[0], us2y: responses[1], usdjpy: responses[2] };
        status.remove();
        // Every source is named; the MoF licence (PDL 1.0) requires its citation, which the API supplies.
        const retrieved = responses.map(function (response) { return response.fetchedAt; }).filter(Boolean).sort()[0];
        source.replaceChildren.apply(source, [
            h('span', { text: 'Sources: FRED (DGS2, the US 2-year yield; DEXJPUS, USD/JPY) and the Ministry of Finance, Japan (JGB 2-year yield)'
                + (retrieved ? ', retrieved ' + formatRetrievedAt(retrieved) : '') + '. End-of-period observations; nothing is interpolated. '
                + 'USD/JPY is the noon New York rate, published weekly, so the latest week may be missing. ' }),
            data.usjp2y.attribution ? h('span', { className: 'lab__attribution', dataset: { fxAttribution: '' }, text: data.usjp2y.attribution }) : null
        ].filter(Boolean));
        update();
        return result;
    }).catch(function () {
        status.textContent = 'The market data could not be loaded, so the experiment cannot run. Try again later; the worked example below does not need it.';
        return null;
    });
}
