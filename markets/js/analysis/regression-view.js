// The regression section of the Analysis page (ROADMAP.md M3.3; CLAUDE.md §6A).
// Shows the estimate, its uncertainty, the fit and the residuals, a plain-English
// reading that separates association from causation and prediction, checks on the
// assumptions behind the standard errors, and the whole calculation on this sample.
import { observeWidth, renderScatterChart, renderTimeSeriesChart } from '../ui/charts.js';
import { h } from '../ui/dom.js';
import { formatObservationDate, formatValue, MINUS } from '../ui/format.js';
import { prepareRegression } from './prepare.js';

// ---- Number formatting -------------------------------------------------------------

function withMinus(text) {
    return text.replace(/^-/, MINUS);
}

export function fixed(value, decimals) {
    if (value === null || value === undefined || !Number.isFinite(value)) return '—';
    const text = value.toFixed(decimals);
    return Number(text) === 0 ? (0).toFixed(decimals) : withMinus(text);
}

function signedFixed(value, decimals) {
    const text = fixed(value, decimals);
    return value > 0 && Number(value.toFixed(decimals)) !== 0 ? '+' + text : text;
}

// Decimals that show a coefficient to the precision its standard error supports:
// two significant figures of the standard error, between 1 and 6 decimals.
export function decimalsFor(standardError) {
    if (!standardError || !Number.isFinite(standardError)) return 2;
    return Math.max(1, Math.min(6, 1 - Math.floor(Math.log10(standardError))));
}

// Up to six significant figures, for the step-by-step working.
function precise(value) {
    if (!Number.isFinite(value)) return '—';
    if (value === 0) return '0';
    const magnitude = Math.floor(Math.log10(Math.abs(value)));
    // Trailing zeros are dropped: a 5 bp change reads "5", not "5.00000".
    return fixed(value, Math.max(0, Math.min(10, 5 - magnitude))).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
}

export function formatP(p) {
    if (p === null || p === undefined || !Number.isFinite(p)) return '—';
    return p < 0.001 ? '< 0.001' : fixed(p, 3);
}

// "p < 0.001" or "p = 0.031"
function pPhrase(p) {
    return p < 0.001 ? 'p < 0.001' : 'p = ' + fixed(p, 3);
}

// ---- Units -------------------------------------------------------------------------

// How a move in x is scaled when the slope is put into words: 10 bp for yields, 1% for prices.
function xStep(prepared) {
    return prepared.xMeasure.unit === 'bp' ? 10 : 1;
}

function xStepText(prepared) {
    return prepared.xMeasure.unit === 'bp' ? '10 bp' : '1 percentage point';
}

function yAmount(prepared, value, decimals) {
    return fixed(Math.abs(value), decimals) + (prepared.yMeasure.unit === 'bp' ? ' bp' : ' percentage points');
}

function measureName(indicator, measure) {
    return indicator.shortName + ' ' + measure.noun;
}

function unitText(measure) {
    return measure.unit === 'bp' ? 'bp' : '%';
}

// ---- Readings ----------------------------------------------------------------------

