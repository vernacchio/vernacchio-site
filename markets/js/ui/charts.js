// Hand-rolled SVG charts (DECISIONS.md D-016): no charting library, no build step.
// Every chart is drawn from observations returned by the API; nothing is interpolated
// or simulated. Each chart has a hover/keyboard crosshair and an accessible summary.
import { curveSegments, describeCurveShape } from './curve.js';
import { formatAxisDate, formatBasisPoints, formatObservationDate, formatValue, MINUS } from './format.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const DAY_MS = 24 * 60 * 60 * 1000;

export const SERIES_COLORS = Object.freeze(['#1f5f9e', '#c0642a', '#8a5bb0']);
export const SERIES_DASHES = Object.freeze(['', '6 4', '2 4']);

// Yield curve (D-023): the latest curve's segments are coloured by direction;
// comparison curves are muted and dashed.
export const SEGMENT_COLORS = Object.freeze({ rising: '#1f5f9e', flat: '#494747', falling: '#c0642a' });
export const COMPARISON_COLOR = '#8a847c';
export const COMPARISON_DASHES = Object.freeze(['6 4', '2 4']);
let curveFillCount = 0;

function svgElement(tag, attributes) {
    const element = document.createElementNS(SVG_NS, tag);
    Object.keys(attributes || {}).forEach(function (name) {
        element.setAttribute(name, String(attributes[name]));
    });
    return element;
}

// "Nice" axis ticks covering [min, max] (Heckbert's algorithm).
export function niceTicks(min, max, count) {
    if (!Number.isFinite(min) || !Number.isFinite(max)) return [];
    if (min === max) {
        const pad = Math.abs(min) * 0.01 || 1;
        min -= pad;
        max += pad;
    }
    const niceNumber = function (range, round) {
        const exponent = Math.floor(Math.log10(range));
        const fraction = range / Math.pow(10, exponent);
        let nice;
        if (round) nice = fraction < 1.5 ? 1 : fraction < 3 ? 2 : fraction < 7 ? 5 : 10;
        else nice = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10;
        return nice * Math.pow(10, exponent);
    };
    const step = niceNumber(niceNumber(max - min, false) / Math.max(count - 1, 1), true);
    const start = Math.floor(min / step) * step;
    const end = Math.ceil(max / step) * step;
    const ticks = [];
    for (let value = start; value <= end + step / 2; value += step) {
        ticks.push(Math.round(value / step) * step);
    }
    return ticks.map(function (value) { return Number(value.toPrecision(12)); });
}

function stepDecimals(ticks) {
    if (ticks.length < 2) return 0;
    const step = Math.abs(ticks[1] - ticks[0]);
    return Math.max(0, Math.min(4, -Math.floor(Math.log10(step) + 1e-9)));
}

function axisLabel(meta, value, decimals) {
    const text = new Intl.NumberFormat('en-GB', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals
    }).format(Math.abs(value));
    const sign = value < 0 ? MINUS : '';
    if (meta.unit === 'percent') return sign + text + '%';
    if (meta.unit === 'usd-per-barrel' || meta.unit === 'usd-per-ounce') return sign + '$' + text;
    return sign + text;
}

function scale(domainMin, domainMax, rangeMin, rangeMax) {
    const span = domainMax - domainMin || 1;
    return function (value) {
        return rangeMin + ((value - domainMin) / span) * (rangeMax - rangeMin);
    };
}

function chartSize(container) {
    const width = Math.max(280, Math.round(container.clientWidth || 640));
    return { width: width, height: width < 520 ? 220 : 280 };
}

function clearChart(container) {
    while (container.firstChild) container.removeChild(container.firstChild);
}

function createTooltip(container) {
    const tooltip = document.createElement('div');
    tooltip.className = 'chart__tooltip';
    tooltip.hidden = true;
    tooltip.setAttribute('aria-hidden', 'true');
    container.appendChild(tooltip);
    return tooltip;
}

function placeTooltip(tooltip, x, y, width) {
    tooltip.hidden = false;
    const tooltipWidth = tooltip.offsetWidth || 140;
    const left = x + 12 + tooltipWidth > width ? x - 12 - tooltipWidth : x + 12;
    tooltip.style.left = Math.max(0, left) + 'px';
    tooltip.style.top = Math.max(0, y - 12) + 'px';
}

