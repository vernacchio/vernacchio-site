// The regression section of the Analysis page (ROADMAP.md M3.3; CLAUDE.md §6A).
// Shows the estimate, its uncertainty and its size, the fit and the residuals, a reading
// that separates association from causation and prediction, the slope year by year,
// diagnostic warnings about the assumptions behind the standard errors, and the whole
// calculation on this sample. Labelled terms link to the teaching notes (#learn-…).
import { observeWidth, renderScatterChart, renderTimeSeriesChart } from '../ui/charts.js';
import { h } from '../ui/dom.js';
import { formatObservationDate, formatValue, MINUS } from '../ui/format.js';
import { renderMath, texNumber } from '../ui/math.js';
import { pairRationale, WORKED_EXAMPLES } from './pairs.js';
import { MIN_CHANGES_PER_YEAR, prepareRegression } from './prepare.js';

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
export function precise(value) {
    if (value === null || value === undefined || !Number.isFinite(value)) return '—';
    if (value === 0) return '0';
    if (Math.abs(value) < 1e-6) return value.toExponential(2).replace('-', MINUS);
    const magnitude = Math.floor(Math.log10(Math.abs(value)));
    // Trailing zeros are dropped: a 5 bp change reads "5", not "5.00000".
    return fixed(value, Math.max(0, Math.min(10, 5 - magnitude))).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
}

export function formatP(p) {
    if (p === null || p === undefined || !Number.isFinite(p)) return '—';
    return p < 0.001 ? '< 0.001' : fixed(p, 3);
}

// "p < 0.001" or "p = 0.031", as inline mathematics.
function pPhrase(p) {
    return p < 0.001 ? '\\(p < 0.001\\)' : '\\(p = ' + texNumber(fixed(p, 3)) + '\\)';
}

// A number for an inline formula: precise(), with an exponent written as × 10ⁿ.
export function texPrecise(value) {
    const text = texNumber(precise(value));
    const exponent = text.match(/^(-?[\d.]+)e([+-]?\d+)$/);
    return exponent ? exponent[1] + ' \\times 10^{' + Number(exponent[2]) + '}' : text;
}

// A factor in a product: negative numbers in parentheses, so 0.06 × (−1.5) is unambiguous.
function texFactor(value) {
    const text = texPrecise(value);
    return text.charAt(0) === '-' ? '(' + text + ')' : text;
}

// A unit after a number in a formula: "%" closes up, anything else takes a space.
function unitAfter(unit) {
    return unit.charAt(0) === '%' ? unit : ' ' + unit;
}

// ---- Units -------------------------------------------------------------------------

// How a move in x is scaled when the slope is put into words: 10 bp for yields, 1% for prices.
function xStep(prepared) {
    return prepared.xMeasure.unit === 'bp' ? 10 : 1;
}

function xStepText(prepared) {
    return prepared.xMeasure.unit === 'bp' ? '10 bp' : '1 percentage point';
}

function yUnitWords(prepared) {
    return prepared.yMeasure.unit === 'bp' ? ' bp' : ' percentage points';
}

function measureName(indicator, measure) {
    return indicator.shortName + ' ' + measure.noun;
}

function unitText(measure) {
    return measure.unit === 'bp' ? 'bp' : '%';
}

// The slope's unit: y's unit per unit of x, for example "% per bp".
export function slopeUnit(prepared) {
    return unitText(prepared.yMeasure) + ' per ' + unitText(prepared.xMeasure);
}

function csvUnit(measure) {
    return measure.unit === 'bp' ? 'bp' : 'pct';
}

// ---- Links to the teaching notes ---------------------------------------------------

// A term that opens its teaching note (the page opens the <details> on click).
export function term(text, id) {
    return h('a', { className: 'analysis__term', href: '#learn-' + id, dataset: { learn: id }, text: text });
}

// "Label: rest" becomes a linked label followed by the rest, when the label has a note.
function labelled(text, notes) {
    const split = text.indexOf(': ');
    const label = split > 0 ? text.slice(0, split) : null;
    if (!label || !notes[label]) return [text];
    return [term(label, notes[label]), text.slice(split)];
}

// Below this many changes the reading flags the sample as small (regressions still run from 10).
const SMALL_SAMPLE = 30;

const READING_NOTES = Object.freeze({
    Sample: 'df',
    Slope: 'coefficients',
    Uncertainty: 't-p',
    'Typical size': 'economic',
    Fit: 'r2',
    'Intercept and typical miss': 'residuals',
    'What it does not show': 'assumptions'
});

const ASSUMPTION_NOTES = Object.freeze({
    'Uncorrelated errors': 'autocorrelation',
    'Constant variance': 'assumptions',
    'Exogeneity': 'assumptions',
    'Linearity and outliers': 'assumptions',
    'Timing': 'frequency',
    'Non-overlapping changes': 'assumptions',
    'Levels and changes': 'spurious',
    'What this tool does not correct': 'standard-errors'
});

// ---- Readings ----------------------------------------------------------------------

