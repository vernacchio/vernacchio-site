import { describe, expect, it, vi } from 'vitest';
import { fisherInterval, pearson, rollingCorrelation } from '../markets/js/analytics/correlation.js';
import { compareTo, deskQuestions, describeComparison, describeHorizons, describeObserved, describeShifts, HORIZONS, prepareHorizons, rowReading, strength } from '../markets/js/analysis/horizons.js';
import { startAnalysisPage } from '../markets/js/analysis/page.js';
import { PROFILES, relationshipFor, STATUS } from '../markets/js/analysis/relationships.js';
import { FREQUENCIES } from '../markets/js/analytics/align.js';
import { getIndicator, INDICATORS } from '../markets/js/indicators.js';
import { jsonResponse, readProjectFile } from './fixtures.js';

// Pair explanations and correlation horizons (DECISIONS.md D-036). The statistics underneath are
// checked against scipy and pandas in analytics-correlation.test.js; here, the knowledge base
// covers every selectable pair, the written readings follow the numbers, and nothing claims more
// than the statistics support.
const REFERENCE = JSON.parse(readProjectFile('test/fixtures/analytics/analytics-reference.json'));
const C = REFERENCE.correlation;
const IDS = INDICATORS.filter((indicator) => indicator.connected).map((indicator) => indicator.id);
const PAIRS = IDS.flatMap((a, i) => IDS.slice(i + 1).map((b) => [a, b]));
const WEEKLY = FREQUENCIES.weekly;

describe('relationship knowledge', () => {
    it('profiles every selectable series', () => {
        IDS.forEach((id) => {
            expect(PROFILES[id], id).toBeDefined();
            expect(PROFILES[id].what.length).toBeGreaterThan(40);
            expect(PROFILES[id].up).not.toBe(PROFILES[id].down);
        });
    });

    it('gives every one of the 91 pairs a relationship, the same in either order', () => {
        expect(PAIRS).toHaveLength(91);
        PAIRS.forEach(([a, b]) => {
            const forward = relationshipFor(a, b);
            const backward = relationshipFor(b, a);
            expect(backward.id).toBe(forward.id);
            expect(backward.expected.sign).toBe(forward.expected.sign);
            expect(forward.mechanisms.length).toBeGreaterThan(0);
            forward.mechanisms.forEach((item) => expect(Object.keys(STATUS)).toContain(item.status));
            expect(forward.desk.uses.length).toBeGreaterThan(0);
            expect(forward.desk.questions.length).toBeGreaterThan(0);
        });
    });

    it('admits there is no established link for exactly the pairs without one', () => {
        const generic = PAIRS.filter(([a, b]) => relationshipFor(a, b).generic).map((pair) => pair.join('-'));
        expect(generic).toHaveLength(16);
        generic.forEach((pair) => {
            const [a, b] = pair.split('-');
            const kinds = [PROFILES[a].kind, PROFILES[b].kind].sort().join('+');
            expect(['dollar+spread', 'fx+spread', 'oil+spread', 'breakeven+fx', 'breakeven+dollar']).toContain(kinds);
        });
        expect(relationshipFor('us2s10s', 'eurusd').mechanisms[0].text).toMatch(/no well-established economic mechanism/);
    });

    it('takes the quotation into account when stating the usual sign', () => {
        expect(relationshipFor('us2y', 'usdjpy').expected.sign).toBe(1);
        expect(relationshipFor('us2y', 'eurusd').expected.sign).toBe(-1);
        expect(relationshipFor('us10yreal', 'usdbroad').expected.sign).toBe(1);
        expect(relationshipFor('eurusd', 'gbpusd').expected.sign).toBe(1);
        expect(relationshipFor('eurusd', 'usdjpy').expected.sign).toBe(-1);
        expect(relationshipFor('gbpusd', 'usdbroad').expected.sign).toBe(-1);
        expect(relationshipFor('wti', 'usdbroad').expected.sign).toBeNull();
        expect(relationshipFor('us2s10s', 'us2y').expected.sign).toBeNull();
    });

    it('separates arithmetic and pricing from behavioural explanations for USD/JPY and the 2-year', () => {
        const relationship = relationshipFor('usdjpy', 'us2y');
        const statuses = Object.fromEntries(relationship.mechanisms.map((item) => [item.title, item.status]));
        expect(statuses['Forward prices and the rate gap']).toBe('pricing');
        expect(statuses['The carry trade']).toBe('possible');
        expect(statuses['Japanese investors’ hedging']).toBe('possible');
        expect(relationship.limits[0]).toMatch(/differential.*not available here/);
        expect(relationship.desk.questions.join(' ')).toMatch(/Is USD\/JPY still responding to changes in US front-end yields\?/);
        expect(relationship.desk.questions.join(' ')).toMatch(/intervention risk/);
    });

    it('flags pairs that are partly arithmetic', () => {
        expect(relationshipFor('us2s10s', 'us10y').mechanical).toBe(true);
        expect(relationshipFor('us10y', 'us10ybe').mechanical).toBe(true);
        expect(relationshipFor('usdjpy', 'usdbroad').mechanical).toBe(true);
        expect(relationshipFor('us2y', 'us10y').mechanical).toBe(false);
    });

    it('never calls the broad dollar DXY, and avoids stock phrasing', () => {
        PAIRS.forEach(([a, b]) => {
            const relationship = relationshipFor(a, b);
            const all = [relationship.summary].concat(relationship.mechanisms.map((item) => item.text), relationship.desk.uses, relationship.desk.questions).join(' ');
            expect(all).not.toMatch(/This suggests|Key takeaways/);
            expect(all.replace(/not the ICE DXY/g, '')).not.toMatch(/DXY/);
        });
    });
});