// Date-axis ticks. Spans over ~3 years are labelled by year alone, so their
// ticks sit on 1 January (an evenly spaced tick in March labelled "2023"
// would misplace the year and could skip one). Shorter spans keep evenly
// spaced ticks, whose day-month or month-year labels are exact.
export function timeAxisTicks(start, end, tickCount) {
    const spanDays = (end - start) / DAY_MS;
    if (spanDays > 1100) {
        const first = new Date(start).getUTCFullYear() + 1;
        const last = new Date(end).getUTCFullYear();
        const years = last - first + 1;
        const step = [1, 2, 5, 10, 20, 25, 50].find(function (candidate) {
            return Math.ceil(years / candidate) <= tickCount;
        }) || 50;
        const ticks = [];
        for (let year = Math.ceil(first / step) * step; year <= last; year += step) {
            ticks.push(Date.UTC(year, 0, 1));
        }
        if (ticks.length) return ticks;
    }
    const ticks = [];
    for (let index = 0; index < tickCount; index += 1) {
        ticks.push(start + ((end - start) * index) / (tickCount - 1));
    }
    return ticks;
}

function drawTimeAxis(svg, start, end, x, size, margin) {
    const spanDays = (end - start) / DAY_MS;
    const xAxis = svgElement('g', { class: 'chart__axis chart__axis--x' });
    timeAxisTicks(start, end, size.width < 520 ? 3 : 5).forEach(function (time) {
        const position = x(time);
        const anchor = position - margin.left < 24 ? 'start'
            : size.width - margin.right - position < 24 ? 'end' : 'middle';
        const label = svgElement('text', { x: position, y: size.height - 8, 'text-anchor': anchor });
        label.textContent = formatAxisDate(time, spanDays);
        xAxis.appendChild(label);
    });
    svg.appendChild(xAxis);
}

function drawYAxis(svg, ticks, y, meta, margin, width) {
    const decimals = stepDecimals(ticks);
    const group = svgElement('g', { class: 'chart__axis chart__axis--y' });
    ticks.forEach(function (tick) {
        const position = y(tick);
        group.appendChild(svgElement('line', {
            x1: margin.left, x2: width - margin.right, y1: position, y2: position, class: 'chart__grid'
        }));
        const label = svgElement('text', { x: margin.left - 8, y: position, dy: '0.32em', 'text-anchor': 'end' });
        label.textContent = axisLabel(meta, tick, decimals);
        group.appendChild(label);
    });
    svg.appendChild(group);
}

function pathFor(points, x, y) {
    return points.map(function (point, index) {
        return (index === 0 ? 'M' : 'L') + x(point.x).toFixed(1) + ' ' + y(point.y).toFixed(1);
    }).join(' ');
}

// Index of the point whose x is nearest to the target (points sorted by x).
export function nearestIndex(points, target) {
    let low = 0;
    let high = points.length - 1;
    while (high - low > 1) {
        const middle = (low + high) >> 1;
        if (points[middle].x < target) low = middle; else high = middle;
    }
    return Math.abs(points[low].x - target) <= Math.abs(points[high].x - target) ? low : high;
}