// A plain-English reading of the regression (CLAUDE.md §6A: statistics with their
// sample, an interpretation and its limits; no verdicts). Each sentence starts with a
// label that links to its teaching note.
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
    const decimals = Math.max(1, decimalsFor(model.seSlope * step));
    const xMeta = prepared.xMeasure.meta;
    const yMeta = prepared.yMeasure.meta;
    const sentences = [];

    sentences.push('Sample: ' + model.n + ' ' + prepared.frequency.id + ' changes from '
        + formatObservationDate(prepared.firstKey) + ' to ' + formatObservationDate(prepared.lastKey)
        + '. Each ' + noun + ', ' + yName + ' (\\(y\\)) is set against ' + xName + ' (\\(x\\)), and the line is fitted by ordinary least squares.'
        + (model.n < SMALL_SAMPLE
            ? ' This is a small sample: the intervals are wide, the p-values lean on the errors being roughly normal, and one unusual '
                + noun + ' can move the line a long way.'
            : ''));

    sentences.push('Slope: in this sample, a ' + noun + ' in which ' + xName + ' was ' + xStepText(prepared) + ' higher was, on average, a '
        + noun + ' in which ' + yName + ' was ' + fixed(Math.abs(effect), decimals) + yUnitWords(prepared) + ' ' + (effect >= 0 ? 'higher' : 'lower')
        + ' (95% interval ' + signedFixed(model.ciSlope.lower * step, decimals) + ' to ' + signedFixed(model.ciSlope.upper * step, decimals)
        + yUnitWords(prepared) + '). That is \\(\\hat{\\beta} = ' + texNumber(fixed(model.slope, decimalsFor(model.seSlope))) + '\\)' + unitAfter(slopeUnit(prepared))
        + ', multiplied by ' + step + '.');

    if (model.pSlope !== null) {
        const includesZero = model.ciSlope.lower <= 0 && model.ciSlope.upper >= 0;
        sentences.push('Uncertainty: the slope’s t-statistic is \\(t = ' + texNumber(fixed(model.tSlope, 2)) + '\\) (' + pPhrase(model.pSlope) + '). '
            + (model.pSlope < 0.001
                ? 'If the true slope were zero and the assumptions below held, an estimate this far from zero would arise less than 0.1% of the time.'
                : 'If the true slope were zero and the assumptions below held, an estimate at least this far from zero would arise about '
                    + (model.pSlope * 100 < 1 ? fixed(model.pSlope * 100, 1) : String(Math.round(model.pSlope * 100))) + '% of the time.')
            + (includesZero ? ' The 95% interval includes zero, so this sample cannot distinguish the slope from zero.' : '')
            + ' A p-value is not the probability that the slope is zero.');
    }

    // Economic size: a typical (one standard deviation) move in x, through the line, against a typical move in y.
    const typicalEffect = model.slope * model.sdX;
    sentences.push('Typical size: a typical ' + noun + '’s move in ' + x + ' (one standard deviation, \\(s_x\\) = ' + formatValue(xMeta, model.sdX)
        + ') corresponds, on the line, to a ' + measureName(prepared.y, prepared.yMeasure) + ' ' + formatValue(yMeta, Math.abs(typicalEffect))
        + (typicalEffect >= 0 ? ' higher' : ' lower') + ', against a typical ' + noun + '’s move in '
        + y + ' of \\(s_y\\) = ' + formatValue(yMeta, model.sdY) + ': about ' + Math.round(Math.abs(typicalEffect) / model.sdY * 100)
        + '% of it. That ratio, \\(|\\hat{\\beta}|\\, s_x / s_y\\), equals the size of the correlation, \\(|r|\\): it compares typical moves, '
        + 'where \\(R^2\\) compares variances. Statistical significance says how surely the slope differs from zero, not whether it is large enough to matter.');

    if (model.r2 !== null) {
        sentences.push('Fit: \\(R^2 = ' + texNumber(fixed(model.r2, 2)) + '\\). The line accounts for about ' + Math.round(model.r2 * 100) + '% of the '
            + noun + '-to-' + noun + ' variation in ' + yName + ' in this sample, and leaves about ' + (100 - Math.round(model.r2 * 100))
            + '% in the residuals: other influences and noise. With one explanatory series, \\(R^2\\) is the square of the correlation (\\(r = '
            + texNumber(fixed(prepared.r, 2)) + '\\)).');
    }

    sentences.push('Intercept and typical miss: the residual standard error, ' + formatValue(yMeta, model.residualSE) + ', is the size of a typical miss: how far '
        + yName + ' usually sat from the line. The intercept, ' + formatValue({ unit: yMeta.unit, decimals: Math.max(2, decimalsFor(model.seIntercept)) }, model.intercept)
        + ', is the fitted ' + measureName(prepared.y, prepared.yMeasure) + ' in a ' + noun + ' when ' + x + ' did not change ('
        + pPhrase(model.pIntercept) + '); for changes it is usually small and of little interest.');

    sentences.push('What it does not show: this is an association in this sample, not evidence that ' + x + ' moves ' + y
        + '. Both can respond to the same drivers (expected monetary policy, growth expectations, risk appetite, capital flows), and ' + y
        + ' can also move ' + x + ' (reverse causality). Nor is it a forecast: x and y are measured over the same ' + noun + 's, so the line describes how they moved together, not what '
        + y + ' will do next, and the slope can change as market conditions change.');
    return sentences;
}

