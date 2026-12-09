// Yield-curve snapshots and shape (ROADMAP.md Part B, W-07; DECISIONS.md D-023).
// Pure functions: no DOM, so the rules can be tested directly.
import { shiftDate, valueOnOrBefore } from '../data/seriesClient.js';
import { formatBasisPoints } from './format.js';

const DAY_MS = 24 * 60 * 60 * 1000;

// A tenor's observation must lie within this many calendar days of the requested
// date. Otherwise the curve would silently mix dates (for example, the 30-year bond
// was not issued from February 2002 to February 2006, so the last 30Y yield before
// 2004 is from 2002).
export const MAX_SNAPSHOT_GAP_DAYS = 7;

// Site conventions, not market standards (D-023).
export const FLAT_CURVE_BP = 10; // |2s10s| at or below this: the curve is described as flat.
export const FLAT_SEGMENT_BP = 5; // |move between adjacent tenors| at or below this: a flat segment.

function daysBetween(earlier, later) {
    return Math.round((Date.parse(later + 'T00:00:00Z') - Date.parse(earlier + 'T00:00:00Z')) / DAY_MS);
}

// The curve on or just before `date`. Every tenor must have an observation within
// MAX_SNAPSHOT_GAP_DAYS; tenors that do not are listed by index in `missing`.
export function snapshotAt(tenorSeries, date, label) {
    const values = [];
    const dates = [];
    const missing = [];
    tenorSeries.forEach(function (series, index) {
        const observation = valueOnOrBefore(series.points, date);
        if (!observation || daysBetween(observation.date, date) > MAX_SNAPSHOT_GAP_DAYS) {
            missing.push(index);
            values.push(null);
            return;
        }
        values.push(observation.value);
        dates.push(observation.date);
    });
    dates.sort();
    const snapshot = { label: label, date: dates.length ? dates[dates.length - 1] : date, values: values };
    if (missing.length) snapshot.missing = missing;
    return snapshot;
}

// The latest common curve and the preset comparisons (one month and one year
// earlier). Comparisons without a complete set of nearby observations are omitted.
export function buildCurveSnapshots(tenorSeries, presets = ['1m', '1y']) {
    if (!tenorSeries.length || tenorSeries.some(function (series) { return !series.points.length; })) return [];
    const latest = tenorSeries.map(function (series) {
        return series.points[series.points.length - 1].date;
    }).sort()[0];
    const targets = [{ label: 'Latest', date: latest }];
    if (presets.indexOf('1m') >= 0) targets.push({ label: '1 month earlier', date: shiftDate(latest, { months: 1 }) });
    if (presets.indexOf('1y') >= 0) targets.push({ label: '1 year earlier', date: shiftDate(latest, { years: 1 }) });
    return targets.map(function (target) {
        return snapshotAt(tenorSeries, target.date, target.label);
    }).filter(function (snapshot) { return !snapshot.missing; });
}

function valueFor(tenors, values, label) {
    const index = tenors.findIndex(function (tenor) { return tenor.label === label; });
    return index >= 0 && Number.isFinite(values[index]) ? values[index] : null;
}

// Long-minus-short spread in basis points, or null.
function spreadBp(tenors, values, short, long) {
    const a = valueFor(tenors, values, short);
    const b = valueFor(tenors, values, long);
    return a === null || b === null ? null : (b - a) * 100;
}

export function curveSpreads(tenors, values) {
    return {
        twosTens: spreadBp(tenors, values, '2Y', '10Y'),
        fivesThirties: spreadBp(tenors, values, '5Y', '30Y')
    };
}

export function classifySegment(moveBp) {
    if (Math.abs(moveBp) <= FLAT_SEGMENT_BP) return 'flat';
    return moveBp > 0 ? 'rising' : 'falling';
}

// Each step between adjacent maturities, with its move in basis points.
export function curveSegments(tenors, values) {
    const segments = [];
    for (let index = 1; index < tenors.length; index += 1) {
        const from = values[index - 1];
        const to = values[index];
        if (!Number.isFinite(from) || !Number.isFinite(to)) continue;
        const moveBp = (to - from) * 100;
        segments.push({ from: tenors[index - 1].label, to: tenors[index].label, moveBp: moveBp, slope: classifySegment(moveBp) });
    }
    return segments;
}

// 'upward' | 'flat' | 'inverted', from the 2s10s spread.
export function classifyCurve(twosTensBp) {
    if (!Number.isFinite(twosTensBp)) return null;
    if (Math.abs(twosTensBp) <= FLAT_CURVE_BP) return 'flat';
    return twosTensBp > 0 ? 'upward' : 'inverted';
}

const SHAPE_WORDS = Object.freeze({ upward: 'Upward-sloping', flat: 'Flat', inverted: 'Inverted' });

// One sentence on the curve's shape, for example
// "Upward-sloping: 2s10s +45 bp, 5s30s +62 bp." or
// "Inverted: 2s10s −52 bp, 5s30s −10 bp; yields fall from 2Y to 5Y and from 5Y to 10Y."
export function describeCurveShape(tenors, values) {
    const spreads = curveSpreads(tenors, values);
    const shape = classifyCurve(spreads.twosTens);
    if (!shape) return '';
    const parts = ['2s10s ' + formatBasisPoints(spreads.twosTens)];
    if (spreads.fivesThirties !== null) parts.push('5s30s ' + formatBasisPoints(spreads.fivesThirties));
    const falling = curveSegments(tenors, values).filter(function (segment) { return segment.slope === 'falling'; });
    let sentence = SHAPE_WORDS[shape] + ': ' + parts.join(', ');
    if (falling.length && shape !== 'inverted') {
        sentence += '; but inverted between ' + falling.map(function (segment) { return segment.from + ' and ' + segment.to; }).join(' and ');
    } else if (falling.length && shape === 'inverted') {
        sentence += '; yields fall from ' + falling.map(function (segment) { return segment.from + ' to ' + segment.to; }).join(' and from ');
    }
    return sentence + '.';
}