// Line chart of one series over time.
// series: { points: [{ date, time, value }], meta: { unit, decimals, shortName } }
export function renderTimeSeriesChart(container, series) {
    clearChart(container);
    const points = series.points.map(function (point) {
        return { x: point.time, y: point.value, date: point.date };
    });
    if (points.length < 2) {
        const empty = document.createElement('p');
        empty.className = 'chart__empty';
        empty.textContent = 'Not enough observations in this range to draw a chart.';
        container.appendChild(empty);
        return;
    }

    const meta = series.meta;
    const size = chartSize(container);
    const margin = { top: 12, right: 14, bottom: 28, left: meta.unit === 'basis-points' ? 40 : 52 };
    const values = points.map(function (point) { return point.y; });
    // Optional fixed domain (for example −1 to +1 for a correlation), so charts stay comparable.
    const ticks = series.domain
        ? niceTicks(series.domain[0], series.domain[1], 5)
        : niceTicks(Math.min.apply(null, values), Math.max.apply(null, values), 5);
    const x = scale(points[0].x, points[points.length - 1].x, margin.left, size.width - margin.right);
    const y = scale(ticks[0], ticks[ticks.length - 1], size.height - margin.bottom, margin.top);

    const svg = svgElement('svg', {
        class: 'chart__svg',
        viewBox: '0 0 ' + size.width + ' ' + size.height,
        width: size.width,
        height: size.height,
        role: 'img',
        tabindex: 0
    });
    const first = points[0];
    const last = points[points.length - 1];
    const low = Math.min.apply(null, values);
    const high = Math.max.apply(null, values);
    svg.setAttribute('aria-label', (meta.shortName || meta.name) + ', ' + formatObservationDate(first.date)
        + ' to ' + formatObservationDate(last.date) + ': from ' + formatValue(meta, first.y) + ' to '
        + formatValue(meta, last.y) + ', range ' + formatValue(meta, low) + ' to ' + formatValue(meta, high)
        + '. Use the left and right arrow keys to read individual observations.');

    drawYAxis(svg, ticks, y, meta, margin, size.width);

    if ((meta.unit === 'basis-points' || series.zeroLine) && ticks[0] < 0 && ticks[ticks.length - 1] > 0) {
        svg.appendChild(svgElement('line', {
            x1: margin.left, x2: size.width - margin.right, y1: y(0), y2: y(0), class: 'chart__zero'
        }));
    }
    // Optional dashed reference level, labelled on the chart (for example the full-sample value).
    if (series.reference && Number.isFinite(series.reference.value)) {
        const level = y(series.reference.value);
        svg.appendChild(svgElement('line', {
            x1: margin.left, x2: size.width - margin.right, y1: level, y2: level, class: 'chart__reference'
        }));
        const label = svgElement('text', {
            x: size.width - margin.right, y: level - 5, 'text-anchor': 'end', class: 'chart__reference-label'
        });
        label.textContent = series.reference.label;
        svg.appendChild(label);
    }

    drawTimeAxis(svg, first.x, last.x, x, size, margin);

    svg.appendChild(svgElement('path', {
        d: pathFor(points, x, y),
        class: 'chart__line',
        stroke: SERIES_COLORS[0]
    }));

    const crosshair = svgElement('line', {
        y1: margin.top, y2: size.height - margin.bottom, class: 'chart__crosshair', visibility: 'hidden'
    });
    const marker = svgElement('circle', { r: 4, class: 'chart__marker', fill: SERIES_COLORS[0], visibility: 'hidden' });
    svg.appendChild(crosshair);
    svg.appendChild(marker);

    const overlay = svgElement('rect', {
        x: margin.left,
        y: margin.top,
        width: size.width - margin.left - margin.right,
        height: size.height - margin.top - margin.bottom,
        class: 'chart__overlay'
    });
    svg.appendChild(overlay);
    container.appendChild(svg);
    const tooltip = createTooltip(container);

    let active = null;
    const show = function (index) {
        active = index;
        const point = points[index];
        const px = x(point.x);
        const py = y(point.y);
        crosshair.setAttribute('x1', px);
        crosshair.setAttribute('x2', px);
        crosshair.setAttribute('visibility', 'visible');
        marker.setAttribute('cx', px);
        marker.setAttribute('cy', py);
        marker.setAttribute('visibility', 'visible');
        tooltip.textContent = '';
        const date = document.createElement('span');
        date.className = 'chart__tooltip-date';
        date.textContent = formatObservationDate(point.date);
        const value = document.createElement('strong');
        value.textContent = formatValue(meta, point.y);
        tooltip.appendChild(date);
        tooltip.appendChild(value);
        placeTooltip(tooltip, px, py, size.width);
    };
    const hide = function () {
        active = null;
        crosshair.setAttribute('visibility', 'hidden');
        marker.setAttribute('visibility', 'hidden');
        tooltip.hidden = true;
    };

    const fromPointer = function (event) {
        const bounds = svg.getBoundingClientRect();
        const ratio = bounds.width ? size.width / bounds.width : 1;
        const pointerX = (event.clientX - bounds.left) * ratio;
        const time = points[0].x + ((pointerX - margin.left) / (size.width - margin.left - margin.right))
            * (last.x - first.x);
        show(nearestIndex(points, time));
    };
    overlay.addEventListener('pointermove', fromPointer);
    overlay.addEventListener('pointerdown', fromPointer);
    overlay.addEventListener('pointerleave', hide);
    svg.addEventListener('blur', hide);
    svg.addEventListener('keydown', function (event) {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' && event.key !== 'Home' && event.key !== 'End') return;
        event.preventDefault();
        if (event.key === 'Home') return show(0);
        if (event.key === 'End') return show(points.length - 1);
        const start = active === null ? points.length - 1 : active;
        show(Math.max(0, Math.min(points.length - 1, start + (event.key === 'ArrowLeft' ? -1 : 1))));
    });
}

// Several series on one axis, for example prices rebased to 100 (Analysis page, M3.1).
// Never two y-axes: every line shares the same scale and unit.
// keys: ISO period dates; lines: [{ label, values: [number] }]; meta: { unit, decimals }.
export const MULTI_COLORS = Object.freeze(['#1f5f9e', '#c0642a', '#8a5bb0', '#494747']);
export const MULTI_DASHES = Object.freeze(['', '6 4', '2 4', '8 3 2 3']);

