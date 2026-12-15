import { describe, expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import {
    easeInOutCubic, glideTo, isPlainClick, scrollDuration, setupSmoothScroll, targetScrollTop,
} from '../markets/js/ui/smoothScroll.js';
import { readProjectFile } from './fixtures.js';

// The Markets page's smooth scroll to Econometrics and its Greek-letter margin trim (D-033).

// A window stand-in: scroll position, frames run by the test, a controllable clock, the
// reduced-motion preference and listener bookkeeping.
function fakeWindow({ reduced = false, scrollHeight = 5000, innerHeight = 800, href = 'http://localhost/markets/?topic=regression' } = {}) {
    const dom = new JSDOM('<!doctype html><body>'
        + '<a id="go" href="#econometrics" data-smooth-scroll>Learn</a>'
        + '<a id="plain" href="#econometrics">Plain</a>'
        + '<section id="econometrics"><h2 id="learn-title">Econometrics</h2></section></body>', { url: href });
    const win = dom.window;
    const doc = win.document;
    const frames = [];
    let clock = 0;
    const listeners = {};
    const pushed = [];
    const state = {
        win, doc, frames, pushed, listeners,
        scrollY: 0,
        advance(ms) { clock += ms; const run = frames.splice(0); run.forEach((f) => f()); },
        runAll() { for (let i = 0; i < 200 && frames.length; i += 1) state.advance(16); },
    };
    Object.defineProperty(win, 'scrollY', { get: () => state.scrollY, configurable: true });
    Object.defineProperty(win, 'innerHeight', { value: innerHeight, configurable: true });
    Object.defineProperty(doc.documentElement, 'scrollHeight', { value: scrollHeight, configurable: true });
    win.scrollTo = (x, y) => { state.scrollY = y; };
    win.requestAnimationFrame = (f) => { frames.push(f); return frames.length; };
    win.performance.now = () => clock;
    win.matchMedia = (q) => ({ matches: reduced && q.includes('reduce') });
    const add = win.addEventListener.bind(win);
    win.addEventListener = (name, fn, opts) => { listeners[name] = (listeners[name] || 0) + 1; add(name, fn, opts); };
    const push = win.history.pushState.bind(win.history);
    win.history.pushState = (s, t, url) => { pushed.push(url); push(s, t, url); };
    const section = doc.getElementById('econometrics');
    section.style.scrollMarginTop = '88px';
    section.getBoundingClientRect = () => ({ top: 2400 - state.scrollY });
    return state;
}

function click(win, el, init = {}) {
    const event = new win.MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...init });
    el.dispatchEvent(event);
    return event;
}

describe('smooth scroll timing', () => {
    it('lasts 500 to 800 ms, growing with the distance travelled', () => {
        expect(scrollDuration(0)).toBe(500);
        expect(scrollDuration(300)).toBe(500);
        expect(scrollDuration(1500)).toBe(630);
        expect(scrollDuration(-1500)).toBe(630);
        expect(scrollDuration(10000)).toBe(800);
    });

    it('eases in and out between exact end points', () => {
        expect(easeInOutCubic(0)).toBe(0);
        expect(easeInOutCubic(1)).toBe(1);
        expect(easeInOutCubic(0.5)).toBeCloseTo(0.5);
        expect(easeInOutCubic(0.1)).toBeLessThan(0.1);
        expect(easeInOutCubic(0.9)).toBeGreaterThan(0.9);
    });

    it('stops at the target less its scroll margin, below the fixed header, within the page', () => {
        const s = fakeWindow();
        const target = s.doc.getElementById('econometrics');
        expect(targetScrollTop(target, s.win)).toBe(2400 - 88);
        const short = fakeWindow({ scrollHeight: 2500, innerHeight: 800 });
        expect(targetScrollTop(short.doc.getElementById('econometrics'), short.win)).toBe(1700);
    });

    it('treats modified and non-primary clicks as the browser’s', () => {
        expect(isPlainClick({ button: 0 })).toBe(true);
        ['metaKey', 'ctrlKey', 'shiftKey', 'altKey'].forEach((key) => expect(isPlainClick({ button: 0, [key]: true })).toBe(false));
        expect(isPlainClick({ button: 1 })).toBe(false);
        expect(isPlainClick({ button: 0, defaultPrevented: true })).toBe(false);
    });
});