// A plain-English reading of the regression (CLAUDE.md §6A: statistics with their
// sample, an interpretation and its limits; no verdicts).
export function describeRegression(prepared) {
    const model = prepared.model;
    const noun = prepared.frequency.noun;
    const x = prepared.x.shortName;
    const y = prepared.y.shortName;
    const xName = 'the ' + measureName(prepared.x, prepared.xMeasure);
    const yName = 'the ' + measureName(prepared.y, prepared.yMeasure);
    if (!model) {
        return ['There are too few common ' + noun + 's to estimate a line for ' + y + ' on ' + x + '.'];
    }
    const step = xStep(prepared);
    const effect = model.slope * step;
    const low = model.ciSlope.lower * step;
    const high = model.ciSlope.upper * step;
    const decimals = Math.max(1, decimalsFor(model.seSlope * step));
    const sentences = [];

    sentences.push('Estimated by ordinary least squares on ' + model.n + ' ' + prepared.frequency.id + ' changes from '
        + formatObservationDate(prepared.firstKey) + ' to ' + formatObservationDate(prepared.lastKey)
        + ': each ' + noun + ', ' + yName + ' (y) is set against ' + xName + ' (x).');

    sentences.push('Slope: in this sample, a ' + noun + ' in which ' + xName + ' was ' + xStepText(prepared) + ' higher was, on average, a '
        + noun + ' in which ' + yName + ' was ' + yAmount(prepared, effect, decimals) + ' ' + (effect >= 0 ? 'higher' : 'lower')
        + ' (95% interval ' + signedFixed(low, decimals) + ' to ' + signedFixed(high, decimals) + (prepared.yMeasure.unit === 'bp' ? ' bp' : ' percentage points') + ').');

    if (model.pSlope !== null) {
        const includesZero = model.ciSlope.lower <= 0 && model.ciSlope.upper >= 0;
        sentences.push('The slope’s t-statistic is ' + fixed(model.tSlope, 2) + ' (' + pPhrase(model.pSlope) + '). '
            + (model.pSlope < 0.001
                ? 'If the true slope were zero and the assumptions below held, an estimate this far from zero would arise less than 0.1% of the time.'
                : 'If the true slope were zero and the assumptions below held, an estimate at least this far from zero would arise about '
                    + (model.pSlope * 100 < 1 ? fixed(model.pSlope * 100, 1) : String(Math.round(model.pSlope * 100))) + '% of the time.')
            + (includesZero ? ' The 95% interval includes zero, so this sample cannot distinguish the slope from zero.' : ''));
    }

    if (model.r2 !== null) {
        sentences.push('R² = ' + fixed(model.r2, 2) + ': the line accounts for about ' + Math.round(model.r2 * 100) + '% of the '
            + noun + '-to-' + noun + ' variation in ' + yName + ' in this sample, and leaves about ' + (100 - Math.round(model.r2 * 100))
            + '% in the residuals: other influences and noise. With one explanatory series, R² is the square of the correlation (r = '
            + fixed(prepared.r, 2) + ').');
    }

    const yMeta = prepared.yMeasure.meta;
    sentences.push('The residual standard error, ' + formatValue(yMeta, model.residualSE) + ', is the size of a typical miss: how far '
        + yName + ' usually sat from the line. The intercept, ' + formatValue({ unit: yMeta.unit, decimals: Math.max(2, decimalsFor(model.seIntercept)) }, model.intercept)
        + ', is the fitted ' + measureName(prepared.y, prepared.yMeasure) + ' in a ' + noun + ' when ' + x + ' did not change ('
        + pPhrase(model.pIntercept) + '); for changes it is usually small and of little interest.');

    sentences.push('This is an association in this sample. It does not show that ' + x + ' moves ' + y
        + ': both can respond to the same drivers, such as expected monetary policy, growth expectations, risk appetite and capital flows. '
        + 'Nor is it a forecast: x and y are measured over the same ' + noun + 's, so the line describes how they moved together, not what '
        + y + ' will do next, and the slope can change as market conditions change.');
    return sentences;
}

// Checks on the assumptions behind the conventional standard errors, using this sample
// where it can (CLAUDE.md §6A: never conceal a material limitation).
export function describeAssumptions(prepared) {
    const model = prepared.model;
    if (!model) return [];
    const noun = prepared.frequency.noun;
    const items = [];
    const rho = model.residualAutocorrelation;
    const band = 2 / Math.sqrt(model.n);
    if (rho !== null) {
        items.push(Math.abs(rho) > band
            ? 'Uncorrelated errors: the lag-1 autocorrelation of the residuals is ' + fixed(rho, 2) + ', outside the rough ±'
                + fixed(band, 2) + ' range expected by chance with N = ' + model.n + '. One ' + noun + '’s miss tells you something about the next, '
                + 'so the effective sample is smaller than N: the standard errors are probably too small, the intervals too narrow and the p-values too small.'
            : 'Uncorrelated errors: the lag-1 autocorrelation of the residuals is ' + fixed(rho, 2) + ', inside the rough ±'
                + fixed(band, 2) + ' range expected by chance with N = ' + model.n + '. That does not show autocorrelation, though it cannot rule out other kinds of dependence.');
    }
    items.push('Constant variance: the standard errors assume the residuals are equally spread throughout the sample. Market changes rarely are; '
        + 'look in the residual chart for calm and turbulent stretches. Where the spread changes, the standard errors are unreliable, usually too small.');
    items.push('Exogeneity: x is assumed to be unrelated to everything left in the residual. Here both series respond to the same news, so the slope mixes '
        + 'any effect of ' + prepared.x.shortName + ' with the effect of shared drivers. It is not a causal estimate.');
    items.push('Linearity and outliers: the model is a straight line, and squaring the residuals gives a few extreme ' + noun
        + 's a large pull on it. Check the scatter plot for points far from the others.');
    items.push(prepared.frequency.id === 'daily'
        ? 'Timing: daily FRED values are recorded at different times of day (FX at noon in New York, Treasury yields at the close), so a day’s news can land in different days’ changes for x and y. Weekly data reduce this.'
        : 'Overlap: each change covers its own ' + noun + ', with no overlap. Overlapping changes, such as monthly moves sampled every week, would be autocorrelated by construction and make these standard errors far too small.');
    items.push('Robust standard errors, which allow for changing variance and autocorrelation, come in a later update. Until then, read the intervals and p-values as approximate.');
    return items;
}