export function renderMultiSeriesChart(container, { keys, lines, meta, summary }) {
    clearChart(container);
    if (keys.length < 2) {
        const empty = document.createElement('p');
        empty.className = 'chart__empty';
        empty.textContent = 'Not enough common observations to draw a chart.';
        container.appendChild(empty);
        return;
    }
    const times = keys.map(function (key) { return Date.parse(key + 'T00:00:00Z'); });
    const size = chartSize(container);
    const margin = { top: 12, right: 14, bottom: 28, left: 52 };
    const values = [];
    lines.forEach(function (line) { line.values.forEach(function (value) { if (Number.isFinite(value)) values.push(value); }); });
    const ticks = niceTicks(Math.min.apply(null, values), Math.max.apply(null, values), 5);
    const x = scale(times[0], times[times.length - 1], margin.left, size.width - margin.right);
    const y = scale(ticks[0], ticks[ticks.length - 1], size.height - margin.bottom, margin.top);

    const svg = svgElement('svg', {
        class: 'chart__svg',
        viewBox: '0 0 ' + size.width + ' ' + size.height,
        width: size.width,
        height: size.height,
        role: 'img',
        tabindex: 0
    });
    svg.setAttribute('aria-label', (summary || 'Comparison chart') + '. Use the left and right arrow keys to read individual periods.');
    drawYAxis(svg, ticks, y, meta, margin, size.width);

    drawTimeAxis(svg, times[0], times[times.length - 1], x, size, margin);

    lines.forEach(function (line, lineIndex) {
        const points = [];
        line.values.forEach(function (value, index) { if (Number.isFinite(value)) points.push({ x: times[index], y: value }); });
        svg.appendChild(svgElement('path', {
            d: pathFor(points, x, y),
            class: 'chart__line',
            stroke: MULTI_COLORS[lineIndex % MULTI_COLORS.length],
            'stroke-dasharray': MULTI_DASHES[lineIndex % MULTI_DASHES.length] || 'none'
        }));
    });

    const crosshair = svgElement('line', {
        y1: margin.top, y2: size.height - margin.bottom, class: 'chart__crosshair', visibility: 'hidden'
    });
    svg.appendChild(crosshair);
    const overlay = svgElement('rect', {
        x: margin.left,
        y: margin.top,
        width: size.width - margin.left - margin.right,
        height: size.height - margin.top - margin.bottom,
        class: 'chart__overlay'
    });
    svg.appendChild(overlay);
    container.appendChild(svg);
    const tooltip = createTooltip(container);
    const points = times.map(function (time) { return { x: time }; });

    let active = null;
    const show = function (index) {
        active = index;
        const px = x(times[index]);
        crosshair.setAttribute('x1', px);
        crosshair.setAttribute('x2', px);
        crosshair.setAttribute('visibility', 'visible');
        tooltip.textContent = '';
        const heading = document.createElement('span');
        heading.className = 'chart__tooltip-date';
        heading.textContent = formatObservationDate(keys[index]);
        tooltip.appendChild(heading);
        lines.forEach(function (line, lineIndex) {
            const row = document.createElement('span');
            row.className = 'chart__tooltip-row';
            const swatch = document.createElement('i');
            swatch.className = 'chart__swatch';
            swatch.style.background = MULTI_COLORS[lineIndex % MULTI_COLORS.length];
            row.appendChild(swatch);
            row.appendChild(document.createTextNode(line.label + ' '));
            const value = document.createElement('strong');
            value.textContent = formatValue(meta, line.values[index]);
            row.appendChild(value);
            tooltip.appendChild(row);
        });
        placeTooltip(tooltip, px, margin.top, size.width);
    };
    const hide = function () {
        active = null;
        crosshair.setAttribute('visibility', 'hidden');
        tooltip.hidden = true;
    };
    const fromPointer = function (event) {
        const bounds = svg.getBoundingClientRect();
        const ratio = bounds.width ? size.width / bounds.width : 1;
        const pointerX = (event.clientX - bounds.left) * ratio;
        const time = times[0] + ((pointerX - margin.left) / (size.width - margin.left - margin.right)) * (times[times.length - 1] - times[0]);
        show(nearestIndex(points, time));
    };
    overlay.addEventListener('pointermove', fromPointer);
    overlay.addEventListener('pointerdown', fromPointer);
    overlay.addEventListener('pointerleave', hide);
    svg.addEventListener('blur', hide);
    svg.addEventListener('keydown', function (event) {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        event.preventDefault();
        const start = active === null ? times.length - 1 : active;
        show(Math.max(0, Math.min(times.length - 1, start + (event.key === 'ArrowLeft' ? -1 : 1))));
    });
}