describe('smooth scroll to Econometrics', () => {
    it('glides to the section, adds the hash once, keeps the query and focuses the heading', async () => {
        const s = fakeWindow();
        setupSmoothScroll(s.doc, { win: s.win });
        const event = click(s.win, s.doc.getElementById('go'));
        expect(event.defaultPrevented).toBe(true);
        expect(s.pushed).toEqual(['http://localhost/markets/?topic=regression#econometrics']);
        expect(s.scrollY).toBe(0);

        s.advance(16);
        const early = s.scrollY;
        s.advance(300);
        const middle = s.scrollY;
        expect(early).toBeGreaterThanOrEqual(0);
        expect(middle).toBeGreaterThan(early);
        expect(middle).toBeLessThan(2312);
        s.runAll();
        await Promise.resolve();
        await Promise.resolve();
        expect(s.scrollY).toBe(2312);
        expect(s.doc.activeElement.id).toBe('learn-title');
        expect(s.doc.getElementById('learn-title').getAttribute('tabindex')).toBe('-1');
    });

    it('finishes within the stated duration', () => {
        const s = fakeWindow();
        glideTo(s.win, 2312);
        s.advance(0);
        s.advance(scrollDuration(2312));
        expect(s.scrollY).toBe(2312);
    });

    it('stops at once when the reader scrolls, and leaves focus alone', async () => {
        const s = fakeWindow();
        setupSmoothScroll(s.doc, { win: s.win });
        click(s.win, s.doc.getElementById('go'));
        s.advance(16);
        s.advance(200);
        const where = s.scrollY;
        s.win.dispatchEvent(new s.win.Event('wheel'));
        s.runAll();
        await Promise.resolve();
        await Promise.resolve();
        expect(s.scrollY).toBe(where);
        expect(s.doc.activeElement).toBe(s.doc.body);
    });

    it('is not stopped by the Enter keydown that activated the link', async () => {
        const s = fakeWindow();
        setupSmoothScroll(s.doc, { win: s.win });
        click(s.win, s.doc.getElementById('go'));
        // The browser clicks the link inside the keydown's dispatch; that keydown then reaches the window.
        s.win.dispatchEvent(new s.win.KeyboardEvent('keydown', { key: 'Enter' }));
        s.runAll();
        await Promise.resolve();
        await Promise.resolve();
        expect(s.scrollY).toBe(2312);
        expect(s.doc.activeElement.id).toBe('learn-title');
    });

    it('leaves the jump to the browser under reduced motion, and for modified clicks', () => {
        const reduced = fakeWindow({ reduced: true });
        setupSmoothScroll(reduced.doc, { win: reduced.win });
        expect(click(reduced.win, reduced.doc.getElementById('go')).defaultPrevented).toBe(false);
        expect(reduced.frames).toHaveLength(0);

        const s = fakeWindow();
        setupSmoothScroll(s.doc, { win: s.win });
        expect(click(s.win, s.doc.getElementById('go'), { ctrlKey: true }).defaultPrevented).toBe(false);
        expect(click(s.win, s.doc.getElementById('plain')).defaultPrevented).toBe(false);
        expect(s.pushed).toHaveLength(0);
    });

    it('does not add a second history entry when the hash is already there', () => {
        const s = fakeWindow({ href: 'http://localhost/markets/#econometrics' });
        setupSmoothScroll(s.doc, { win: s.win });
        click(s.win, s.doc.getElementById('go'));
        expect(s.pushed).toHaveLength(0);
        expect(s.frames.length).toBe(1);
    });

    it('is wired to the Markets page’s Econometrics button', () => {
        const html = readProjectFile('markets/index.html');
        expect(html).toMatch(/<a class="markets-route markets-route--secondary" href="#econometrics" data-smooth-scroll>/);
        expect(html).toMatch(/<section class="learn" id="econometrics"/);
        expect(readProjectFile('markets/js/app.js')).toMatch(/setupSmoothScroll\(document\)/);
        // No global smooth scrolling: it would also slow the page's deliberate instant jumps.
        ['markets/markets.css', 'markets/econometrics/econometrics.css', 'css/styles.css'].forEach((file) => {
            expect(readProjectFile(file)).not.toMatch(/scroll-behavior\s*:\s*smooth/);
        });
    });
});

describe('Greek-letter margin trim', () => {
    const css = readProjectFile('markets/markets.css');
    const block = css.slice(css.indexOf('/* Greek-letter trim'));
    const svg = readProjectFile('markets/greek-trim.svg');

    it('appears only on wide screens, never in print, and never takes clicks', () => {
        expect(block).toMatch(/@media screen and \(min-width: 1320px\)/);
        expect(block).toMatch(/pointer-events: none/);
        expect(block.match(/url\("\/markets\/greek-trim\.svg"\)/g)).toHaveLength(1);
        expect(block).not.toMatch(/z-index/);
    });

    it('fills each margin with whole columns only, clear of the content', () => {
        expect(block).toMatch(/--trim-pitch: 34px/);
        expect(block).toMatch(/round\(down, var\(--trim-room\), var\(--trim-pitch\)\)/);
        expect(block).toMatch(/\.markets::before \{\s*right: calc\(100% \+ var\(--trim-gap\)\)/);
        expect(block).toMatch(/\.markets::after \{\s*left: calc\(100% \+ var\(--trim-gap\)\)/);
    });

    it('is a faint charcoal field of the nine letters from the site’s own maths fonts', () => {
        expect(svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="340" height="864"/);
        expect(svg.match(/<path id="g\d"/g)).toHaveLength(9);
        expect(svg).toMatch(/<g fill="#494747" stroke="#494747" stroke-width="22" stroke-linejoin="round" opacity="0\.092">/);
        expect(svg).not.toMatch(/#ffffff|<text|<script|https?:\/\/(?!www\.w3\.org)/);
        expect(svg).toMatch(/seed \d+/);
    });

    it('places letters in ten columns without any two overlapping', () => {
        const uses = [...svg.matchAll(/<use href="#g(\d)" x="([\d.-]+)" y="([\d.-]+)"\/>/g)]
            .map((m) => ({ x: +m[2], y: +m[3] }));
        expect(uses.length).toBeGreaterThan(90);
        // Glyph origins sit near each column's centre (pitch 34 px), so group by column.
        const columns = new Map();
        uses.forEach((u) => {
            const c = Math.floor((u.x + 8) / 34);
            if (!columns.has(c)) columns.set(c, []);
            columns.get(c).push(u.y);
        });
        expect(columns.size).toBe(10);
        columns.forEach((ys) => {
            const sorted = ys.slice().sort((p, q) => p - q);
            for (let i = 1; i < sorted.length; i += 1) {
                // Vertical spacing at least 34 px between letters in a column (ink height is at most about 19 px);
                // the small allowance covers different glyphs' centring offsets.
                expect(sorted[i] - sorted[i - 1]).toBeGreaterThan(24);
            }
        });
    });

    it('is published, not excluded as a development file', () => {
        expect(readProjectFile('_config.yml')).not.toMatch(/greek-trim/);
    });
});
