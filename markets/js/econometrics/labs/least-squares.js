// Topic 1 lab: move a line through a cloud of points and watch the residuals and their
// squares, against the least-squares minimum (ROADMAP.md M8, topic 1; CLAUDE.md §6A).
// The data are constructed for teaching and labelled as such wherever they appear.
import { ols } from '../../analytics/regression.js';
import { observeWidth } from '../../ui/charts.js';
import { h } from '../../ui/dom.js';
import { mathElement, renderMath, texNumber } from '../../ui/math.js';
import { createPlot, svg } from '../plot.js';

// Ten days at an ice-cream kiosk: temperature (°C) and cones sold. Constructed numbers,
// chosen so every step can be followed by hand; not observations of a real kiosk.
export const ICE_CREAM = Object.freeze({
    temperature: Object.freeze([14, 16, 17, 19, 21, 22, 24, 26, 28, 30]),
    sales: Object.freeze([96, 132, 128, 124, 130, 166, 146, 186, 172, 210])
});

// An unusual day, added on request: a cool day with a festival in town.
export const FESTIVAL_DAY = Object.freeze({ temperature: 15, sales: 215 });

// Where a reader's first line starts: a plausible but poor guess.
export const FIRST_GUESS = Object.freeze({ intercept: 70, slope: 3 });

export function dataset(withFestival) {
    const x = ICE_CREAM.temperature.slice();
    const y = ICE_CREAM.sales.slice();
    if (withFestival) {
        x.push(FESTIVAL_DAY.temperature);
        y.push(FESTIVAL_DAY.sales);
    }
    return { x: x, y: y };
}

// Σ (yᵢ − a − b·xᵢ)²: the sum of squared residuals of any line y = a + b·x.
export function sumOfSquaredResiduals(x, y, intercept, slope) {
    let total = 0;
    for (let index = 0; index < x.length; index += 1) {
        const residual = y[index] - intercept - slope * x[index];
        total += residual * residual;
    }
    return total;
}

// The same sum, split by turning the line about the point of averages (x̄, ȳ):
// SSR(b, d) = S_yy − 2b·S_xy + b²·S_xx + N·d², where d is how far the line passes above ȳ at x̄.
// The cross terms vanish because deviations from an average add up to zero, so the best
// slope does not depend on the line's height, and the best height is d = 0.
export function decomposedSSR(model, slope, height) {
    const d = height - model.meanY;
    return { slopePart: model.syy - 2 * slope * model.sxy + slope * slope * model.sxx, heightPart: model.n * d * d };
}

// The line's height at x̄ and its intercept are two descriptions of the same line.
export function heightAtMean(model, intercept, slope) {
    return intercept + slope * model.meanX;
}

export function interceptFromHeight(model, height, slope) {
    return height - slope * model.meanX;
}

const SLOPE_RANGE = Object.freeze({ min: 0, max: 12, step: 0.05 });
const HEIGHT_RANGE = Object.freeze({ min: 90, max: 210, step: 0.5 });
const X_DOMAIN = Object.freeze([12, 32]);
const Y_DOMAIN = Object.freeze([60, 240]);

const ONE_DECIMAL = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const TWO_DECIMALS = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 2, minimumFractionDigits: 2 });
const WHOLE = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });

function clamp(value, range) {
    return Math.min(range.max, Math.max(range.min, value));
}

// A short reading of how the reader's line compares with the least-squares line.
export function describeFit(model, line, x, y) {
    const ssr = sumOfSquaredResiduals(x, y, line.intercept, line.slope);
    const ratio = ssr / model.rss;
    const share = 1 - ssr / model.tss;
    const comparison = ratio < 1.0005
        ? 'This is the least-squares line: no other straight line has a smaller sum.'
        : 'That is ' + TWO_DECIMALS.format(ratio) + ' times the smallest sum any straight line can achieve, ' + WHOLE.format(model.rss) + '.';
    return {
        ssr: ssr,
        ratio: ratio,
        share: share,
        text: 'Your line misses by a total of ' + WHOLE.format(ssr) + ' squared cones. ' + comparison
            + (share < 0 ? ' It accounts for less of the variation in sales than a flat line at the average day’s sales would.' : '')
    };
}

