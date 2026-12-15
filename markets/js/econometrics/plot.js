// A small SVG plotting layer for teaching figures in Econometrics on the Trading Floor
// (DECISIONS.md D-027). The market charts in ui/charts.js draw dated series; these figures
// draw fixed-domain x–y plots that a lab redraws as its controls move. Tick placement
// (niceTicks) is shared with the market charts.
import { niceTicks } from '../ui/charts.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

export function svg(tag, attributes, children) {
    const element = document.createElementNS(SVG_NS, tag);
    Object.keys(attributes || {}).forEach(function (name) {
        const value = attributes[name];
        if (value === null || value === undefined || value === false) return;
        if (name === 'text') element.textContent = value;
        else element.setAttribute(name, String(value));
    });
    (children || []).forEach(function (child) { if (child) element.appendChild(child); });
    return element;
}

// Maps a domain [d0, d1] linearly onto a range [r0, r1].
export function linearScale(domain, range) {
    const span = domain[1] - domain[0];
    const scale = function (value) { return range[0] + ((value - domain[0]) / span) * (range[1] - range[0]); };
    scale.domain = domain;
    scale.range = range;
    scale.invert = function (pixel) { return domain[0] + ((pixel - range[0]) / (range[1] - range[0])) * span; };
    return scale;
}

const DEFAULT_MARGIN = Object.freeze({ top: 14, right: 16, bottom: 44, left: 56 });

// Draws the frame of a plot (grid, axes, tick labels, axis titles) into a new <svg> inside
// container, and returns { svg, x, y, plot, clipId } for the caller to draw into `plot`,
// which is clipped to the plotting area. Width follows the container; height is fixed.
let clipCount = 0;
export function createPlot(container, {
    xDomain, yDomain, height = 320, margin = DEFAULT_MARGIN, xLabel, yLabel, label,
    xTickCount = 6, yTickCount = 5, formatX = String, formatY = String
}) {
    const width = Math.max(280, container.clientWidth || 640);
    const x = linearScale(xDomain, [margin.left, width - margin.right]);
    const y = linearScale(yDomain, [height - margin.bottom, margin.top]);
    clipCount += 1;
    const clipId = 'plot-clip-' + clipCount;
    const root = svg('svg', { class: 'plot', width: width, height: height, viewBox: '0 0 ' + width + ' ' + height, role: 'img', 'aria-label': label || null });
    root.appendChild(svg('defs', null, [svg('clipPath', { id: clipId }, [
        svg('rect', { x: margin.left, y: margin.top, width: width - margin.left - margin.right, height: height - margin.top - margin.bottom })
    ])]));

    const grid = svg('g', { class: 'plot__grid', 'aria-hidden': 'true' });
    const ticksX = niceTicks(xDomain[0], xDomain[1], xTickCount).filter(function (v) { return v >= xDomain[0] && v <= xDomain[1]; });
    const ticksY = niceTicks(yDomain[0], yDomain[1], yTickCount).filter(function (v) { return v >= yDomain[0] && v <= yDomain[1]; });
    ticksY.forEach(function (value) {
        grid.appendChild(svg('line', { x1: margin.left, x2: width - margin.right, y1: y(value), y2: y(value) }));
        grid.appendChild(svg('text', { class: 'plot__tick', x: margin.left - 8, y: y(value), 'text-anchor': 'end', 'dominant-baseline': 'middle', text: formatY(value) }));
    });
    ticksX.forEach(function (value) {
        grid.appendChild(svg('line', { class: 'plot__grid-x', x1: x(value), x2: x(value), y1: margin.top, y2: height - margin.bottom }));
        grid.appendChild(svg('text', { class: 'plot__tick', x: x(value), y: height - margin.bottom + 16, 'text-anchor': 'middle', text: formatX(value) }));
    });
    grid.appendChild(svg('line', { class: 'plot__axis', x1: margin.left, x2: width - margin.right, y1: height - margin.bottom, y2: height - margin.bottom }));
    grid.appendChild(svg('line', { class: 'plot__axis', x1: margin.left, x2: margin.left, y1: margin.top, y2: height - margin.bottom }));
    if (xLabel) grid.appendChild(svg('text', { class: 'plot__label', x: (margin.left + width - margin.right) / 2, y: height - 6, 'text-anchor': 'middle', text: xLabel }));
    if (yLabel) grid.appendChild(svg('text', { class: 'plot__label', x: 12, y: margin.top - 2, 'text-anchor': 'start', transform: null, text: yLabel }));
    root.appendChild(grid);

    const plot = svg('g', { class: 'plot__content', 'clip-path': 'url(#' + clipId + ')' });
    root.appendChild(plot);
    container.replaceChildren(root);
    return { svg: root, x: x, y: y, plot: plot, width: width, height: height, margin: margin };
}
