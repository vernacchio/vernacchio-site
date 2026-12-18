// Correlation horizons and the written reading of one pair (DECISIONS.md D-036).
//
// The latest 13-, 26- and 52-week correlations sit beside the full-sample value, each with its
// own N, dates and interval, and the text that reads them uses only the computed statistics
// and the relationship knowledge in relationships.js. Patterns across horizons are described,
// with their sampling uncertainty, never diagnosed: nothing here claims a regime change,
// a cause or a forecast. Pure functions, no DOM.
import { horizonCorrelations, meanRolling, mostInfluential } from '../analytics/correlation.js';
import { formatObservationDate, formatValue } from '../ui/format.js';
import { PROFILES } from './relationships.js';

// The same calendar spans at each frequency, counted in that frequency's own changes: 13 weekly
// changes are 13 weeks, but 13 weeks of daily data are about 63 daily changes.
export const HORIZONS = Object.freeze({
    weekly: Object.freeze([
        { periods: 13, label: '13 weeks', adjective: '13-week' },
        { periods: 26, label: '26 weeks', adjective: '26-week' },
        { periods: 52, label: '52 weeks', adjective: '52-week' }
    ]),
    daily: Object.freeze([
        { periods: 63, label: '63 days', adjective: '63-day', span: 'about 13 weeks' },
        { periods: 126, label: '126 days', adjective: '126-day', span: 'about 26 weeks' },
        { periods: 252, label: '252 days', adjective: '252-day', span: 'about 52 weeks' }
    ]),
    monthly: Object.freeze([
        { periods: 3, label: '3 months', adjective: '3-month' },
        { periods: 6, label: '6 months', adjective: '6-month' },
        { periods: 12, label: '12 months', adjective: '12-month' }
    ])
});

// A horizon needs at least this many changes for a coefficient: the same minimum as a
// calendar year in the by-year table.
export const MIN_HORIZON_CHANGES = 10;

// Differences in r smaller than this are described as "close"; larger ones as stronger or weaker.
const CLOSE = 0.05;
// Gaps of at least this size between horizons are treated as a pattern worth describing.
const GAP = 0.2;

const R_META = Object.freeze({ unit: 'correlation', decimals: 2 });

export function formatR(r) {
    return r === null || r === undefined ? '—' : formatValue(R_META, r);
}

// r as displayed, so the words always agree with the printed number.
function shown(r) {
    return Math.round(r * 100) / 100;
}

// The rough conventions in the teaching note (approximate, not professional thresholds).
export function strength(r) {
    const value = shown(r);
    const size = Math.abs(value);
    if (size < 0.4) return 'weak';
    const sign = value > 0 ? 'positive' : 'negative';
    if (size >= 0.8) return 'very strong ' + sign;
    if (size >= 0.6) return 'strong ' + sign;
    return 'moderate ' + sign;
}

function capitalise(text) {
    return text.charAt(0).toUpperCase() + text.slice(1);
}

function listText(items) {
    if (items.length <= 1) return items.join('');
    return items.slice(0, -1).join(', ') + ' and ' + items[items.length - 1];
}

function dateRange(fromKey, toKey) {
    return formatObservationDate(fromKey) + ' – ' + formatObservationDate(toKey);
}

// How a correlation compares with a reference: same sign → stronger, weaker or close (by size);
// opposite signs → "opposite sign".
export function compareTo(r, reference) {
    if (r === null || reference === null) return null;
    const a = shown(r);
    const b = shown(reference);
    if (Math.abs(a) >= 0.1 && Math.abs(b) >= 0.1 && Math.sign(a) !== Math.sign(b)) return 'opposite';
    if (Math.abs(Math.abs(a) - Math.abs(b)) < CLOSE) return 'close';
    return Math.abs(a) > Math.abs(b) ? 'stronger' : 'weaker';
}

// The horizon readings for a focus pair (from prepareCorrelation), plus the full sample.
export function prepareHorizons(focus, frequencyId) {
    const specs = HORIZONS[frequencyId];
    const changes = focus.changes;
    const readings = horizonCorrelations(changes.keys, changes.x, changes.y, changes.firstKey, specs.map(function (spec) { return spec.periods; }), MIN_HORIZON_CHANGES);
    return {
        rows: readings.map(function (reading, index) { return Object.assign({}, reading, { label: specs[index].label, adjective: specs[index].adjective, span: specs[index].span || null }); }),
        full: { r: focus.r, n: focus.n, interval: focus.interval, fromKey: focus.firstKey, toKey: focus.lastKey }
    };
}