// Yield curve: yield against maturity, one line per snapshot date.
// tenors: [{ label: '2Y', years: 2 }]; snapshots: [{ label, date, values: [number|null] }]
export function renderCurveChart(container, { tenors, snapshots, meta }) {
    clearChart(container);
    const size = chartSize(container);
    const margin = { top: 14, right: 18, bottom: 30, left: 52 };
    const values = [];
    snapshots.forEach(function (snapshot) {
        snapshot.values.forEach(function (value) { if (Number.isFinite(value)) values.push(value); });
    });
    if (!values.length) {
        const empty = document.createElement('p');
        empty.className = 'chart__empty';
        empty.textContent = 'The yield curve could not be drawn from the available observations.';
        container.appendChild(empty);
        return;
    }

    const ticks = niceTicks(Math.min.apply(null, values), Math.max.apply(null, values), 5);
    const years = tenors.map(function (tenor) { return tenor.years; });
    const x = scale(years[0], years[years.length - 1], margin.left + 10, size.width - margin.right - 10);
    const y = scale(ticks[0], ticks[ticks.length - 1], size.height - margin.bottom, margin.top);

    const svg = svgElement('svg', {
        class: 'chart__svg',
        viewBox: '0 0 ' + size.width + ' ' + size.height,
        width: size.width,
        height: size.height,
        role: 'img',
        tabindex: 0
    });
    svg.setAttribute('aria-label', 'US Treasury yield curve. ' + describeCurveShape(tenors, snapshots[0].values) + ' ' + snapshots.map(function (snapshot) {
        return snapshot.label + ' (' + formatObservationDate(snapshot.date) + '): ' + tenors.map(function (tenor, index) {
            return tenor.label + ' ' + formatValue(meta, snapshot.values[index]);
        }).join(', ');
    }).join('. ') + '.');

    drawYAxis(svg, ticks, y, meta, margin, size.width);

    const xAxis = svgElement('g', { class: 'chart__axis chart__axis--x' });
    tenors.forEach(function (tenor) {
        const label = svgElement('text', { x: x(tenor.years), y: size.height - 8, 'text-anchor': 'middle' });
        label.textContent = tenor.label;
        xAxis.appendChild(label);
    });
    svg.appendChild(xAxis);

    // Comparison curves first, thin, muted and dashed, so the latest curve leads.
    const pointsFor = function (snapshot) {
        const points = [];
        snapshot.values.forEach(function (value, tenorIndex) {
            if (Number.isFinite(value)) points.push({ x: tenors[tenorIndex].years, y: value });
        });
        return points;
    };
    snapshots.slice(1).reverse().forEach(function (snapshot) {
        const index = snapshots.indexOf(snapshot);
        const points = pointsFor(snapshot);
        svg.appendChild(svgElement('path', {
            d: pathFor(points, x, y),
            class: 'chart__line chart__line--comparison',
            stroke: COMPARISON_COLOR,
            'stroke-dasharray': COMPARISON_DASHES[(index - 1) % COMPARISON_DASHES.length]
        }));
        points.forEach(function (point) {
            svg.appendChild(svgElement('circle', {
                cx: x(point.x), cy: y(point.y), r: 3, class: 'chart__marker', fill: COMPARISON_COLOR
            }));
        });
    });

    // The latest curve: a faint fill beneath it, then each step between maturities
    // coloured by direction (rising, flat or falling; DECISIONS.md D-023).
    const latestPoints = pointsFor(snapshots[0]);
    if (latestPoints.length > 1) {
        curveFillCount += 1;
        const fillId = 'curve-fill-' + curveFillCount;
        const defs = svgElement('defs', {});
        const gradient = svgElement('linearGradient', { id: fillId, x1: 0, y1: 0, x2: 0, y2: 1 });
        gradient.appendChild(svgElement('stop', { offset: '0%', 'stop-color': '#494747', 'stop-opacity': 0.1 }));
        gradient.appendChild(svgElement('stop', { offset: '100%', 'stop-color': '#494747', 'stop-opacity': 0 }));
        defs.appendChild(gradient);
        svg.appendChild(defs);
        const base = y(ticks[0]);
        svg.appendChild(svgElement('path', {
            d: pathFor(latestPoints, x, y) + ' L' + x(latestPoints[latestPoints.length - 1].x).toFixed(2) + ',' + base.toFixed(2)
                + ' L' + x(latestPoints[0].x).toFixed(2) + ',' + base.toFixed(2) + ' Z',
            class: 'chart__area',
            fill: 'url(#' + fillId + ')'
        }));
    }
    curveSegments(tenors, snapshots[0].values).forEach(function (segment) {
        const from = tenors.find(function (tenor) { return tenor.label === segment.from; });
        const to = tenors.find(function (tenor) { return tenor.label === segment.to; });
        svg.appendChild(svgElement('line', {
            x1: x(from.years), y1: y(snapshots[0].values[tenors.indexOf(from)]),
            x2: x(to.years), y2: y(snapshots[0].values[tenors.indexOf(to)]),
            class: 'chart__segment chart__segment--' + segment.slope,
            stroke: SEGMENT_COLORS[segment.slope]
        }));
    });
    // On narrow charts the short tenors crowd together: a label too close
    // to the previous one above the line moves below its point instead.
    let previousAboveX = -Infinity;
    latestPoints.forEach(function (point) {
        svg.appendChild(svgElement('circle', {
            cx: x(point.x), cy: y(point.y), r: 4, class: 'chart__marker', fill: '#2f2d2d'
        }));
        const below = x(point.x) - previousAboveX < 42;
        if (!below) previousAboveX = x(point.x);
        const label = svgElement('text', {
            x: x(point.x), y: y(point.y) + (below ? 18 : -10), 'text-anchor': 'middle', class: 'chart__value-label'
        });
        label.textContent = formatValue(meta, point.y);
        svg.appendChild(label);
    });

    const crosshair = svgElement('line', {
        y1: margin.top, y2: size.height - margin.bottom, class: 'chart__crosshair', visibility: 'hidden'
    });
    svg.appendChild(crosshair);
    const overlay = svgElement('rect', {
        x: margin.left,
        y: margin.top,
        width: size.width - margin.left - margin.right,
        height: size.height - margin.top - margin.bottom,
        class: 'chart__overlay'
    });
    svg.appendChild(overlay);
    container.appendChild(svg);
    const tooltip = createTooltip(container);

    const tenorPoints = tenors.map(function (tenor) { return { x: tenor.years }; });
    let active = null;
    const show = function (index) {
        active = index;
        const px = x(tenors[index].years);
        crosshair.setAttribute('x1', px);
        crosshair.setAttribute('x2', px);
        crosshair.setAttribute('visibility', 'visible');
        tooltip.textContent = '';
        const heading = document.createElement('span');
        heading.className = 'chart__tooltip-date';
        heading.textContent = tenors[index].label + ' yield';
        tooltip.appendChild(heading);
        snapshots.forEach(function (snapshot, snapshotIndex) {
            const row = document.createElement('span');
            row.className = 'chart__tooltip-row';
            const swatch = document.createElement('i');
            swatch.className = 'chart__swatch ' + (snapshotIndex === 0 ? 'chart__swatch--latest' : 'chart__swatch--comparison');
            row.appendChild(swatch);
            row.appendChild(document.createTextNode(snapshot.label + ' '));
            const value = document.createElement('strong');
            value.textContent = formatValue(meta, snapshot.values[index]);
            row.appendChild(value);
            const latestValue = snapshots[0].values[index];
            if (snapshotIndex > 0 && Number.isFinite(latestValue) && Number.isFinite(snapshot.values[index])) {
                row.appendChild(document.createTextNode(' (latest ' + formatBasisPoints((latestValue - snapshot.values[index]) * 100) + ')'));
            }
            tooltip.appendChild(row);
        });
        const topValue = Math.max.apply(null, snapshots.map(function (snapshot) {
            return Number.isFinite(snapshot.values[index]) ? snapshot.values[index] : -Infinity;
        }));
        placeTooltip(tooltip, px, Number.isFinite(topValue) ? y(topValue) : margin.top, size.width);
    };
    const hide = function () {
        active = null;
        crosshair.setAttribute('visibility', 'hidden');
        tooltip.hidden = true;
    };
    const fromPointer = function (event) {
        const bounds = svg.getBoundingClientRect();
        const ratio = bounds.width ? size.width / bounds.width : 1;
        const pointerX = (event.clientX - bounds.left) * ratio;
        const target = years[0] + ((pointerX - x(years[0])) / (x(years[years.length - 1]) - x(years[0])))
            * (years[years.length - 1] - years[0]);
        show(nearestIndex(tenorPoints, target));
    };
    overlay.addEventListener('pointermove', fromPointer);
    overlay.addEventListener('pointerdown', fromPointer);
    overlay.addEventListener('pointerleave', hide);
    svg.addEventListener('blur', hide);
    svg.addEventListener('keydown', function (event) {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        event.preventDefault();
        const start = active === null ? tenors.length - 1 : active;
        show(Math.max(0, Math.min(tenors.length - 1, start + (event.key === 'ArrowLeft' ? -1 : 1))));
    });
}