describe('strength words', () => {
    it('follow the rough bands on the value as displayed', () => {
        expect(strength(0.51)).toBe('moderate positive');
        expect(strength(0.394)).toBe('weak');
        expect(strength(0.396)).toBe('moderate positive'); // shown as 0.40
        expect(strength(-0.6)).toBe('strong negative');
        expect(strength(0.8)).toBe('very strong positive');
        expect(strength(-0.39)).toBe('weak');
    });

    it('compare by size when signs agree, and flag opposite signs', () => {
        expect(compareTo(0.21, 0.48)).toBe('weaker');
        expect(compareTo(-0.6, -0.3)).toBe('stronger');
        expect(compareTo(0.5, 0.52)).toBe('close');
        expect(compareTo(0.3, -0.3)).toBe('opposite');
        expect(compareTo(0.05, -0.3)).toBe('weaker'); // too small to have a sign worth contrasting
    });
});

// Horizons built by hand, so each reading pattern can be checked.
function horizonsOf(values, full, n = 260) {
    const windows = [13, 26, 52];
    return {
        rows: values.map((r, index) => ({
            window: windows[index], n: windows[index], r, interval: r === null ? null : fisherInterval(r, windows[index]),
            fromKey: '2026-01-02', toKey: '2026-12-11', label: windows[index] + ' weeks', adjective: windows[index] + '-week', span: null, reason: r === null ? 'sample-too-short' : null
        })),
        full: { r: full, n, interval: fisherInterval(full, n), fromKey: '2021-12-24', toKey: '2026-12-11' }
    };
}