// A short reading for one horizon row: its size and sign, and how it compares with the longest
// available horizon (or, for that one, with the full sample).
export function rowReading(row, horizons) {
    if (row.r === null) {
        if (row.reason === 'too-short') return row.n + ' changes are too few for a meaningful correlation (the minimum here is ' + row.minN + '). Use weekly data for short horizons.';
        if (row.reason === 'sample-too-short') return 'Needs ' + row.window + ' changes; the sample has ' + row.n + '. Choose a longer period.';
        return 'Cannot be computed: one series did not move in this window.';
    }
    const available = horizons.rows.filter(function (item) { return item.r !== null; });
    const longest = available[available.length - 1];
    const reference = row === longest ? { r: horizons.full.r, name: 'the full sample' } : { r: longest.r, name: 'the ' + longest.adjective + ' reading' };
    const comparison = compareTo(row.r, reference.r);
    const size = capitalise(strength(row.r));
    if (row.wholeSample) return size + '; this window covers the whole sample, so it equals the full-sample value.';
    if (comparison === 'opposite') return size + '; opposite in sign to ' + reference.name + ' (' + formatR(reference.r) + ').';
    if (comparison === 'close') return size + '; close to ' + reference.name + ' (' + formatR(reference.r) + ').';
    return size + '; ' + comparison + ' than ' + reference.name + ' (' + formatR(reference.r) + ').';
}

// The pattern across horizons, and what it can and cannot mean, with the actual numbers.
// pattern: 'opposite-signs', 'all-weaker', 'all-stronger', 'short-weaker', 'short-stronger',
// 'similar', 'mixed' or 'insufficient'.
export function describeHorizons(horizons, { noun, rolling = [], window } = {}) {
    const available = horizons.rows.filter(function (row) { return row.r !== null && !row.wholeSample; });
    const full = horizons.full;
    const sentences = [];
    if (available.length < 2 || full.r === null) {
        sentences.push('Too few horizons can be estimated with this sample to compare them. Choose a longer period, or weekly or daily data.');
        return { pattern: 'insufficient', sentences: sentences };
    }
    const short = available[0];
    const long = available[available.length - 1];
    const middle = available.length > 2 ? available[1] : null;
    const values = available.map(function (row) { return shown(row.r); });
    const f = shown(full.r);
    const readings = available.map(function (row) { return formatR(row.r) + ' over ' + row.label; });
    let pattern;
    if (compareTo(short.r, long.r) === 'opposite' && Math.abs(values[0]) >= GAP && Math.abs(values[values.length - 1]) >= GAP) pattern = 'opposite-signs';
    else if (Math.abs(f) >= 0.3 && values.every(function (v) { return Math.sign(v) === Math.sign(f) && Math.abs(f) - Math.abs(v) >= 0.15; })) pattern = 'all-weaker';
    else if (Math.abs(f) >= 0.1 && values.every(function (v) { return Math.sign(v) === Math.sign(f) && Math.abs(v) - Math.abs(f) >= 0.15; })) pattern = 'all-stronger';
    else if (Math.abs(values[values.length - 1]) >= 0.4 && Math.abs(values[values.length - 1]) - Math.abs(values[0]) >= GAP) pattern = 'short-weaker';
    else if (Math.abs(values[0]) - Math.abs(values[values.length - 1]) >= GAP && values.slice(1).every(function (v) { return Math.abs(v) < 0.4; })) pattern = 'short-stronger';
    else if (Math.max.apply(null, values.concat([f])) - Math.min.apply(null, values.concat([f])) < 0.15) pattern = 'similar';
    else pattern = 'mixed';

    if (pattern === 'opposite-signs') {
        sentences.push('The ' + short.adjective + ' correlation (' + formatR(short.r) + ') and the ' + long.adjective + ' correlation (' + formatR(long.r) + ') have opposite signs. '
            + 'In recent ' + noun + 's the two have tended to move the other way round from their pattern over the longer window. '
            + 'That can mean the relationship has changed direction as the market environment changed, but a short window is noisy: it is a reason to look closer, not proof of a new regime.');
    } else if (pattern === 'all-weaker') {
        sentences.push('Every horizon is weaker than the full sample (' + listText(readings) + ', against ' + formatR(full.r) + '). '
            + 'Because the weakening shows up at every horizon, not only in the last few ' + noun + 's, it points to a more sustained change in what is driving one or both markets than a single episode would. It does not show that the change will last.');
    } else if (pattern === 'all-stronger') {
        sentences.push('Every horizon is stronger than the full sample (' + listText(readings) + ', against ' + formatR(full.r) + '): '
            + 'the two markets have moved together more closely recently than over the sample as a whole.');
    } else if (pattern === 'short-weaker') {
        sentences.push('The ' + short.adjective + ' reading (' + formatR(short.r) + ') is well below the ' + long.adjective + ' reading (' + formatR(long.r) + '). '
            + 'The short-term link has loosened while the longer relationship remains relatively strong. That could be a temporary change in what is moving these markets, '
            + 'an event-driven disruption, or the start of a lasting shift; more ' + noun + 's of data are needed to tell these apart.');
    } else if (pattern === 'short-stronger') {
        sentences.push('The ' + short.adjective + ' reading (' + formatR(short.r) + ') is stronger than the longer horizons (' + listText(readings.slice(1)) + '). '
            + 'The markets have moved together more closely in recent ' + noun + 's, but there is not yet enough evidence that the broader relationship has changed.');
    } else if (pattern === 'similar') {
        sentences.push('The horizons are close to one another (' + listText(readings) + ') and to the full sample (' + formatR(full.r) + '). On this evidence the relationship has been fairly steady recently.');
    } else {
        sentences.push('The horizons do not line up in a simple pattern (' + listText(readings) + '; full sample ' + formatR(full.r) + '). Read them alongside the rolling chart below.');
    }

    // Sampling uncertainty in the shortest window, judged against the longest. Not a test: the
    // windows are nested, so their estimates are not independent.
    if (short.interval && long !== short) {
        const inside = long.r >= short.interval.lower && long.r <= short.interval.upper;
        sentences.push(inside
            ? 'The ' + short.adjective + ' reading rests on only ' + short.n + ' changes, and its 95% interval (' + formatR(short.interval.lower) + ' to ' + formatR(short.interval.upper) + ') contains the '
                + long.adjective + ' value, so a gap of this size can arise from sampling variation alone.'
            : 'The ' + long.adjective + ' value lies outside the ' + short.adjective + ' reading’s 95% interval (' + formatR(short.interval.lower) + ' to ' + formatR(short.interval.upper) + '), '
                + 'a larger gap than ' + short.n + ' changes would usually produce by chance. The windows overlap, so this is a rough guide, not a formal test.');
    }
    if (middle && pattern === 'mixed') {
        const between = middle.r >= Math.min(short.r, long.r) && middle.r <= Math.max(short.r, long.r);
        sentences.push('The ' + middle.adjective + ' reading (' + formatR(middle.r) + ') ' + (between ? 'sits between the two.' : 'lies outside the range of the other two, a reminder of how much these windows move.'));
    }
    const average = meanRolling(rolling);
    if (average !== null) {
        sentences.push('The full-sample correlation (' + formatR(full.r) + ') is computed once, from all ' + full.n + ' changes. It is not the average of the rolling readings, which is '
            + formatR(average) + ' for the ' + window + '-' + noun + ' windows in the chart below.');
    }
    return { pattern: pattern, sentences: sentences };
}