// Scatter of paired changes with a fitted straight line (Analysis page, M3.3).
// points: [{ key, x, y }] in time order; xMeta, yMeta: { unit, decimals } for the axes;
// xLabel, yLabel: axis titles; line: { intercept, slope }, drawn only across the
// observed range of x (no extrapolation); summary: the accessible description;
// describePoint(point, index): [{ label, value }] rows for the tooltip.
export function renderScatterChart(container, { points, xMeta, yMeta, xLabel, yLabel, line, lineLabel, summary, describePoint }) {
    clearChart(container);
    if (points.length < 3) {
        const empty = document.createElement('p');
        empty.className = 'chart__empty';
        empty.textContent = 'Not enough observations to draw a scatter plot.';
        container.appendChild(empty);
        return;
    }
    const width = Math.max(280, Math.round(container.clientWidth || 640));
    const size = { width: width, height: width < 520 ? 300 : 360 };
    const margin = { top: 26, right: 16, bottom: 46, left: 52 };
    const xs = points.map(function (point) { return point.x; });
    const ys = points.map(function (point) { return point.y; });
    const minX = Math.min.apply(null, xs);
    const maxX = Math.max.apply(null, xs);
    const xTicks = niceTicks(minX, maxX, width < 520 ? 5 : 7);
    // The y-axis covers the dots and both ends of the fitted line, so the line is never clipped.
    const yRange = line ? ys.concat([line.intercept + line.slope * minX, line.intercept + line.slope * maxX]) : ys;
    const yTicks = niceTicks(Math.min.apply(null, yRange), Math.max.apply(null, yRange), 6);
    const x = scale(xTicks[0], xTicks[xTicks.length - 1], margin.left, size.width - margin.right);
    const y = scale(yTicks[0], yTicks[yTicks.length - 1], size.height - margin.bottom, margin.top);

    const svg = svgElement('svg', {
        class: 'chart__svg chart__svg--scatter',
        viewBox: '0 0 ' + size.width + ' ' + size.height,
        width: size.width,
        height: size.height,
        role: 'img',
        tabindex: 0
    });
    svg.setAttribute('aria-label', summary + ' Use the left and right arrow keys to read individual periods in date order.');

    drawYAxis(svg, yTicks, y, yMeta, margin, size.width);
    const xDecimals = stepDecimals(xTicks);
    const xAxis = svgElement('g', { class: 'chart__axis chart__axis--x' });
    xTicks.forEach(function (tick) {
        const position = x(tick);
        xAxis.appendChild(svgElement('line', {
            x1: position, x2: position, y1: margin.top, y2: size.height - margin.bottom, class: 'chart__grid'
        }));
        const label = svgElement('text', { x: position, y: size.height - margin.bottom + 16, 'text-anchor': 'middle' });
        label.textContent = axisLabel(xMeta, tick, xDecimals);
        xAxis.appendChild(label);
    });
    svg.appendChild(xAxis);
    if (xTicks[0] < 0 && xTicks[xTicks.length - 1] > 0) {
        svg.appendChild(svgElement('line', { x1: x(0), x2: x(0), y1: margin.top, y2: size.height - margin.bottom, class: 'chart__zero' }));
    }
    if (yTicks[0] < 0 && yTicks[yTicks.length - 1] > 0) {
        svg.appendChild(svgElement('line', { x1: margin.left, x2: size.width - margin.right, y1: y(0), y2: y(0), class: 'chart__zero' }));
    }

    const titles = svgElement('g', { class: 'chart__axis-title' });
    const yTitle = svgElement('text', { x: 4, y: 12, 'text-anchor': 'start' });
    yTitle.textContent = '↑ ' + yLabel;
    const xTitle = svgElement('text', { x: size.width - margin.right, y: size.height - 6, 'text-anchor': 'end' });
    xTitle.textContent = xLabel + ' →';
    titles.appendChild(yTitle);
    titles.appendChild(xTitle);
    svg.appendChild(titles);

    const dots = svgElement('g', { class: 'chart__dots' });
    points.forEach(function (point) {
        dots.appendChild(svgElement('circle', { cx: x(point.x).toFixed(1), cy: y(point.y).toFixed(1), r: 3, class: 'chart__dot' }));
    });
    svg.appendChild(dots);

    if (line) {
        const x1 = x(minX);
        const x2 = x(maxX);
        const y1 = y(line.intercept + line.slope * minX);
        const y2 = y(line.intercept + line.slope * maxX);
        svg.appendChild(svgElement('line', { x1: x1, x2: x2, y1: y1, y2: y2, class: 'chart__fit', stroke: SERIES_COLORS[0] }));
        if (lineLabel) {
            // Labelled just above the line's higher end: the right end for a rising line, the left for a falling one.
            const rising = line.slope >= 0;
            const label = svgElement('text', {
                x: rising ? x2 : x1, y: Math.max(margin.top + 10, (rising ? y2 : y1) - 8),
                'text-anchor': rising ? 'end' : 'start', class: 'chart__fit-label'
            });
            label.textContent = lineLabel;
            svg.appendChild(label);
        }
    }

    const marker = svgElement('circle', { r: 5, class: 'chart__marker', fill: SERIES_COLORS[0], visibility: 'hidden' });
    svg.appendChild(marker);
    const overlay = svgElement('rect', {
        x: margin.left,
        y: margin.top,
        width: size.width - margin.left - margin.right,
        height: size.height - margin.top - margin.bottom,
        class: 'chart__overlay'
    });
    svg.appendChild(overlay);
    container.appendChild(svg);
    const tooltip = createTooltip(container);
    // The tooltip is visual only; keyboard steps are also announced to screen readers.
    const announcer = document.createElement('p');
    announcer.className = 'visually-hidden';
    announcer.setAttribute('aria-live', 'polite');
    container.appendChild(announcer);

    let active = null;
    const show = function (index, announce) {
        active = index;
        const point = points[index];
        const px = x(point.x);
        const py = y(point.y);
        if (announce) {
            announcer.textContent = formatObservationDate(point.key) + ': ' + (describePoint ? describePoint(point, index) : []).map(function (item) {
                return item.label + ' ' + item.value;
            }).join(', ');
        }
        marker.setAttribute('cx', px);
        marker.setAttribute('cy', py);
        marker.setAttribute('visibility', 'visible');
        tooltip.textContent = '';
        const date = document.createElement('span');
        date.className = 'chart__tooltip-date';
        date.textContent = formatObservationDate(point.key);
        tooltip.appendChild(date);
        (describePoint ? describePoint(point, index) : []).forEach(function (item) {
            const row = document.createElement('span');
            row.className = 'chart__tooltip-row';
            const label = document.createElement('span');
            label.textContent = item.label;
            const value = document.createElement('strong');
            value.textContent = item.value;
            row.appendChild(label);
            row.appendChild(value);
            tooltip.appendChild(row);
        });
        placeTooltip(tooltip, px, py, size.width);
    };
    const hide = function () {
        active = null;
        marker.setAttribute('visibility', 'hidden');
        tooltip.hidden = true;
    };
    // The nearest point on screen, if within reach of the pointer.
    const fromPointer = function (event) {
        const bounds = svg.getBoundingClientRect();
        const ratio = bounds.width ? size.width / bounds.width : 1;
        const pointerX = (event.clientX - bounds.left) * ratio;
        const pointerY = (event.clientY - bounds.top) * ratio;
        let best = -1;
        let bestDistance = 24 * 24;
        points.forEach(function (point, index) {
            const dx = x(point.x) - pointerX;
            const dy = y(point.y) - pointerY;
            const distance = dx * dx + dy * dy;
            if (distance < bestDistance) {
                bestDistance = distance;
                best = index;
            }
        });
        if (best >= 0) show(best); else hide();
    };
    overlay.addEventListener('pointermove', fromPointer);
    overlay.addEventListener('pointerdown', fromPointer);
    overlay.addEventListener('pointerleave', hide);
    svg.addEventListener('blur', hide);
    svg.addEventListener('keydown', function (event) {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' && event.key !== 'Home' && event.key !== 'End') return;
        event.preventDefault();
        if (event.key === 'Home') return show(0, true);
        if (event.key === 'End') return show(points.length - 1, true);
        const start = active === null ? points.length - 1 : active;
        show(Math.max(0, Math.min(points.length - 1, start + (event.key === 'ArrowLeft' ? -1 : 1))), true);
    });
}