// What a rise in each FX series means, and why the quote direction changes the sign of β.
const QUOTES = Object.freeze({
    eurusd: 'EUR/USD is US dollars per euro, so a rise means a weaker dollar',
    gbpusd: 'GBP/USD is US dollars per pound, so a rise means a weaker dollar',
    usdjpy: 'USD/JPY is yen per US dollar, so a rise means a stronger dollar',
    usdbroad: 'the broad dollar index rises when the dollar strengthens'
});

export function describeQuotation(prepared) {
    const notes = [prepared.y, prepared.x].map(function (indicator) { return QUOTES[indicator.id]; }).filter(Boolean);
    if (!notes.length) return null;
    const text = notes.join('; ');
    return 'Quotation matters: ' + text + '. Turning a quote over (EUR/USD into USD/EUR, say) reverses the sign of its returns '
        + '(exactly for log returns, very nearly for percentage returns), so it reverses the sign of the slope, not the relationship.';
}

// ---- Rendering ---------------------------------------------------------------------

function statsTable(prepared) {
    const model = prepared.model;
    const rows = [
        { name: 'Intercept (α)', estimate: model.intercept, se: model.seIntercept, t: model.tIntercept, p: model.pIntercept, ci: model.ciIntercept },
        { name: 'Slope (β)', estimate: model.slope, se: model.seSlope, t: model.tSlope, p: model.pSlope, ci: model.ciSlope }
    ];
    return h('div', { className: 'analysis__table-wrap' }, [
        h('table', { className: 'analysis__table analysis__coefficients', dataset: { regressionCoefficients: '' } }, [
            h('caption', { text: 'Estimated coefficients, with conventional OLS standard errors' }),
            h('thead', null, [h('tr', null, ['', 'Estimate', 'Std error', 't', 'p-value', '95% interval'].map(function (label, index) {
                return h('th', { scope: 'col', className: index ? 'num' : '', text: label });
            }))]),
            h('tbody', null, rows.map(function (row) {
                const decimals = decimalsFor(row.se);
                return h('tr', null, [
                    h('th', { scope: 'row', text: row.name }),
                    h('td', { className: 'num', text: fixed(row.estimate, decimals) }),
                    h('td', { className: 'num', text: fixed(row.se, decimals) }),
                    h('td', { className: 'num', text: fixed(row.t, 2) }),
                    h('td', { className: 'num', text: formatP(row.p) }),
                    h('td', { className: 'num', text: fixed(row.ci.lower, decimals) + ' to ' + fixed(row.ci.upper, decimals) })
                ]);
            }))
        ])
    ]);
}

export function equationText(prepared) {
    const model = prepared.model;
    const slopeDecimals = decimalsFor(model.seSlope);
    const interceptDecimals = decimalsFor(model.seIntercept);
    return measureName(prepared.y, prepared.yMeasure) + ' (' + unitText(prepared.yMeasure) + ') = '
        + fixed(model.intercept, interceptDecimals) + (model.slope < 0 ? ' − ' : ' + ') + fixed(Math.abs(model.slope), slopeDecimals)
        + ' × ' + measureName(prepared.x, prepared.xMeasure) + ' (' + unitText(prepared.xMeasure) + ') + residual';
}