// What each series is, how it enters the calculation, and what a positive or negative
// correlation means given how each is quoted.
export function describeComparison(a, b, frequency) {
    const describe = function (indicator) {
        const profile = PROFILES[indicator.id];
        const measure = ['percent', 'basis-points'].indexOf(indicator.unit) >= 0 ? frequency.id + ' change in basis points' : frequency.id + ' percentage return';
        return { name: indicator.shortName, text: (profile ? profile.what + ' ' : '') + 'Measured here as its ' + measure + '.' };
    };
    const pa = PROFILES[a.id];
    const pb = PROFILES[b.id];
    const noun = frequency.noun;
    return {
        series: [describe(a), describe(b)],
        direction: pa && pb
            ? 'So a positive correlation means that ' + noun + 's in which ' + pa.up + ' tended to be ' + noun + 's in which ' + pb.up
                + '; a negative one, that they tended to be ' + noun + 's in which ' + pb.down + '.'
            : null
    };
}

// The economic reading of the observed statistics: direction in market terms, the usual
// pattern for the pair and whether this sample agrees, stability, the latest weeks against
// the full sample, other influences, and data warnings.
export function describeObserved({ a, b, focus, horizons, byYear, relationship, frequency }) {
    const sentences = [];
    const noun = frequency.noun;
    const pa = PROFILES[a.id];
    const pb = PROFILES[b.id];
    if (focus.r === null) return sentences;
    const r = shown(focus.r);
    const size = strength(focus.r);
    if (Math.abs(r) < 0.1) {
        sentences.push('Over the full sample there was little straight-line co-movement between the two (\\(r = ' + formatR(focus.r) + '\\), ' + focus.n + ' ' + frequency.id + ' changes).');
    } else {
        sentences.push(capitalise(size === 'weak' ? 'a weak ' + (r > 0 ? 'positive' : 'negative') : 'a ' + size) + ' relationship over the full sample, by the rough convention in the notes below (\\(r = '
            + formatR(focus.r) + '\\), ' + focus.n + ' ' + frequency.id + ' changes). '
            + (pa && pb ? capitalise(noun) + 's in which ' + pa.up + ' tended to be ' + noun + 's in which ' + (r > 0 ? pb.up : pb.down)
                + (Math.abs(r) < 0.8 ? ', though far from always.' : '.') : ''));
    }

    const expected = relationship.expected;
    const includesZero = focus.interval && focus.interval.lower <= 0 && focus.interval.upper >= 0;
    if (expected.sign !== null) {
        let verdict;
        if (includesZero || Math.abs(r) < 0.1) verdict = 'This sample cannot tell its sign apart from no relationship, so it neither confirms nor contradicts that pattern.';
        else if (Math.sign(r) === expected.sign) verdict = 'The sign here matches that pattern.';
        else verdict = 'The sign here is the opposite of that pattern, which is informative in itself: over this sample, other influences outweighed the usual one.';
        sentences.push((expected.text.indexOf(':') < 0 ? 'Expected: ' + expected.text.charAt(0).toLowerCase() + expected.text.slice(1) : expected.text) + ' ' + verdict);
    } else if (!relationship.generic) {
        sentences.push(expected.text);
    }
    if (relationship.mechanical) sentences.push('Part of this correlation is arithmetic, because one series is built from the other; see “Why these markets might be related”.');

    const years = byYear.filter(function (year) { return year.r !== null; });
    if (years.length >= 2) {
        let low = years[0];
        let high = years[0];
        years.forEach(function (year) {
            if (year.r < low.r) low = year;
            if (year.r > high.r) high = year;
        });
        const flips = shown(low.r) <= -0.1 && shown(high.r) >= 0.1;
        sentences.push('Calendar-year correlations ranged from ' + formatR(low.r) + ' (' + low.year + ') to ' + formatR(high.r) + ' (' + high.year + ')'
            + (flips ? ', changing sign between years, so the full-sample figure hides very different periods.' : '.'));
    }

    const latest = horizons.rows.find(function (row) { return row.r !== null && !row.wholeSample; });
    if (latest) {
        const comparison = compareTo(latest.r, focus.r);
        const gap = Math.abs(Math.abs(shown(latest.r)) - Math.abs(r));
        if (comparison === 'opposite') {
            sentences.push('Over the latest ' + latest.label + ' the sign has flipped (' + formatR(latest.r) + ').');
        } else if (comparison === 'weaker' && gap >= GAP) {
            sentences.push('Over the latest ' + latest.label + ' the link has been weaker (' + formatR(latest.r) + '): other influences appear to have mattered more for one or both markets recently, and the correlation cannot say which.');
        } else if (comparison === 'stronger' && gap >= GAP) {
            sentences.push('Over the latest ' + latest.label + ' the link has been stronger than usual (' + formatR(latest.r) + '), as can happen when one driver, such as a shift in policy expectations, dominates both markets.');
        } else if (comparison === 'close') {
            sentences.push('The latest ' + latest.adjective + ' reading (' + formatR(latest.r) + ') is close to the full-sample value.');
        } else {
            sentences.push('The latest ' + latest.adjective + ' reading (' + formatR(latest.r) + ') is somewhat ' + comparison + ' than the full-sample value; with only ' + latest.n + ' changes, a gap of this size says little on its own.');
        }
    }

    if (relationship.otherFactors.length) sentences.push('Other influences that matter here: ' + listText(relationship.otherFactors) + '.');

    const most = mostInfluential(focus.changes.keys, focus.changes.x, focus.changes.y);
    if (most && Math.abs(most.shift) >= 0.05) {
        sentences.push('Leaving out the single most influential ' + noun + ' (ending ' + formatObservationDate(most.key) + ') moves the full-sample correlation from '
            + formatR(most.full) + ' to ' + formatR(most.r) + ', so one extreme ' + noun + ' accounts for a noticeable part of it.');
    } else if (most && Math.abs(most.shift) >= 0.02) {
        sentences.push('Leaving out the single most influential ' + noun + ' (ending ' + formatObservationDate(most.key) + ') moves the full-sample correlation only from '
            + formatR(most.full) + ' to ' + formatR(most.r) + ': no single ' + noun + ' dominates it.');
    } else if (most) {
        sentences.push('No single ' + noun + ' drives the result: leaving out the most influential one (ending ' + formatObservationDate(most.key) + ') changes the correlation by less than 0.02.');
    }
    [[a, focus.changes.levelsX], [b, focus.changes.levelsY]].forEach(function (entry) {
        const indicator = entry[0];
        if (['percent', 'basis-points'].indexOf(indicator.unit) >= 0) return;
        if (entry[1].some(function (value) { return value <= 0; })) {
            sentences.push('Data warning: ' + indicator.shortName + ' was zero or negative in at least one ' + noun + ' of this sample, where a percentage return has no meaning. Treat the correlation with caution, or choose a period or frequency that avoids those dates.');
        }
    });
    return sentences;
}