// Re-renders a chart when its container changes width (debounced to animation frames).
export function observeWidth(container, render) {
    if (typeof ResizeObserver !== 'function') return function () {};
    let lastWidth = container.clientWidth;
    let frame = 0;
    const observer = new ResizeObserver(function () {
        const width = container.clientWidth;
        if (Math.abs(width - lastWidth) < 4) return;
        lastWidth = width;
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(render);
    });
    observer.observe(container);
    return function () { observer.disconnect(); };
}

// Small, axis-free line for a headline figure: first and last values are labelled.
export function renderSparkline(container, points, meta) {
    clearChart(container);
    if (points.length < 2) return;
    const width = 320;
    const height = 72;
    const pad = { top: 8, right: 8, bottom: 8, left: 8 };
    const values = points.map(function (point) { return point.value; });
    const low = Math.min.apply(null, values);
    const high = Math.max.apply(null, values);
    const x = scale(points[0].time, points[points.length - 1].time, pad.left, width - pad.right);
    const y = scale(low, high === low ? low + 1 : high, height - pad.bottom, pad.top);
    const first = points[0];
    const last = points[points.length - 1];

    const svg = svgElement('svg', {
        class: 'sparkline',
        viewBox: '0 0 ' + width + ' ' + height,
        preserveAspectRatio: 'none',
        role: 'img'
    });
    svg.setAttribute('aria-label', (meta.shortName || meta.name) + ' from ' + formatValue(meta, first.value)
        + ' on ' + formatObservationDate(first.date) + ' to ' + formatValue(meta, last.value) + ' on '
        + formatObservationDate(last.date) + '; range ' + formatValue(meta, low) + ' to ' + formatValue(meta, high) + '.');
    svg.appendChild(svgElement('path', {
        d: pathFor(points.map(function (point) { return { x: point.time, y: point.value }; }), x, y),
        class: 'sparkline__line',
        stroke: SERIES_COLORS[0],
        'vector-effect': 'non-scaling-stroke'
    }));
    container.appendChild(svg);

    const labels = document.createElement('p');
    labels.className = 'sparkline__labels';
    const start = document.createElement('span');
    start.textContent = formatObservationDate(first.date) + ' ' + formatValue(meta, first.value);
    const end = document.createElement('span');
    end.textContent = formatObservationDate(last.date) + ' ' + formatValue(meta, last.value);
    labels.appendChild(start);
    labels.appendChild(end);
    container.appendChild(labels);
}