describe('reading the horizons', () => {
    const pattern = (values, full) => describeHorizons(horizonsOf(values, full), { noun: 'week' }).pattern;

    it('recognises the four scenarios and says what they can and cannot mean', () => {
        expect(pattern([0.15, 0.55, 0.62], 0.6)).toBe('short-weaker');
        expect(pattern([0.62, 0.2, 0.15], 0.18)).toBe('short-stronger');
        expect(pattern([0.2, 0.25, 0.3], 0.6)).toBe('all-weaker');
        expect(pattern([-0.4, 0.1, 0.45], 0.5)).toBe('opposite-signs');
        expect(pattern([0.5, 0.52, 0.55], 0.53)).toBe('similar');
        expect(pattern([null, null, 0.5], 0.5)).toBe('insufficient');
        const text = describeHorizons(horizonsOf([0.15, 0.55, 0.62], 0.6), { noun: 'week' }).sentences.join(' ');
        expect(text).toMatch(/more weeks of data are needed/);
        expect(text).not.toMatch(/proves|will continue|regime change has/);
    });

    it('says when the gap is within sampling variation of the short window', () => {
        const inside = describeHorizons(horizonsOf([0.3, 0.4, 0.5], 0.5), { noun: 'week' }).sentences.join(' ');
        expect(inside).toMatch(/contains the 52-week value, so a gap of this size can arise from sampling variation alone/);
        const outside = describeHorizons(horizonsOf([-0.6, 0.3, 0.7], 0.7), { noun: 'week' }).sentences.join(' ');
        expect(outside).toMatch(/lies outside .* rough guide, not a formal test/);
    });

    it('states that the full sample is not the average of the rolling readings, with the actual average', () => {
        const rolling = rollingCorrelation(C.keys, C.x, C.y, 26);
        const sentences = describeHorizons(horizonsOf([0.3, 0.4, 0.5], 0.5), { noun: 'week', rolling, window: 26 }).sentences.join(' ');
        expect(sentences).toContain('It is not the average of the rolling readings, which is ' + REFERENCE.horizons.rollingMean26.toFixed(2));
    });

    it('explains rows that cannot be estimated instead of showing a number', () => {
        const horizons = horizonsOf([0.3, 0.4, null], 0.5);
        expect(rowReading(horizons.rows[2], horizons)).toMatch(/^Needs 52 changes/);
        expect(rowReading({ r: null, reason: 'too-short', n: 3, minN: 10 }, horizons)).toMatch(/too few for a meaningful correlation/);
        expect(rowReading(horizons.rows[0], horizons)).toBe('Weak; weaker than the 26-week reading (0.40).');
    });

    it('uses the same calendar spans at every frequency, counted in that frequency’s changes', () => {
        expect(HORIZONS.weekly.map((item) => item.periods)).toEqual([13, 26, 52]);
        expect(HORIZONS.daily.map((item) => item.periods)).toEqual([63, 126, 252]);
        expect(HORIZONS.monthly.map((item) => item.periods)).toEqual([3, 6, 12]);
    });
});

// The fixture pair (scipy): correlated weekly changes whose relationship weakens in 2025.
function fixtureFocus(aId, bId) {
    const r = pearson(C.x, C.y);
    return {
        a: getIndicator(aId), b: getIndicator(bId), n: C.x.length, r, interval: fisherInterval(r, C.x.length),
        firstKey: REFERENCE.horizons.firstKey, lastKey: C.keys.at(-1),
        changes: { keys: C.keys, x: C.x, y: C.y, firstKey: REFERENCE.horizons.firstKey, levelsX: [4, 4.1], levelsY: [150, 151] }
    };
}

describe('the written reading of a pair', () => {
    it('describes what is compared and what each sign means, given the quotation', () => {
        const compared = describeComparison(getIndicator('us2y'), getIndicator('eurusd'), WEEKLY);
        expect(compared.series[0].text).toMatch(/Measured here as its weekly change in basis points\.$/);
        expect(compared.series[1].text).toMatch(/Measured here as its weekly percentage return\.$/);
        expect(compared.direction).toBe('So a positive correlation means that weeks in which the 2-year yield rose tended to be weeks in which the euro strengthened against the dollar (EUR/USD rose); '
            + 'a negative one, that they tended to be weeks in which the dollar strengthened against the euro (EUR/USD fell).');
    });

    it('uses the computed horizons and compares the sign with the usual pattern', () => {
        const focus = fixtureFocus('us2y', 'usdjpy');
        const horizons = prepareHorizons(focus, 'weekly');
        expect(horizons.rows.map((row) => row.r)).toEqual(REFERENCE.horizons.readings.slice(0, 3).map((reading) => expect.closeTo(reading.r, 12)));
        const usual = describeObserved({ a: focus.a, b: focus.b, focus, horizons, byYear: [], relationship: relationshipFor('us2y', 'usdjpy'), frequency: WEEKLY }).join(' ');
        expect(usual).toMatch(/^A weak positive relationship over the full sample/);
        expect(usual).toContain('\\(r = 0.37\\), 156 weekly changes');
        expect(usual).toMatch(/The sign here matches that pattern\./);
        expect(usual).toMatch(/Over the latest 13 weeks the link has been weaker \(0\.07\)/);
        expect(usual).toContain('ending ' + '10 Jan 2025'); // the most influential week, as scipy found it
        const opposite = describeObserved({ a: getIndicator('us2y'), b: getIndicator('eurusd'), focus: { ...focus, b: getIndicator('eurusd') }, horizons, byYear: [], relationship: relationshipFor('us2y', 'eurusd'), frequency: WEEKLY }).join(' ');
        expect(opposite).toMatch(/opposite of that pattern/);
    });

    it('warns when a price is zero or negative, where returns have no meaning', () => {
        const focus = fixtureFocus('us2y', 'wti');
        focus.changes.levelsY = [20, -5, 18];
        const text = describeObserved({ a: focus.a, b: focus.b, focus, horizons: prepareHorizons(focus, 'weekly'), byYear: [], relationship: relationshipFor('us2y', 'wti'), frequency: WEEKLY }).join(' ');
        expect(text).toMatch(/Data warning: WTI was zero or negative/);
    });

    it('locates the sharpest shift between back-to-back windows, without attributing it to an event', () => {
        const rolling = rollingCorrelation(C.keys, C.x, C.y, 26);
        const sentences = describeShifts(rolling, C.keys, 26, pearson(C.x, C.y), 'week');
        // Independent check of the fall: the largest drop between windows 26 weeks apart.
        let worst = { change: Infinity };
        rolling.forEach((point, index) => {
            if (index >= 26 && point.r - rolling[index - 26].r < worst.change) worst = { change: point.r - rolling[index - 26].r, to: point };
        });
        expect(sentences.join(' ')).toContain('to ' + worst.to.r.toFixed(2).replace('-', '−') + ' in the 26 weeks to');
        expect(sentences.at(-1)).toMatch(/does not attribute these shifts to events/);
    });

    it('opens the desk questions with one prompted by the horizon pattern', () => {
        const questions = deskQuestions(relationshipFor('us2y', 'usdjpy'), horizonsOf([0.15, 0.55, 0.62], 0.6), 'short-weaker');
        expect(questions[0]).toMatch(/^With the 13-week reading at 0\.15 against 0\.62 over 52 weeks: is this a temporary disruption/);
        expect(questions.join(' ')).not.toMatch(/Has the short-term relationship weakened relative to the 52-week relationship/);
    });
});