// Mounts the lab in container. Returns a function that disconnects its resize observers.
export function mountLeastSquaresLab(container) {
    const state = { intercept: FIRST_GUESS.intercept, slope: FIRST_GUESS.slope, festival: false, squares: true, showOls: false };
    let data = dataset(false);
    let model = ols(data.x, data.y);

    // Controls
    const slopeInput = h('input', { type: 'range', id: 'lab-slope', min: SLOPE_RANGE.min, max: SLOPE_RANGE.max, step: SLOPE_RANGE.step, dataset: { labSlope: '' } });
    const heightInput = h('input', { type: 'range', id: 'lab-height', min: HEIGHT_RANGE.min, max: HEIGHT_RANGE.max, step: HEIGHT_RANGE.step, dataset: { labHeight: '' } });
    const slopeValue = h('output', { for: 'lab-slope', className: 'lab__value' });
    const heightValue = h('output', { for: 'lab-height', className: 'lab__value' });
    const squaresBox = h('input', { type: 'checkbox', id: 'lab-squares', dataset: { labSquares: '' } });
    squaresBox.checked = true;
    const olsBox = h('input', { type: 'checkbox', id: 'lab-ols', dataset: { labOls: '' } });
    const festivalBox = h('input', { type: 'checkbox', id: 'lab-festival', dataset: { labFestival: '' } });
    const fitButton = h('button', { type: 'button', className: 'range__button lab__button', dataset: { labFit: '' }, text: 'Fit by least squares' });
    const resetButton = h('button', { type: 'button', className: 'range__button lab__button', dataset: { labReset: '' }, text: 'Start again' });

    const scatter = h('div', { className: 'lab__plot', dataset: { labScatter: '' } });
    const bowl = h('div', { className: 'lab__plot lab__plot--small', dataset: { labBowl: '' } });
    const equation = h('p', { className: 'lab__equation', dataset: { labEquation: '' } });
    const meterFill = h('span', { className: 'lab__meter-fill' });
    const meterMinimum = h('span', { className: 'lab__meter-minimum' });
    const meter = h('div', { className: 'lab__meter', 'aria-hidden': 'true' }, [meterFill, meterMinimum]);
    const fitText = h('p', { className: 'lab__reading', dataset: { labReading: '' } });
    const shareText = h('p', { className: 'lab__reading lab__reading--secondary', dataset: { labShare: '' } });
    const announcer = h('p', { className: 'visually-hidden', 'aria-live': 'polite', dataset: { labAnnouncer: '' } });

    container.replaceChildren(
        h('div', { className: 'lab__figure' }, [
            h('p', { className: 'lab__title' }, ['Ice-cream sales against temperature: ', h('strong', { text: 'constructed data for illustration' })]),
            scatter,
            h('p', { className: 'lab__legend' }, [
                h('span', { className: 'lab__key lab__key--point' }), ' one day ',
                h('span', { className: 'lab__key lab__key--line' }), ' your line ',
                h('span', { className: 'lab__key lab__key--residual' }), ' residual ',
                h('span', { className: 'lab__key lab__key--square' }), ' squared residual ',
                h('span', { className: 'lab__key lab__key--mean' }), ' point of averages'
            ])
        ]),
        h('div', { className: 'lab__panel' }, [
            h('div', { className: 'lab__controls' }, [
                h('label', { className: 'lab__control', for: 'lab-slope' }, [
                    h('span', { className: 'lab__control-label', text: 'Slope: extra cones per °C' }), slopeInput, slopeValue
                ]),
                h('label', { className: 'lab__control', for: 'lab-height' }, [
                    h('span', { className: 'lab__control-label', dataset: { labHeightLabel: '' } }), heightInput, heightValue
                ]),
                h('div', { className: 'lab__buttons' }, [fitButton, resetButton]),
                h('label', { className: 'lab__check', for: 'lab-squares' }, [squaresBox, ' Draw each squared residual as a square']),
                h('label', { className: 'lab__check', for: 'lab-ols' }, [olsBox, ' Show the least-squares line for comparison']),
                h('label', { className: 'lab__check', for: 'lab-festival' }, [festivalBox, ' Add an unusual day: 15 °C, 215 cones (a festival)'])
            ]),
            h('div', { className: 'lab__results' }, [
                h('p', { className: 'lab__result-label', text: 'Your line' }),
                equation,
                h('p', { className: 'lab__result-label', text: 'Sum of squared residuals (bar), against the least-squares minimum (mark)' }),
                meter,
                fitText,
                shareText
            ])
        ]),
        h('div', { className: 'lab__figure lab__figure--small' }, [
            h('p', { className: 'lab__title', text: 'The sum of squared residuals for every slope, at the line’s current height' }),
            bowl,
            h('p', { className: 'lab__caption', text: 'The curve is a parabola: a bowl whose lowest point is the least-squares slope. The dot is your slope.' })
        ]),
        announcer
    );

    function render() {
        const line = { intercept: state.intercept, slope: state.slope };
        const height = heightAtMean(model, line.intercept, line.slope);
        slopeInput.value = String(line.slope);
        heightInput.value = String(height);
        slopeValue.textContent = TWO_DECIMALS.format(line.slope);
        heightValue.textContent = ONE_DECIMAL.format(height);
        slopeInput.setAttribute('aria-valuetext', TWO_DECIMALS.format(line.slope) + ' cones per degree');
        heightInput.setAttribute('aria-valuetext', ONE_DECIMAL.format(height) + ' cones at ' + ONE_DECIMAL.format(model.meanX) + ' degrees');
        container.querySelector('[data-lab-height-label]').textContent = 'Height of the line at the average temperature, '
            + ONE_DECIMAL.format(model.meanX) + ' °C (cones)';

        equation.replaceChildren(mathElement('\\text{sales} = ' + texNumber(ONE_DECIMAL.format(line.intercept))
            + (line.slope < 0 ? ' - ' : ' + ') + texNumber(TWO_DECIMALS.format(Math.abs(line.slope))) + ' \\times \\text{temperature}'));

        const fit = describeFit(model, line, data.x, data.y);
        fitText.textContent = fit.text;
        shareText.textContent = 'Share of the variation in sales your line accounts for: \\(1 - \\RSS / \\TSS = ' + texNumber(TWO_DECIMALS.format(fit.share))
            + '\\), against \\(R^2 = ' + TWO_DECIMALS.format(model.r2) + '\\) for the least-squares line.';
        renderMath(shareText);
        const scaleMax = Math.max(model.tss, fit.ssr) * 1.05;
        meterFill.style.width = (100 * fit.ssr / scaleMax).toFixed(2) + '%';
        meterMinimum.style.left = (100 * model.rss / scaleMax).toFixed(2) + '%';

        drawScatter(line, fit);
        drawBowl(line, height);
    }

    function drawScatter(line, fit) {
        const frame = createPlot(scatter, {
            xDomain: X_DOMAIN, yDomain: Y_DOMAIN, height: scatter.clientWidth && scatter.clientWidth < 480 ? 300 : 360,
            xLabel: 'Temperature (°C)', yLabel: 'Cones sold',
            label: 'Scatter plot of ' + data.x.length + ' constructed days of ice-cream sales against temperature, with your line. '
                + fit.text
        });
        const x = frame.x;
        const y = frame.y;
        const pixelsPerCone = Math.abs(y(1) - y(0));
        const right = frame.width - frame.margin.right;
        const at = function (value) { return line.intercept + line.slope * value; };
        if (state.squares) {
            data.x.forEach(function (value, index) {
                const residual = data.y[index] - at(value);
                const side = Math.abs(residual) * pixelsPerCone;
                const top = Math.min(y(data.y[index]), y(at(value)));
                // Draw each square beside its residual, to the left if it would cross the right edge.
                const left = x(value) + side > right ? x(value) - side : x(value);
                frame.plot.appendChild(svg('rect', { class: 'lab__square', x: left, y: top, width: side, height: side }));
            });
        }
        if (state.showOls) {
            frame.plot.appendChild(svg('line', {
                class: 'lab__ols', x1: x(X_DOMAIN[0]), x2: x(X_DOMAIN[1]),
                y1: y(model.intercept + model.slope * X_DOMAIN[0]), y2: y(model.intercept + model.slope * X_DOMAIN[1])
            }));
        }
        data.x.forEach(function (value, index) {
            frame.plot.appendChild(svg('line', { class: 'lab__residual', x1: x(value), x2: x(value), y1: y(data.y[index]), y2: y(at(value)) }));
        });
        frame.plot.appendChild(svg('line', { class: 'lab__line', x1: x(X_DOMAIN[0]), x2: x(X_DOMAIN[1]), y1: y(at(X_DOMAIN[0])), y2: y(at(X_DOMAIN[1])) }));
        data.x.forEach(function (value, index) {
            const festival = state.festival && index === data.x.length - 1;
            frame.plot.appendChild(svg('circle', { class: festival ? 'lab__point lab__point--festival' : 'lab__point', cx: x(value), cy: y(data.y[index]), r: 4.5 }));
        });
        const meanX = x(model.meanX);
        const meanY = y(model.meanY);
        frame.plot.appendChild(svg('g', { class: 'lab__mean' }, [
            svg('circle', { cx: meanX, cy: meanY, r: 6 }),
            svg('line', { x1: meanX - 9, x2: meanX + 9, y1: meanY, y2: meanY }),
            svg('line', { x1: meanX, x2: meanX, y1: meanY - 9, y2: meanY + 9 })
        ]));
    }

    function drawBowl(line, height) {
        const parts = function (slope) { const p = decomposedSSR(model, slope, height); return p.slopePart + p.heightPart; };
        const top = Math.max(parts(SLOPE_RANGE.min), parts(SLOPE_RANGE.max), decomposedSSR(model, 0, model.meanY).slopePart) * 1.08;
        const frame = createPlot(bowl, {
            xDomain: [SLOPE_RANGE.min, SLOPE_RANGE.max], yDomain: [0, top], height: 220,
            xLabel: 'Slope (cones per °C)', yLabel: 'Sum of squared residuals', yTickCount: 4,
            formatY: function (value) { return WHOLE.format(value); },
            label: 'The sum of squared residuals for slopes from 0 to 12 at the line’s current height: a parabola with its lowest point at the least-squares slope, '
                + TWO_DECIMALS.format(model.slope) + ' cones per degree. Your slope is ' + TWO_DECIMALS.format(line.slope) + '.'
        });
        const points = [];
        for (let step = 0; step <= 120; step += 1) {
            const slope = SLOPE_RANGE.min + (SLOPE_RANGE.max - SLOPE_RANGE.min) * step / 120;
            points.push(frame.x(slope).toFixed(1) + ',' + frame.y(parts(slope)).toFixed(1));
        }
        frame.plot.appendChild(svg('line', { class: 'lab__ols', x1: frame.x(model.slope), x2: frame.x(model.slope), y1: frame.y(0), y2: frame.y(top) }));
        frame.plot.appendChild(svg('polyline', { class: 'lab__bowl', points: points.join(' ') }));
        frame.plot.appendChild(svg('circle', { class: 'lab__point lab__point--current', cx: frame.x(line.slope), cy: frame.y(parts(line.slope)), r: 5 }));
    }

    let announceTimer = 0;
    function announceSoon() {
        clearTimeout(announceTimer);
        announceTimer = setTimeout(function () { announcer.textContent = fitText.textContent; }, 600);
    }

    slopeInput.addEventListener('input', function () {
        // Turn the line about the point of averages: keep its height at x̄, change its slope.
        const height = heightAtMean(model, state.intercept, state.slope);
        state.slope = clamp(Number(slopeInput.value), SLOPE_RANGE);
        state.intercept = interceptFromHeight(model, height, state.slope);
        render();
        announceSoon();
    });
    heightInput.addEventListener('input', function () {
        state.intercept = interceptFromHeight(model, clamp(Number(heightInput.value), HEIGHT_RANGE), state.slope);
        render();
        announceSoon();
    });
    fitButton.addEventListener('click', function () {
        state.intercept = model.intercept;
        state.slope = model.slope;
        render();
        announcer.textContent = fitText.textContent;
    });
    resetButton.addEventListener('click', function () {
        state.intercept = FIRST_GUESS.intercept;
        state.slope = FIRST_GUESS.slope;
        render();
        announcer.textContent = fitText.textContent;
    });
    squaresBox.addEventListener('change', function () { state.squares = squaresBox.checked; render(); });
    olsBox.addEventListener('change', function () { state.showOls = olsBox.checked; render(); });
    festivalBox.addEventListener('change', function () {
        state.festival = festivalBox.checked;
        data = dataset(state.festival);
        model = ols(data.x, data.y);
        render();
        announcer.textContent = state.festival
            ? 'Festival day added. The least-squares slope is now ' + TWO_DECIMALS.format(model.slope) + ' cones per degree and its R² ' + TWO_DECIMALS.format(model.r2) + '.'
            : 'Festival day removed. The least-squares slope is ' + TWO_DECIMALS.format(model.slope) + ' cones per degree and its R² ' + TWO_DECIMALS.format(model.r2) + '.';
    });

    render();
    const observers = [observeWidth(scatter, render), observeWidth(bowl, render)];
    return function () { observers.forEach(function (disconnect) { disconnect(); }); };
}