// When the rolling correlation shifted: the sharpest rise and fall between back-to-back
// (non-overlapping) windows, and spells with the opposite sign to the full sample. No event is
// attributed: the page has no record of what happened in those weeks.
export function describeShifts(rolling, keys, window, fullR, noun) {
    const sentences = [];
    if (rolling.length < 2) return sentences;
    const position = new Map(keys.map(function (key, index) { return [key, index]; }));
    const byPosition = new Map(rolling.map(function (point) { return [position.get(point.key), point]; }));
    let fall = null;
    let rise = null;
    rolling.forEach(function (point) {
        const earlier = byPosition.get(position.get(point.key) - window);
        if (!earlier) return;
        const change = point.r - earlier.r;
        if (!fall || change < fall.change) fall = { from: earlier, to: point, change: change };
        if (!rise || change > rise.change) rise = { from: earlier, to: point, change: change };
    });
    const span = function (move) {
        return 'from ' + formatR(move.from.r) + ' in the ' + window + ' ' + noun + 's to ' + formatObservationDate(move.from.key) + ' to '
            + formatR(move.to.r) + ' in the ' + window + ' ' + noun + 's to ' + formatObservationDate(move.to.key);
    };
    if (fall && fall.change <= -0.3) sentences.push('The sharpest fall between back-to-back windows was ' + span(fall) + '.');
    if (rise && rise.change >= 0.3) sentences.push('The sharpest rise was ' + span(rise) + '.');
    if (fall && rise && fall.change > -0.3 && rise.change < 0.3) sentences.push('No two back-to-back windows differ by 0.3 or more: the rolling correlation has moved gradually.');

    if (fullR !== null && Math.abs(shown(fullR)) >= GAP) {
        const sign = Math.sign(fullR);
        let count = 0;
        let run = null;
        let best = null;
        rolling.forEach(function (point) {
            const opposite = Math.sign(shown(point.r)) === -sign;
            if (opposite) {
                count += 1;
                run = run ? { start: run.start, end: point.key, length: run.length + 1 } : { start: point.key, end: point.key, length: 1 };
                if (!best || run.length > best.length) best = run;
            } else {
                run = null;
            }
        });
        sentences.push(count
            ? 'In ' + count + ' of the ' + rolling.length + ' windows the correlation had the opposite sign to the full sample; the longest such spell ran for ' + best.length + ' ' + noun + (best.length === 1 ? '' : 's')
                + (best.start === best.end ? ', in the window ending ' + formatObservationDate(best.start) : ', in the windows ending ' + dateRange(best.start, best.end)) + '.'
            : 'It kept the same sign as the full sample in every window.');
    }
    sentences.push('The page does not attribute these shifts to events: it has no record of what happened in those ' + noun + 's. To investigate one, compare its dates with central-bank meetings, data releases and other news for both markets.');
    return sentences;
}

// Questions an analyst might ask next: one prompted by the pattern across horizons, then the
// relationship's own.
export function deskQuestions(relationship, horizons, pattern) {
    const available = horizons.rows.filter(function (row) { return row.r !== null && !row.wholeSample; });
    const questions = [];
    if (available.length >= 2) {
        const short = available[0];
        const long = available[available.length - 1];
        const reading = 'With the ' + short.adjective + ' reading at ' + formatR(short.r) + ' against ' + formatR(long.r) + ' over ' + long.label;
        if (pattern === 'short-weaker' || pattern === 'all-weaker') questions.push(reading + ': is this a temporary disruption, or has a different driver taken over?');
        else if (pattern === 'short-stronger' || pattern === 'all-stronger') questions.push(reading + ': which single driver has been moving both markets, and is it likely to stay dominant?');
        else if (pattern === 'opposite-signs') questions.push(reading + ': what changed in the market environment to reverse the sign?');
    }
    return questions.concat(relationship.desk.questions.filter(function (question) {
        return !(questions.length && /52-week relationship/.test(question));
    }));
}