// The section as rendered, on deterministic weekly data (as in analysis-correlation-page.test.js).
function weeklyData(weeks = 104) {
    const start = Date.parse('2024-12-06T00:00:00Z');
    const out = { us2y: [], usdjpy: [] };
    let y = 4;
    let fx = 150;
    for (let week = 0; week < weeks; week += 1) {
        const date = new Date(start + week * 7 * 86400000).toISOString().slice(0, 10);
        const shock = Math.sin(week * 1.7) * 0.05 + Math.cos(week * 0.9) * 0.03;
        y += shock;
        fx *= 1 + shock * 0.08 + Math.sin(week * 2.3) * 0.004;
        out.us2y.push([date, Number(y.toFixed(3))]);
        out.usdjpy.push([date, Number(fx.toFixed(3))]);
    }
    return out;
}

async function open(search, weeks) {
    const data = weeklyData(weeks);
    document.documentElement.innerHTML = new DOMParser().parseFromString(readProjectFile('markets/analysis/index.html'), 'text/html').documentElement.innerHTML;
    const location = { hostname: 'vernacchio.live', href: 'https://vernacchio.live/markets/analysis/' + search, search, hash: '' };
    const fetchImpl = vi.fn(async (url) => {
        const id = new URL(url).searchParams.get('id');
        return jsonResponse({ id, source: 'FRED', fetchedAt: '2026-12-09T10:00:00Z', observations: data[id] });
    });
    await startAnalysisPage(document, location, { fetchImpl, now: () => Date.parse('2026-12-09T12:00:00Z'), history: { replaceState: vi.fn() } });
}
const text = (selector) => document.querySelector(selector)?.textContent.replace(/\s+/g, ' ').trim();