// The calculation on this sample, step by step, so a student can reproduce it.
function workedCalculation(prepared) {
    const model = prepared.model;
    const xs = prepared.xValues;
    const ys = prepared.yValues;
    const shown = Math.min(5, model.n);
    const xu = unitText(prepared.xMeasure);
    const yu = unitText(prepared.yMeasure);
    const head = ['Period', 'x (' + xu + ')', 'y (' + yu + ')', 'x − x̄', 'y − ȳ', '(x − x̄)(y − ȳ)', '(x − x̄)²', 'fitted ŷ', 'residual e'];
    const rows = [];
    for (let index = 0; index < shown; index += 1) {
        const dx = xs[index] - model.meanX;
        const dy = ys[index] - model.meanY;
        rows.push(h('tr', null, [h('th', { scope: 'row', text: prepared.keys[index] })].concat([
            xs[index], ys[index], dx, dy, dx * dy, dx * dx, model.fitted[index], model.residuals[index]
        ].map(function (value) { return h('td', { className: 'num', text: precise(value) }); }))));
    }
    const steps = [
        ['Averages', 'x̄ = ' + precise(model.meanX) + ' ' + xu + ', ȳ = ' + precise(model.meanY) + ' ' + yu + ' (each sum divided by N = ' + model.n + ').'],
        ['Sums of deviations', 'Sxy = Σ(x − x̄)(y − ȳ) = ' + precise(model.sxy) + ' and Sxx = Σ(x − x̄)² = ' + precise(model.sxx) + '.'],
        ['Slope and intercept', 'β = Sxy / Sxx = ' + precise(model.sxy) + ' / ' + precise(model.sxx) + ' = ' + precise(model.slope)
            + '; α = ȳ − β·x̄ = ' + precise(model.meanY) + ' − ' + precise(model.slope) + ' × ' + precise(model.meanX) + ' = ' + precise(model.intercept) + '.'],
        ['Fitted values and residuals', 'For each period, ŷ = α + β·x and e = y − ŷ (the first rows are in the table). The residuals add up to zero.'],
        ['R²', 'RSS = Σe² = ' + precise(model.rss) + '; TSS = Σ(y − ȳ)² = ' + precise(model.tss) + '; R² = 1 − RSS / TSS = ' + precise(model.r2) + '.'],
        ['Residual standard error', 's = √(RSS / (N − 2)) = √(' + precise(model.rss) + ' / ' + model.df + ') = ' + precise(model.residualSE) + ' ' + yu + '.'],
        ['Standard errors', 'SE(β) = s / √Sxx = ' + precise(model.seSlope) + '; SE(α) = s × √(1/N + x̄² / Sxx) = ' + precise(model.seIntercept) + '.'],
        ['t-statistic and p-value', 't = β / SE(β) = ' + precise(model.tSlope) + '; p = the probability that a t distribution with ' + model.df
            + ' degrees of freedom is at least ' + fixed(Math.abs(model.tSlope), 2) + ' away from zero = ' + (model.pSlope < 1e-6 ? model.pSlope.toExponential(2).replace('-', MINUS) : precise(model.pSlope)) + '.'],
        ['95% interval', 'The critical value t* (97.5th percentile of t with ' + model.df + ' degrees of freedom) is ' + precise(model.tCritical)
            + '; β ± t* × SE(β) = ' + precise(model.ciSlope.lower) + ' to ' + precise(model.ciSlope.upper) + '.']
    ];
    const csv = ['period,x_' + (xu === 'bp' ? 'bp' : 'pct') + ',y_' + (yu === 'bp' ? 'bp' : 'pct') + ',fitted,residual']
        .concat(prepared.keys.map(function (key, index) {
            return [key, xs[index], ys[index], model.fitted[index], model.residuals[index]].join(',');
        })).join('\n') + '\n';
    return h('details', { className: 'analysis__data analysis__working', dataset: { regressionWorking: '' } }, [
        h('summary', { text: 'The calculation, step by step, on this sample' }),
        h('p', { className: 'analysis__note', text: 'x is ' + measureName(prepared.x, prepared.xMeasure) + ' and y is '
            + measureName(prepared.y, prepared.yMeasure) + ', per ' + prepared.frequency.noun + '. The first ' + shown + ' of '
            + model.n + ' rows; the download has them all, so every figure below can be reproduced in a spreadsheet.' }),
        h('div', { className: 'analysis__table-wrap' }, [
            h('table', { className: 'analysis__table' }, [
                h('thead', null, [h('tr', null, head.map(function (label, index) { return h('th', { scope: 'col', className: index ? 'num' : '', text: label }); }))]),
                h('tbody', null, rows)
            ])
        ]),
        h('ol', { className: 'analysis__steps' }, steps.map(function (item) {
            return h('li', null, [h('strong', { text: item[0] + '. ' }), item[1]]);
        })),
        h('a', {
            className: 'analysis__download',
            href: 'data:text/csv;charset=utf-8,' + encodeURIComponent(csv),
            download: 'vernacchio-regression-' + prepared.y.id + '-on-' + prepared.x.id + '-' + prepared.frequency.id + '.csv',
            text: 'Download x, y, fitted values and residuals (CSV)'
        })
    ]);
}