// Diagnostic warnings about the assumptions behind the conventional standard errors, using
// this sample where it can (CLAUDE.md §6A: never conceal a material limitation; never
// overstate what a diagnostic shows).
export function describeAssumptions(prepared) {
    const model = prepared.model;
    if (!model) return [];
    const noun = prepared.frequency.noun;
    const items = [];
    const rho = model.residualAutocorrelation;
    const rhoX = model.explanatoryAutocorrelation;
    const band = 2 / Math.sqrt(model.n);
    // Two decimals, or three when two would make the statistic and its band look equal (e.g. −0.12 against ±0.12).
    const rhoDecimals = rho !== null && Math.abs(Number(fixed(Math.abs(rho), 2)) - Number(fixed(band, 2))) < 1e-9 ? 3 : 2;
    if (rho !== null) {
        const xPart = rhoX === null ? '' : Math.abs(rhoX) <= band
            ? ' How much this matters for the slope’s standard error depends on whether x is itself autocorrelated. Here the lag-1 autocorrelation of '
                + prepared.x.shortName + '’s changes is \\(\\hat{\\rho}_x = ' + texNumber(fixed(rhoX, 2)) + '\\), close to zero, so the slope’s standard error may be little affected, '
                + 'although this check cannot establish that.'
            : ' How much this matters for the slope’s standard error depends on whether x is itself autocorrelated. Here the lag-1 autocorrelation of '
                + prepared.x.shortName + '’s changes is \\(\\hat{\\rho}_x = ' + texNumber(fixed(rhoX, 2)) + '\\), not close to zero, so the slope’s conventional standard error could be '
                + 'noticeably too small or too large; the direction depends on the signs and on dependence beyond one ' + noun + '.';
        items.push(Math.abs(rho) > band
            ? 'Uncorrelated errors: the lag-1 autocorrelation of the residuals is \\(\\hat{\\rho}_e = ' + texNumber(fixed(rho, rhoDecimals)) + '\\), outside the rough \\(\\pm 2/\\sqrt{N} = \\pm '
                + texNumber(fixed(band, rhoDecimals)) + '\\) range that independent errors would usually stay within with \\(N = ' + model.n + '\\). That is a warning that the errors may be serially correlated, '
                + 'not a formal test, and on its own it does not say whether the standard errors are too small or too large.' + xPart
            : 'Uncorrelated errors: the lag-1 autocorrelation of the residuals is \\(\\hat{\\rho}_e = ' + texNumber(fixed(rho, rhoDecimals)) + '\\), inside the rough \\(\\pm 2/\\sqrt{N} = \\pm '
                + texNumber(fixed(band, rhoDecimals)) + '\\) range that independent errors would usually stay within with \\(N = ' + model.n + '\\). That is consistent with uncorrelated errors '
                + 'but does not prove them: it looks only at neighbouring ' + noun + 's.');
    }
    items.push('Constant variance: the standard errors assume the residuals are equally spread throughout the sample. Market changes rarely are; '
        + 'look in the residual chart for calm and turbulent stretches. When the turbulent ' + noun + 's are also those with the largest moves in x, '
        + 'conventional standard errors tend to be too small. This tool does not measure that formally.');
    items.push('Exogeneity: x is assumed to be unrelated to everything left in the residual. That fails if a common driver moves both series '
        + '(an omitted, confounding variable) or if y also moves x (reverse causality). Either way the slope mixes effects: it is not the causal effect of '
        + prepared.x.shortName + '.');
    items.push('Linearity and outliers: the model is a straight line, and squaring the residuals gives a few extreme ' + noun
        + 's a large pull on it. Check the scatter plot for points far from the others.');
    if (prepared.frequency.id === 'daily') {
        items.push('Timing: daily FRED values are recorded at different times of day (FX at noon in New York, Treasury yields at the close), so a day’s news '
            + 'can land in different days’ changes for x and y. Weekly data reduce this.'
            + (prepared.spanning ? ' ' + prepared.spanning + ' of the ' + model.n + ' changes span a holiday or a day missing from one series.' : ''));
    } else {
        items.push('Non-overlapping changes: each change runs from one common ' + noun + ' to the next, so no two changes share a period. '
            + (prepared.spanning
                ? prepared.spanning + ' of the ' + model.n + ' changes span more than one ' + noun + ', because a ' + noun + ' was missing from one series. '
                : 'None spans more than one ' + noun + '. ')
            + 'Overlapping changes, such as monthly moves sampled every week, would be autocorrelated by construction.');
    }
    items.push('Levels and changes: the line is fitted to changes, which avoids the most common spurious-regression trap of trending levels. '
        + 'Changes can still have shifting volatility and shifting relationships.');
    items.push('What this tool does not correct: standard errors that allow for changing variance and autocorrelation (such as Newey–West) are not '
        + 'calculated here, so read the intervals and p-values as approximate.');
    return items;
}

// The same pair regressed in levels, for contrast (never the headline result).
export function describeLevelsContrast(prepared) {
    const levels = prepared.levelsModel;
    if (!levels || levels.r2 === null || levels.residualAutocorrelation === null) return null;
    return 'For contrast, regressing the levels of the same two series gives \\(R^2 = ' + texNumber(fixed(levels.r2, 2)) + '\\) and a slope t-statistic of \\(t = '
        + texNumber(fixed(levels.tSlope, 1)) + '\\), but the residuals’ lag-1 autocorrelation is \\(\\hat{\\rho}_e = ' + texNumber(fixed(levels.residualAutocorrelation, 2)) + '\\)'
        + (levels.residualAutocorrelation > 0.8
            ? ': the residuals wander rather than bounce around zero, a classic sign that levels statistics would be misleading. '
            : '. ')
        + 'That is why the analysis above uses changes; see “Levels, changes and spurious regression”.';
}