describe('the correlation section with horizons', () => {
    it('shows the three latest readings and the full sample together, each with N and dates', async () => {
        await open('?s=us2y,usdjpy&p=5y&f=w&t=levels');
        const rows = [...document.querySelectorAll('[data-correlation-horizons] tbody tr')];
        expect(rows.map((row) => row.dataset.horizon)).toEqual(['13', '26', '52', 'full']);
        expect(rows.map((row) => row.querySelector('[data-label="N"]').textContent)).toEqual(['13', '26', '52', '103']);
        rows.forEach((row) => expect(row.querySelector('[data-label="Changes"]').textContent).toMatch(/\d{4} – \d{1,2} \w{3} \d{4}$/));
        const lead = document.querySelector('[data-correlation-lead]');
        const chosen = Number(lead.dataset.correlationLead);
        const chosenRow = rows.find((row) => row.dataset.horizon === String(chosen));
        expect(lead.querySelectorAll('dt').length).toBe(2);
        expect(text('[data-correlation-lead] div:first-child dt')).toBe('Latest ' + chosen + ' weeks');
        expect(text('[data-correlation-lead] div:first-child dd')).toBe(chosenRow.querySelector('[data-label="r"]').textContent + ' ' + chosen + ' changes to ' + chosenRow.querySelector('[data-label="Changes"]').textContent.split(' – ')[1]);
        expect(text('[data-correlation-lead] div:last-child dt')).toBe('Full sample');
        expect(text('[data-correlation-lead] div:last-child dd')).toMatch(/^\d\.\d\d 103 changes, /);
        expect(document.querySelector('[data-horizon-reading]').dataset.horizonReading).toMatch(/^[a-z-]+$/);
        expect(text('[data-horizon-reading]')).toMatch(/It is not the average of the rolling readings/);
    });

    it('explains the pair, its mechanisms, how a desk would use it and how it shifted', async () => {
        await open('?s=us2y,usdjpy&p=5y&f=w&t=levels');
        expect(text('[data-correlation-compared]')).toMatch(/USD\/JPY\. The number of yen one US dollar buys/);
        expect(document.querySelector('[data-correlation-mechanisms]').dataset.correlationMechanisms).toBe('dollar-rates');
        expect(text('[data-correlation-mechanisms]')).toMatch(/Forward prices and the rate gap\. No-arbitrage pricing\./);
        expect(text('[data-correlation-desk]')).toMatch(/Questions an analyst might ask next/);
        expect(text('[data-correlation-desk]')).toMatch(/None of this is a trading signal or a forecast/);
        expect(text('[data-correlation-observed]')).toMatch(/Usually positive/);
        expect(text('[data-correlation-shifts]')).toMatch(/does not attribute these shifts to events/);
        expect(text('[data-correlation-reading]')).toMatch(/not \\\(r\\\), that reads as a share|that reads as a share/);
    });

    it('withholds a 52-week reading the sample cannot support, and says why', async () => {
        await open('?s=us2y,usdjpy&p=1y&f=w&t=levels', 40); // the mocked service returns 40 weeks: 39 changes
        const row = document.querySelector('[data-correlation-horizons] tr[data-horizon="52"]');
        expect(row.querySelector('[data-label="r"]').textContent).toBe('—');
        expect(row.querySelector('[data-label="Reading"]').textContent).toBe('Needs 52 changes; the sample has 39. Choose a longer period.');
    });

    it('explains short monthly horizons rather than computing them on three or six changes', async () => {
        await open('?s=us2y,usdjpy&p=5y&f=m&t=levels');
        const rows = [...document.querySelectorAll('[data-correlation-horizons] tbody tr')];
        expect(rows[0].querySelector('[data-label="r"]').textContent).toBe('—');
        expect(rows[0].querySelector('[data-label="Reading"]').textContent).toMatch(/3 changes are too few/);
        expect(rows[2].querySelector('[data-label="r"]').textContent).toMatch(/^−?0\.\d\d$/);
    });
});

describe('teaching notes', () => {
    const page = new DOMParser().parseFromString(readProjectFile('markets/analysis/index.html'), 'text/html');

    it('give the strength bands as approximate conventions and separate r from r squared', () => {
        const note = page.querySelector('#learn-correlation-reading');
        expect(note.querySelectorAll('[data-correlation-bands] tbody tr')).toHaveLength(7);
        expect(note.textContent).toMatch(/approximate teaching conventions, not professional or trading thresholds/);
        expect(note.textContent).toMatch(/does not mean that about half/);
    });

    it('work the full-sample-versus-windows example with the values scipy gives', () => {
        const note = page.querySelector('#learn-horizons').textContent;
        const W = REFERENCE.horizons.worked;
        expect(W.first).toBeCloseTo(1, 12);
        expect(W.second).toBeCloseTo(-1, 12);
        expect(note).toContain('\\approx ' + W.full.toFixed(2));
        const mx = W.x.reduce((s, v) => s + v, 0) / 6;
        const my = W.y.reduce((s, v) => s + v, 0) / 6;
        const sxy = W.x.reduce((s, v, i) => s + (v - mx) * (W.y[i] - my), 0);
        expect([mx, my, sxy]).toEqual([3.5, 5.5, 31.5]);
        expect(note).toContain('(constructed numbers)');
    });
});