function signed(meta, value) {
    return (value > 0 ? '+' : '') + formatValue(meta, value);
}

// Renders the section into `output`. roles: { y, x }; onRoles([y, x]) changes them.
// Returns functions that disconnect the charts' resize observers.
export function renderRegression(output, series, { frequency, roles, onRoles }) {
    const observers = [];
    const prepared = prepareRegression(series, { frequency: frequency, y: roles.y, x: roles.x });
    const noun = prepared.frequency.noun;
    const section = h('section', { className: 'analysis__correlation analysis__regression', dataset: { regression: '' }, 'aria-labelledby': 'regression-title' }, [
        h('h2', { id: 'regression-title', className: 'analysis__heading', text: 'Regression of changes' }),
        h('p', { className: 'analysis__note', text: 'A straight line fitted by ordinary least squares (OLS): how much, on average, one series’ '
            + prepared.frequency.id + ' change has differed per unit change in another’s. The pair is aligned on its own, as for its correlation above. '
            + 'See “Regression, step by step” below for what each figure means.' })
    ]);
    output.appendChild(section);

    // Which series explains which.
    const options = function (selected) {
        return series.map(function (item) {
            const option = h('option', { value: item.indicator.id, text: item.indicator.shortName });
            option.selected = item.indicator.id === selected;
            return option;
        });
    };
    const ySelect = h('select', { id: 'regression-y', dataset: { regressionY: '' } }, options(roles.y));
    const xSelect = h('select', { id: 'regression-x', dataset: { regressionX: '' } }, options(roles.x));
    ySelect.addEventListener('change', function () {
        onRoles([ySelect.value, ySelect.value === roles.x ? roles.y : roles.x]);
    });
    xSelect.addEventListener('change', function () {
        onRoles([xSelect.value === roles.y ? roles.x : roles.y, xSelect.value]);
    });
    const swap = h('button', { type: 'button', className: 'range__button analysis__swap', dataset: { regressionSwap: '' }, text: 'Swap y and x' });
    swap.addEventListener('click', function () { onRoles([roles.x, roles.y]); });
    section.appendChild(h('div', { className: 'analysis__correlation-controls' }, [
        h('label', { className: 'analysis__date', for: 'regression-y' }, [h('span', { text: 'Explain (y, dependent)' }), ySelect]),
        h('label', { className: 'analysis__date', for: 'regression-x' }, [h('span', { text: 'Using (x, explanatory)' }), xSelect]),
        swap
    ]));

    const model = prepared.model;
    const title = prepared.y.name + ' ' + prepared.yMeasure.noun + ', explained by the ' + prepared.x.name + ' ' + prepared.xMeasure.noun;
    section.appendChild(h('h3', { className: 'analysis__subheading', text: title }));
    if (!model || model.n < 10) {
        section.appendChild(h('p', { className: 'analysis__message', text: 'There are too few common ' + noun + 's ('
            + (model ? model.n : prepared.xValues.length) + ' changes) for a meaningful regression. Choose a longer period or a higher frequency.' }));
        return observers;
    }

    section.appendChild(h('p', { className: 'analysis__formula analysis__equation', dataset: { regressionEquation: '' }, text: equationText(prepared) }));
    section.appendChild(h('dl', { className: 'analysis__stats', dataset: { regressionStats: '' } }, [
        h('div', null, [h('dt', { text: 'R²' }), h('dd', { text: fixed(model.r2, 2) })]),
        h('div', null, [h('dt', { text: 'N (changes)' }), h('dd', { text: String(model.n) })]),
        h('div', null, [h('dt', { text: 'Degrees of freedom' }), h('dd', { text: String(model.df) })]),
        h('div', null, [h('dt', { text: 'Residual std error' }), h('dd', { text: formatValue(prepared.yMeasure.meta, model.residualSE) })]),
        h('div', null, [h('dt', { text: 'Period' }), h('dd', { text: formatObservationDate(prepared.firstKey) + ' – ' + formatObservationDate(prepared.lastKey) })])
    ]));
    section.appendChild(statsTable(prepared));
    section.appendChild(h('div', { className: 'analysis__reading', dataset: { regressionReading: '' } }, describeRegression(prepared).map(function (sentence) {
        return h('p', { text: sentence });
    })));
    const quotation = describeQuotation(prepared);
    if (quotation) section.appendChild(h('p', { className: 'analysis__note', dataset: { regressionQuotation: '' }, text: quotation }));

    // Scatter with the fitted line.
    const xMeta = prepared.xMeasure.meta;
    const yMeta = prepared.yMeasure.meta;
    const points = prepared.keys.map(function (key, index) { return { key: key, x: prepared.xValues[index], y: prepared.yValues[index] }; });
    const scatter = h('div', { className: 'chart' });
    section.appendChild(h('figure', { className: 'analysis__chart analysis__chart--scatter' }, [
        h('figcaption', { className: 'detail-chart__title', text: prepared.frequency.id.charAt(0).toUpperCase() + prepared.frequency.id.slice(1) + ' '
            + measureName(prepared.y, prepared.yMeasure) + ' against ' + measureName(prepared.x, prepared.xMeasure) + ', with the OLS line' }),
        scatter,
        h('p', { className: 'analysis__note', text: 'One dot per ' + noun + ' (' + model.n + ' in all). The line is drawn only across the range of x observed. '
            + 'Vertical distance from a dot to the line is that ' + noun + '’s residual.' })
    ]));
    const drawScatter = function () {
        renderScatterChart(scatter, {
            points: points,
            xMeta: xMeta,
            yMeta: yMeta,
            xLabel: measureName(prepared.x, prepared.xMeasure) + ' (' + unitText(prepared.xMeasure) + ')',
            yLabel: measureName(prepared.y, prepared.yMeasure) + ' (' + unitText(prepared.yMeasure) + ')',
            line: { intercept: model.intercept, slope: model.slope },
            lineLabel: 'OLS line',
            summary: 'Scatter plot of ' + model.n + ' ' + prepared.frequency.id + ' pairs: ' + measureName(prepared.y, prepared.yMeasure)
                + ' against ' + measureName(prepared.x, prepared.xMeasure) + ', with the fitted line ' + equationText(prepared) + '.',
            describePoint: function (point, index) {
                return [
                    { label: measureName(prepared.x, prepared.xMeasure), value: signed(xMeta, point.x) },
                    { label: measureName(prepared.y, prepared.yMeasure), value: signed(yMeta, point.y) },
                    { label: 'Fitted', value: signed(yMeta, model.fitted[index]) },
                    { label: 'Residual', value: signed(yMeta, model.residuals[index]) }
                ];
            }
        });
    };
    drawScatter();
    observers.push(observeWidth(scatter, drawScatter));

    // Residuals over time.
    const residualChart = h('div', { className: 'chart' });
    section.appendChild(h('figure', { className: 'analysis__chart analysis__chart--residuals' }, [
        h('figcaption', { className: 'detail-chart__title', text: 'Residuals over time: actual minus fitted ' + measureName(prepared.y, prepared.yMeasure) }),
        residualChart,
        h('p', { className: 'analysis__note', text: 'Above zero: ' + prepared.y.shortName + ' did better than the line implied that ' + noun
            + '; below zero, worse. Runs on one side, or stretches where the spread widens, are signs that the assumptions below fail.' })
    ]));
    const residualPoints = prepared.keys.map(function (key, index) {
        return { date: key, time: Date.parse(key + 'T00:00:00Z'), value: model.residuals[index] };
    });
    const drawResiduals = function () {
        renderTimeSeriesChart(residualChart, {
            points: residualPoints,
            meta: Object.assign({}, yMeta, { shortName: 'Residual', name: 'Residual' }),
            zeroLine: true
        });
    };
    drawResiduals();
    observers.push(observeWidth(residualChart, drawResiduals));

    section.appendChild(h('h3', { className: 'analysis__subheading', text: 'Can the standard errors be trusted here?' }));
    section.appendChild(h('p', { className: 'analysis__note', text: 'The standard errors, t-statistics, p-values and intervals above rest on these assumptions. '
        + 'Exogeneity matters for the slope itself too: without it, the slope does not measure the effect of x alone.' }));
    section.appendChild(h('ul', { className: 'analysis__assumptions', dataset: { regressionAssumptions: '' } }, describeAssumptions(prepared).map(function (item) {
        return h('li', { text: item });
    })));

    section.appendChild(workedCalculation(prepared));
    return observers;
}