// What a rise in each FX series means. Turning a quote over changes levels by 1/x, so a
// levels slope rescales as well as flipping sign; returns simply flip sign (exactly for
// log returns), and so does the slope of a returns regression.
const QUOTES = Object.freeze({
    eurusd: 'EUR/USD is US dollars per euro, so a rise means a weaker dollar',
    gbpusd: 'GBP/USD is US dollars per pound, so a rise means a weaker dollar',
    usdjpy: 'USD/JPY is yen per US dollar, so a rise means a stronger dollar',
    usdbroad: 'the broad dollar index rises when the dollar strengthens'
});

export function describeQuotation(prepared) {
    const notes = [prepared.y, prepared.x].map(function (indicator) { return QUOTES[indicator.id]; }).filter(Boolean);
    if (!notes.length) return null;
    return 'Quotation matters: ' + notes.join('; ') + '. Turning a quote over (EUR/USD into USD/EUR, say) reverses the sign of its returns '
        + '(exactly for log returns, very nearly for percentage returns), so it reverses the sign of this slope, not the relationship. '
        + 'In levels the quote becomes 1/x, which also changes the scale.';
}

// The slope year by year: how each year's estimate compares with the full sample.
export function describeByYear(prepared) {
    const fitted = prepared.byYear.filter(function (year) { return year.model; });
    if (!fitted.length) return 'No calendar year in this sample has the ' + MIN_CHANGES_PER_YEAR + ' changes needed for its own line. Choose a longer period or a higher frequency.';
    const full = prepared.model.slope;
    const outside = fitted.filter(function (year) { return full < year.model.ciSlope.lower || full > year.model.ciSlope.upper; });
    const signs = new Set(fitted.map(function (year) { return Math.sign(year.model.slope); }));
    return 'The slope was estimated separately in ' + fitted.length + ' calendar year' + (fitted.length === 1 ? '' : 's')
        + '. ' + (outside.length
            ? 'The full-sample slope lies outside the 95% interval in ' + outside.length + ' of them (' + outside.map(function (year) { return year.year; }).join(', ') + ').'
            : 'The full-sample slope lies inside every year’s 95% interval.')
        + (signs.size > 1 ? ' The estimated sign differs between years.' : '')
        + ' Different estimates are expected from sampling alone: each year has far fewer changes than the full sample, so its interval is wider. '
        + 'A year outside is a reason to look closer, not a formal test of a structural break; with several years, one can fall outside by chance.';
}

// ---- Rendering ---------------------------------------------------------------------

function statsTable(prepared) {
    const model = prepared.model;
    const yu = unitText(prepared.yMeasure);
    const rows = [
        { name: 'Intercept \\(\\hat{\\alpha}\\)', unit: yu, estimate: model.intercept, se: model.seIntercept, t: model.tIntercept, p: model.pIntercept, ci: model.ciIntercept },
        { name: 'Slope \\(\\hat{\\beta}\\)', unit: slopeUnit(prepared), estimate: model.slope, se: model.seSlope, t: model.tSlope, p: model.pSlope, ci: model.ciSlope }
    ];
    const headings = [
        ['', null], ['Estimate', 'coefficients'], ['Std error', 'standard-errors'], ['\\(t\\)', 't-p'], ['\\(p\\)-value', 't-p'], ['95% interval', 'intervals']
    ];
    return h('div', { className: 'analysis__table-wrap' }, [
        h('table', { className: 'analysis__table analysis__coefficients', dataset: { regressionCoefficients: '' } }, [
            h('caption', { text: 'Estimated coefficients, with conventional OLS standard errors. The estimate, standard error and interval are in each row’s unit.' }),
            h('thead', null, [h('tr', null, headings.map(function (heading, index) {
                return h('th', { scope: 'col', className: index ? 'num' : '' }, heading[1] ? [term(heading[0], heading[1])] : [heading[0]]);
            }))]),
            h('tbody', null, rows.map(function (row) {
                const decimals = decimalsFor(row.se);
                return h('tr', null, [
                    h('th', { scope: 'row' }, [term(row.name, 'coefficients'), h('span', { className: 'analysis__unit', text: row.unit })]),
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

// The fitted equation as display mathematics, y_t = α̂ + β̂ x_t + e_t with the estimates in
// place, followed by what each symbol stands for (CLAUDE.md §6B: define every variable).
export function equationTex(prepared) {
    const model = prepared.model;
    return 'y_t = ' + texNumber(fixed(model.intercept, decimalsFor(model.seIntercept)))
        + (model.slope < 0 ? ' - ' : ' + ') + texNumber(fixed(Math.abs(model.slope), decimalsFor(model.seSlope))) + '\\, x_t + e_t';
}

function equationBlock(prepared) {
    const frequency = prepared.frequency.id;
    return h('div', { className: 'equation', dataset: { regressionEquation: '' } }, [
        '\\[ ' + equationTex(prepared) + ' \\]',
        h('ul', { className: 'equation__where' }, [
            h('li', null, ['\\(y_t\\): the ' + frequency + ' ' + measureName(prepared.y, prepared.yMeasure) + ', in ' + unitText(prepared.yMeasure) + ', in ' + prepared.frequency.noun + ' \\(t\\);']),
            h('li', null, ['\\(x_t\\): the ' + frequency + ' ' + measureName(prepared.x, prepared.xMeasure) + ', in ' + unitText(prepared.xMeasure) + ', in the same ' + prepared.frequency.noun + ';']),
            h('li', null, ['\\(e_t\\): the residual, the part of \\(y_t\\) the line does not account for. The two numbers are the estimates \\(\\hat{\\alpha}\\) and \\(\\hat{\\beta}\\).'])
        ])
    ]);
}

function csvFor(prepared) {
    const model = prepared.model;
    const xId = prepared.x.id;
    const yId = prepared.y.id;
    const xu = csvUnit(prepared.xMeasure);
    const yu = csvUnit(prepared.yMeasure);
    const header = ['change_from', 'change_to', 'x_' + xId + '_' + prepared.xMeasure.noun + '_' + xu, 'y_' + yId + '_' + prepared.yMeasure.noun + '_' + yu,
        'fitted_' + yId + '_' + yu, 'residual_' + yId + '_' + yu];
    return [header.join(',')].concat(prepared.keys.map(function (key, index) {
        return [prepared.fromKeys[index], key].concat([prepared.xValues[index], prepared.yValues[index], model.fitted[index], model.residuals[index]]
            .map(function (value) { return Number(value.toPrecision(12)); })).join(',');
    })).join('\n') + '\n';
}

// The calculation on this sample, step by step, so a student can reproduce it.
export function workedCalculation(prepared) {
    const model = prepared.model;
    const xs = prepared.xValues;
    const ys = prepared.yValues;
    const shown = Math.min(5, model.n);
    const xu = unitText(prepared.xMeasure);
    const yu = unitText(prepared.yMeasure);
    const head = ['Change to', '\\(x_t\\) (' + xu + ')', '\\(y_t\\) (' + yu + ')', '\\(x_t - \\bar{x}\\)', '\\(y_t - \\bar{y}\\)', '\\((x_t - \\bar{x})(y_t - \\bar{y})\\)',
        '\\((x_t - \\bar{x})^2\\)', 'fitted \\(\\hat{y}_t\\)', 'residual \\(e_t\\)'];
    const n = texPrecise;
    const rows = [];
    for (let index = 0; index < shown; index += 1) {
        const dx = xs[index] - model.meanX;
        const dy = ys[index] - model.meanY;
        rows.push(h('tr', null, [h('th', { scope: 'row', text: prepared.keys[index] })].concat([
            xs[index], ys[index], dx, dy, dx * dy, dx * dx, model.fitted[index], model.residuals[index]
        ].map(function (value) { return h('td', { className: 'num', text: precise(value) }); }))));
    }
    const hasInference = model.pSlope !== null;
    const steps = [
        ['Averages', '\\(\\bar{x} = ' + n(model.meanX) + '\\)' + unitAfter(xu) + ', \\(\\bar{y} = ' + n(model.meanY) + '\\)' + unitAfter(yu)
            + ' (each sum divided by \\(N = ' + model.n + '\\)).'],
        ['Sums of squares and cross-products', '\\(S_{xy} = \\sum_t (x_t - \\bar{x})(y_t - \\bar{y}) = ' + n(model.sxy) + '\\), \\(S_{xx} = \\sum_t (x_t - \\bar{x})^2 = '
            + n(model.sxx) + '\\) and \\(S_{yy} = \\sum_t (y_t - \\bar{y})^2 = ' + n(model.syy) + '\\).'],
        ['Slope and intercept', '\\(\\hat{\\beta} = S_{xy} / S_{xx} = ' + n(model.sxy) + ' / ' + n(model.sxx) + ' = ' + n(model.slope) + '\\)' + unitAfter(slopeUnit(prepared))
            + '; \\(\\hat{\\alpha} = \\bar{y} - \\hat{\\beta}\\bar{x} = ' + n(model.meanY) + ' - ' + texFactor(model.slope) + ' \\times ' + texFactor(model.meanX) + ' = '
            + n(model.intercept) + '\\)' + unitAfter(yu) + '.'],
        ['Fitted values and residuals', 'For each period, \\(\\hat{y}_t = \\hat{\\alpha} + \\hat{\\beta} x_t\\) and \\(e_t = y_t - \\hat{y}_t\\) (the first rows are in the table). '
            + 'The residuals add up to zero.'],
        ['\\(R^2\\)', '\\(\\RSS = \\sum_t e_t^2 = ' + n(model.rss) + '\\); \\(\\TSS = \\sum_t (y_t - \\bar{y})^2 = S_{yy} = ' + n(model.tss) + '\\); \\(R^2 = 1 - \\RSS / \\TSS = '
            + n(model.r2) + '\\).'],
        ['Residual standard error', '\\(s = \\sqrt{\\RSS / (N - 2)} = \\sqrt{' + n(model.rss) + ' / ' + model.df + '} = ' + n(model.residualSE) + '\\)' + unitAfter(yu) + '.'],
        ['Standard errors', '\\(\\SE(\\hat{\\beta}) = s / \\sqrt{S_{xx}} = ' + n(model.residualSE) + ' / \\sqrt{' + n(model.sxx) + '} = ' + n(model.seSlope)
            + '\\); \\(\\SE(\\hat{\\alpha}) = s \\sqrt{1/N + \\bar{x}^2 / S_{xx}} = ' + n(model.residualSE) + ' \\times \\sqrt{1/' + model.n + ' + '
            + n(model.meanX * model.meanX) + ' / ' + n(model.sxx) + '} = ' + n(model.seIntercept) + '\\).']
    ];
    if (hasInference) {
        steps.push(['\\(t\\)-statistic and \\(p\\)-value', '\\(t = \\hat{\\beta} / \\SE(\\hat{\\beta}) = ' + n(model.slope) + ' / ' + n(model.seSlope) + ' = ' + n(model.tSlope)
            + '\\). The two-sided \\(p\\)-value is the probability that a \\(t\\) distribution with ' + model.df + ' degrees of freedom lies at least '
            + fixed(Math.abs(model.tSlope), 2) + ' from zero: \\(p = ' + n(model.pSlope) + '\\). In a spreadsheet: =T.DIST.2T(' + fixed(Math.abs(model.tSlope), 4)
            + ', ' + model.df + ').']);
        steps.push(['95% interval', 'The critical value \\(t^{*} = ' + n(model.tCritical) + '\\) leaves 2.5% in each tail of a \\(t\\) distribution with ' + model.df
            + ' degrees of freedom (in a spreadsheet: =T.INV.2T(0.05, ' + model.df + ')). \\(\\hat{\\beta} \\pm t^{*} \\times \\SE(\\hat{\\beta}) = ' + n(model.slope) + ' \\pm '
            + n(model.tCritical) + ' \\times ' + n(model.seSlope) + '\\), from \\(' + n(model.ciSlope.lower) + '\\) to \\(' + n(model.ciSlope.upper) + '\\).']);
    } else {
        steps.push(['\\(t\\)-statistic, \\(p\\)-value and interval', 'Not defined here: every point lies on the line (\\(\\RSS = 0\\)), so the standard errors are zero.']);
    }
    steps.push(['Checking it', 'In Excel or Google Sheets, =LINEST(y range, x range, TRUE, TRUE) returns the slope and intercept (first row), their standard errors '
        + '(second row), and \\(R^2\\) with the residual standard error (third row).']);
    const details = h('details', { className: 'analysis__data analysis__working', dataset: { regressionWorking: '' } }, [
        h('summary', { text: 'The calculation, step by step, on this sample' }),
        h('p', { className: 'analysis__note', text: '\\(x_t\\) is ' + measureName(prepared.x, prepared.xMeasure) + ' (' + xu + ') and \\(y_t\\) is '
            + measureName(prepared.y, prepared.yMeasure) + ' (' + yu + '), per ' + prepared.frequency.noun + '. The first ' + shown + ' of '
            + model.n + ' rows are below; all of them are in “Inspect all ' + model.n + ' observations” and in the download, so every figure can be reproduced in a spreadsheet.' }),
        h('div', { className: 'analysis__table-wrap' }, [
            h('table', { className: 'analysis__table' }, [
                h('thead', null, [h('tr', null, head.map(function (label, index) { return h('th', { scope: 'col', className: index ? 'num' : '', text: label }); }))]),
                h('tbody', null, rows)
            ])
        ]),
        h('ol', { className: 'analysis__steps' }, steps.map(function (item) {
            return h('li', null, [h('strong', { text: item[0] + '. ' }), item[1]]);
        }))
    ]);
    renderMath(details);
    return details;
}

// Every observation used, with fitted values and residuals, plus the CSV.
function observationsTable(prepared) {
    const model = prepared.model;
    const xu = unitText(prepared.xMeasure);
    const yu = unitText(prepared.yMeasure);
    const head = ['Change from', 'Change to', measureName(prepared.x, prepared.xMeasure) + ' (' + xu + ')', measureName(prepared.y, prepared.yMeasure) + ' (' + yu + ')',
        'Fitted (' + yu + ')', 'Residual (' + yu + ')'];
    return h('details', { className: 'analysis__data analysis__observations', dataset: { regressionObservations: '' } }, [
        h('summary', { text: 'Inspect all ' + model.n + ' observations' }),
        h('p', { className: 'analysis__note', text: 'Each row is one change, from one common ' + prepared.frequency.noun + ' to the next, with the line’s fitted value and the residual.' }),
        h('div', { className: 'analysis__table-wrap analysis__table-wrap--scroll' }, [
            h('table', { className: 'analysis__table' }, [
                h('thead', null, [h('tr', null, head.map(function (label, index) { return h('th', { scope: 'col', className: index > 1 ? 'num' : '', text: label }); }))]),
                h('tbody', null, prepared.keys.map(function (key, index) {
                    return h('tr', null, [
                        h('td', { text: prepared.fromKeys[index] }),
                        h('th', { scope: 'row', text: key }),
                        h('td', { className: 'num', text: precise(prepared.xValues[index]) }),
                        h('td', { className: 'num', text: precise(prepared.yValues[index]) }),
                        h('td', { className: 'num', text: precise(model.fitted[index]) }),
                        h('td', { className: 'num', text: precise(model.residuals[index]) })
                    ]);
                }))
            ])
        ]),
        h('a', {
            className: 'analysis__download',
            href: 'data:text/csv;charset=utf-8,' + encodeURIComponent(csvFor(prepared)),
            download: 'vernacchio-regression-' + prepared.y.id + '-on-' + prepared.x.id + '-' + prepared.frequency.id + '.csv',
            dataset: { regressionCsv: '' },
            text: 'Download every change, fitted value and residual (CSV, with units in the column names)'
        })
    ]);
}

function byYearTable(prepared) {
    const decimals = decimalsFor(prepared.model.seSlope);
    const full = prepared.model.slope;
    return h('div', { className: 'analysis__table-wrap' }, [
        h('table', { className: 'analysis__table analysis__years analysis__regression-years', dataset: { regressionYears: '' } }, [
            h('caption', { text: 'The slope year by year, in ' + slopeUnit(prepared) + ' (full sample: ' + fixed(full, decimals) + ')' }),
            h('thead', null, [h('tr', null, [['Year', ''], ['Period', ''], ['N', 'num'], ['Slope', 'num'], ['95% interval', 'num'], ['Full-sample slope inside?', 'num']]
                .map(function (pair) { return h('th', { scope: 'col', className: pair[1], text: pair[0] }); }))]),
            h('tbody', null, prepared.byYear.map(function (year) {
                const model = year.model;
                const inside = model ? full >= model.ciSlope.lower && full <= model.ciSlope.upper : null;
                return h('tr', null, [
                    h('th', { scope: 'row', text: year.year }),
                    h('td', { text: formatObservationDate(year.firstKey) + ' – ' + formatObservationDate(year.lastKey) }),
                    h('td', { className: 'num', text: String(year.n) }),
                    h('td', { className: 'num', text: model ? fixed(model.slope, decimals) : 'too few' }),
                    h('td', { className: 'num', text: model ? fixed(model.ciSlope.lower, decimals) + ' to ' + fixed(model.ciSlope.upper, decimals) : '—' }),
                    h('td', { className: 'num', text: inside === null ? '—' : inside ? 'yes' : 'no' })
                ]);
            }))
        ])
    ]);
}

function signed(meta, value) {
    return (value > 0 ? '+' : '') + formatValue(meta, value);
}

// Why no line can be drawn, or null if it can.
export function regressionProblem(prepared) {
    const noun = prepared.frequency.noun;
    const n = prepared.xValues.length;
    if (!n) return 'The two series have no ' + noun + 's in common in this period, so there is nothing to regress. Choose a different period.';
    if (n < 10) return 'There are only ' + n + ' common changes, too few for a meaningful regression. Choose a longer period or a higher frequency.';
    if (!prepared.model) return prepared.x.shortName + ' did not change in any ' + noun + ' of this sample, so no line can be fitted to it.';
    if (prepared.model.tss === 0) return prepared.y.shortName + ' did not change in any ' + noun + ' of this sample, so there is nothing for a line to explain.';
    return null;
}

// Renders the section into `output`. roles: { y, x }; onRoles([y, x]) changes them.
// Returns functions that disconnect the charts' resize observers.
export function renderRegression(output, series, { frequency, roles, onRoles }) {
    const observers = [];
    const prepared = prepareRegression(series, { frequency: frequency, y: roles.y, x: roles.x });
    const noun = prepared.frequency.noun;
    const section = h('section', { className: 'analysis__correlation analysis__regression', dataset: { regression: '' }, 'aria-labelledby': 'regression-title' }, [
        h('h2', { id: 'regression-title', className: 'analysis__heading', text: 'Regression of changes' }),
        h('p', { className: 'analysis__note analysis__intro-note' }, [
            'Regression asks how much one market has moved, on average, when another moved one unit more than usual. Choose the series to explain '
            + '(\\(y\\), the dependent variable) and the series that might explain it (\\(x\\), the explanatory variable). The line is fitted to ' + prepared.frequency.id
            + ' changes (basis points for yields and spreads, percentage returns for prices) whatever the charts above show, over the same aligned ' + noun
            + 's as the pair’s correlation. Underlined terms open the note that explains them; start with ',
            term('what regression asks', 'regression'), '.'
        ])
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
        h('label', { className: 'analysis__date', for: 'regression-y' }, [h('span', { text: 'Explain this (\\(y\\), dependent)' }), ySelect]),
        h('label', { className: 'analysis__date', for: 'regression-x' }, [h('span', { text: 'Using this (\\(x\\), explanatory)' }), xSelect]),
        swap
    ]));
    section.appendChild(h('p', { className: 'analysis__examples', dataset: { regressionExamples: '' } }, [h('span', { text: 'Worked examples: ' })]
        .concat(WORKED_EXAMPLES.map(function (example, index) {
            return h('span', null, [index ? ' · ' : '', h('a', { href: example.query, text: example.label })]);
        }))));

    const title = prepared.y.name + ' ' + prepared.yMeasure.noun + ', explained by the ' + prepared.x.name + ' ' + prepared.xMeasure.noun;
    section.appendChild(h('h3', { className: 'analysis__subheading', text: title }));
    const rationale = pairRationale(prepared.y.id, prepared.x.id);
    section.appendChild(h('p', { className: 'analysis__note analysis__rationale', dataset: { regressionRationale: '' } }, [
        h('strong', { text: rationale.generic ? 'This pair. ' : 'Why this pair. ' }), rationale.text
    ]));

    const problem = regressionProblem(prepared);
    if (problem) {
        section.appendChild(h('p', { className: 'analysis__message', dataset: { regressionProblem: '' }, text: problem }));
        renderMath(section);
        return observers;
    }
    const model = prepared.model;

    section.appendChild(equationBlock(prepared));
    section.appendChild(h('dl', { className: 'analysis__stats', dataset: { regressionStats: '' } }, [
        h('div', null, [h('dt', null, [term('\\(R^2\\)', 'r2')]), h('dd', { text: fixed(model.r2, 2) })]),
        h('div', null, [h('dt', null, [term('\\(N\\) (changes)', 'df')]), h('dd', { text: String(model.n) })]),
        h('div', null, [h('dt', null, [term('Degrees of freedom', 'df')]), h('dd', { text: String(model.df) })]),
        h('div', null, [h('dt', null, [term('Residual std error', 'residuals')]), h('dd', { text: formatValue(prepared.yMeasure.meta, model.residualSE) })]),
        h('div', null, [h('dt', { text: 'Period' }), h('dd', { text: formatObservationDate(prepared.firstKey) + ' – ' + formatObservationDate(prepared.lastKey) })])
    ]));
    section.appendChild(statsTable(prepared));
    section.appendChild(h('div', { className: 'analysis__reading', dataset: { regressionReading: '' } }, describeRegression(prepared).map(function (sentence) {
        return h('p', null, labelled(sentence, READING_NOTES));
    })));
    const quotation = describeQuotation(prepared);
    if (quotation) section.appendChild(h('p', { className: 'analysis__note', dataset: { regressionQuotation: '' }, text: quotation }));
    const contrast = describeLevelsContrast(prepared);
    if (contrast) section.appendChild(h('p', { className: 'analysis__note', dataset: { regressionLevels: '' }, text: contrast }));

    // Scatter with the fitted line.
    const xMeta = prepared.xMeasure.meta;
    const yMeta = prepared.yMeasure.meta;
    const points = prepared.keys.map(function (key, index) { return { key: key, x: prepared.xValues[index], y: prepared.yValues[index] }; });
    const scatter = h('div', { className: 'chart' });
    section.appendChild(h('figure', { className: 'analysis__chart analysis__chart--scatter' }, [
        h('figcaption', { className: 'detail-chart__title', text: prepared.frequency.id.charAt(0).toUpperCase() + prepared.frequency.id.slice(1) + ' '
            + measureName(prepared.y, prepared.yMeasure) + ' against ' + measureName(prepared.x, prepared.xMeasure) + ', with the OLS line' }),
        scatter,
        h('p', { className: 'analysis__note' }, ['One dot per ' + noun + ' (' + model.n + ' in all). The line is drawn only across the range of x observed. '
            + 'The vertical distance from a dot to the line is that ' + noun + '’s ', term('residual', 'residuals'), '. With the keyboard, focus the chart and use the arrow keys to step through the '
            + noun + 's in date order.'])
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
                + ' against ' + measureName(prepared.x, prepared.xMeasure) + ', with the fitted line ' + equationText(prepared) + '. Every value is listed in “Inspect all observations”.',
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
        h('figcaption', { className: 'detail-chart__title', text: 'Residuals over time: actual minus fitted ' + measureName(prepared.y, prepared.yMeasure) + ' (' + unitText(prepared.yMeasure) + ')' }),
        residualChart,
        h('p', { className: 'analysis__note', text: 'Above zero: ' + prepared.y.shortName + ' did better than the line implied that ' + noun
            + '; below zero, worse. Runs on one side, or stretches where the spread widens and narrows, are signs that the assumptions below fail.' })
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

    // The slope year by year.
    section.appendChild(h('h3', { className: 'analysis__subheading' }, [term('Is the slope stable?', 'stability'), ' The same regression, year by year']));
    section.appendChild(byYearTable(prepared));
    section.appendChild(h('p', { className: 'analysis__note', dataset: { regressionYearsReading: '' }, text: describeByYear(prepared)
        + ' Years with fewer than ' + MIN_CHANGES_PER_YEAR + ' changes get no line.' }));

    section.appendChild(h('h3', { className: 'analysis__subheading' }, [term('Can the standard errors be trusted here?', 'assumptions')]));
    section.appendChild(h('p', { className: 'analysis__note', text: 'The standard errors, t-statistics, p-values and intervals above rest on assumptions about the errors. '
        + 'These are diagnostic warnings drawn from this sample, not formal tests. Exogeneity matters for the slope itself too: without it, the slope does not measure the effect of x alone.' }));
    section.appendChild(h('ul', { className: 'analysis__assumptions', dataset: { regressionAssumptions: '' } }, describeAssumptions(prepared).map(function (item) {
        return h('li', null, labelled(item, ASSUMPTION_NOTES));
    })));

    section.appendChild(workedCalculation(prepared));
    section.appendChild(observationsTable(prepared));
    renderMath(section);
    return observers;
}
