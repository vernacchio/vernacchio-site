import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { countUp, holdAtStart, isCounting, whenVisible } from '../markets/js/ui/countUp.js';
import { revealNow, revealOnScroll } from '../markets/js/ui/reveal.js';
import { formatValue } from '../markets/js/ui/format.js';
import { startHomeSnapshot } from '../markets/js/homeSnapshot.js';
import { INTRO, startLearnSection } from '../markets/js/econometrics/learn.js';
import { MONDAY, jsonResponse, productionPayload, readProjectFile } from './fixtures.js';

// Motion on the site: the Markets learning panels' slide, the progressive section reveal and the
// homepage count-up. jsdom has no IntersectionObserver, animation frames on demand or Web
// Animations, so each test installs small recording stand-ins.

// An IntersectionObserver stand-in whose entries the test triggers.
function fakeObserver() {
    const observers = [];
    class Observer {
        constructor(callback, options) {
            this.callback = callback;
            this.options = options;
            this.targets = new Set();
            observers.push(this);
        }
        observe(target) { this.targets.add(target); }
        unobserve(target) { this.targets.delete(target); }
        disconnect() { this.targets.clear(); }
        trigger(target, isIntersecting = true) {
            if (this.targets.has(target)) this.callback([{ target, isIntersecting }], this);
        }
    }
    return { Observer, observers, show(target) { observers.forEach((o) => o.trigger(target)); } };
}

// Animation frames advanced by hand: frames.step(ms) runs one frame at the given clock time.
function fakeFrames() {
    let queue = [];
    return {
        request: (callback) => { queue.push(callback); return queue.length; },
        step(time) { const run = queue; queue = []; run.forEach((callback) => callback(time)); },
        get pending() { return queue.length; }
    };
}

function fakeWindow(overrides = {}) {
    const frames = fakeFrames();
    const observer = fakeObserver();
    const win = Object.assign({
        innerHeight: 800,
        location: new URL('https://vernacchio.live/'),
        addEventListener: window.addEventListener.bind(window),
        IntersectionObserver: observer.Observer,
        requestAnimationFrame: frames.request,
        matchMedia: () => ({ matches: false }),
        document: { hidden: false }
    }, overrides);
    return { win, frames, observer };
}

const PERCENT = { unit: 'percent', decimals: 2 };
const BP = { unit: 'basis-points', decimals: 0 };
const PLAIN = { unit: 'index', decimals: 4 };

afterEach(() => {
    document.documentElement.innerHTML = '<head></head><body></body>';
    vi.restoreAllMocks();
});

describe('count-up', () => {
    it('counts from zero to the exact final figure, formatted at every frame', () => {
        const { win, frames } = fakeWindow();
        const element = document.createElement('span');
        const seen = [];
        countUp(element, 4.381, (v) => formatValue(PERCENT, v), { win, duration: 700 });
        expect(element.textContent).toBe('0.00%');
        [0, 100, 350, 600].forEach((t) => { frames.step(t); seen.push(element.textContent); });
        frames.step(700);
        expect(seen.every((text) => /^\d\.\d\d%$/.test(text))).toBe(true);
        expect(Number.parseFloat(seen[2])).toBeGreaterThan(Number.parseFloat(seen[1]));
        expect(element.textContent).toBe(formatValue(PERCENT, 4.381));
        expect(element.textContent).toBe('4.38%');
        expect(isCounting(element)).toBe(false);
        expect(frames.pending).toBe(0);
    });

    it('keeps signs, units and separators: negative basis points, plain values with four decimals', () => {
        const { win, frames } = fakeWindow();
        const spread = document.createElement('span');
        const fx = document.createElement('span');
        countUp(spread, -37, (v) => formatValue(BP, v), { win });
        countUp(fx, 1.0842, (v) => formatValue(PLAIN, v), { win });
        expect(spread.textContent).toBe('0 bp');
        frames.step(0);
        frames.step(300);
        expect(spread.textContent).toMatch(/^−\d+ bp$/);
        expect(fx.textContent).toMatch(/^\d\.\d{4}$/);
        frames.step(1000);
        expect(spread.textContent).toBe('−37 bp');
        expect(fx.textContent).toBe('1.0842');
    });

    it('never shows a negative zero on the way to a negative figure', () => {
        const { win, frames } = fakeWindow();
        const element = document.createElement('span');
        const seen = [];
        countUp(element, -0.12, (v) => formatValue(PERCENT, v), { win });
        for (let t = 0; t <= 700; t += 10) { frames.step(t); seen.push(element.textContent); }
        expect(seen).not.toContain('−0.00%');
        expect(element.textContent).toBe('−0.12%');
    });

    it('redirects to a new value mid-count without restarting', () => {
        const { win, frames } = fakeWindow();
        const element = document.createElement('span');
        countUp(element, 100, (v) => formatValue(PLAIN, v), { win, duration: 700 });
        frames.step(0);
        frames.step(350);
        const before = Number.parseFloat(element.textContent);
        countUp(element, 200, (v) => formatValue(PLAIN, v), { win, duration: 700 });
        frames.step(400);
        expect(Number.parseFloat(element.textContent)).toBeGreaterThan(before);
        frames.step(700);
        expect(element.textContent).toBe('200.0000');
        expect(isCounting(element)).toBe(false);
    });

    it('reserves the final width while counting and releases it afterwards', () => {
        const { win, frames } = fakeWindow();
        const element = document.createElement('span');
        vi.spyOn(element, 'getBoundingClientRect').mockReturnValue({ width: 52.3 });
        countUp(element, 4.38, (v) => formatValue(PERCENT, v), { win });
        expect(element.style.minWidth).toBe('53px');
        frames.step(0);
        frames.step(800);
        expect(element.style.minWidth).toBe('');
    });

    it('shows the final figure at once with reduced motion, without frames or in a hidden tab', () => {
        const element = document.createElement('span');
        const reduced = fakeWindow({ matchMedia: () => ({ matches: true }) });
        countUp(element, 4.38, (v) => formatValue(PERCENT, v), { win: reduced.win });
        expect(element.textContent).toBe('4.38%');
        expect(reduced.frames.pending).toBe(0);

        countUp(element, 5.08, (v) => formatValue(PERCENT, v), { win: fakeWindow({ requestAnimationFrame: undefined }).win });
        expect(element.textContent).toBe('5.08%');

        const hidden = fakeWindow({ document: { hidden: true } });
        countUp(element, 5.1, (v) => formatValue(PERCENT, v), { win: hidden.win });
        expect(element.textContent).toBe('5.10%');
        expect(isCounting(element)).toBe(false);
    });

    it('holds the zero figure at the final width until the count starts', () => {
        const element = document.createElement('span');
        vi.spyOn(element, 'getBoundingClientRect').mockReturnValue({ width: 40 });
        holdAtStart(element, 1.17, (v) => formatValue(PLAIN, v));
        expect(element.textContent).toBe('0.0000');
        expect(element.style.minWidth).toBe('40px');
    });

    it('starts only once the element is on screen, and never without an observer', () => {
        const { win, observer } = fakeWindow();
        const element = document.createElement('div');
        const start = vi.fn();
        expect(whenVisible(element, start, { win })).toBe(true);
        observer.observers[0].trigger(element, false);
        expect(start).not.toHaveBeenCalled();
        observer.show(element);
        observer.show(element);
        expect(start).toHaveBeenCalledTimes(1);
        expect(whenVisible(element, start, { win: fakeWindow({ IntersectionObserver: undefined }).win })).toBe(false);
    });
});

describe('homepage snapshot count-up', () => {
    let frames;
    let observer;
    let originals;

    beforeEach(() => {
        const parsed = new DOMParser().parseFromString(readProjectFile('index.html'), 'text/html');
        document.head.innerHTML = parsed.head.innerHTML;
        document.body.innerHTML = parsed.body.innerHTML;
        vi.spyOn(console, 'error').mockImplementation(() => {});
        frames = fakeFrames();
        observer = fakeObserver();
        originals = { IntersectionObserver: window.IntersectionObserver, requestAnimationFrame: window.requestAnimationFrame };
        window.IntersectionObserver = observer.Observer;
        window.requestAnimationFrame = frames.request;
    });

    afterEach(() => {
        window.IntersectionObserver = originals.IntersectionObserver;
        window.requestAnimationFrame = originals.requestAnimationFrame;
    });

    const quote = (id) => document.querySelector('.home-quote[data-indicator="' + id + '"]');
    const value = (id) => quote(id).querySelector('[data-quote-value]');

    async function load(payload = productionPayload()) {
        const fetchImpl = vi.fn(async (url) => (new URL(url).pathname.endsWith('/series')
            ? jsonResponse({ source: 'FRED: DGS10', observations: [['2026-09-08', 4.6], ['2026-12-03', 5.08]] })
            : jsonResponse(payload)));
        return startHomeSnapshot(document, new URL('https://vernacchio.live/'), { fetchImpl, now: () => MONDAY });
    }

    it('waits at zero until the figures are on screen, then counts to the exact values', async () => {
        const results = await load();
        expect(value('us10y').textContent).toBe('0.00%');
        expect(frames.pending).toBe(0);
        // Screen readers read the link's label, which carries the final value throughout.
        expect(quote('us10y').getAttribute('aria-label')).toContain('5.08%');

        observer.show(document.querySelector('.home-markets__quotes'));
        frames.step(0);
        frames.step(300);
        expect(value('us10y').textContent).not.toBe('5.08%');
        frames.step(1000);
        results.forEach((result) => {
            if (result.status === 'success') expect(value(result.id).textContent).toBe(formatValue(result.meta, result.value));
        });
        expect(value('us10y').textContent).toBe('5.08%');
    });

    it('does not count stale, missing or failed values', async () => {
        const payload = productionPayload();
        await load(payload);
        document.querySelectorAll('.home-quote[data-indicator]').forEach((element) => {
            if (element.dataset.status !== 'success') {
                expect(value(element.dataset.indicator).textContent).not.toMatch(/^0[.0]*/);
            }
        });
    });

    it('shows the final values without counting when the API cannot be reached', async () => {
        const fetchImpl = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
        await startHomeSnapshot(document, new URL('https://vernacchio.live/'), { fetchImpl, now: () => MONDAY });
        expect(value('us10y').textContent).toBe('—');
        expect(observer.observers).toHaveLength(0);
    });

    it('shows the final values at once without an IntersectionObserver', async () => {
        window.IntersectionObserver = undefined;
        await load();
        expect(value('us10y').textContent).toBe('5.08%');
        expect(frames.pending).toBe(0);
    });
});

describe('progressive section reveal', () => {
    function sections(tops) {
        document.body.innerHTML = '<main>' + tops.map((_, i) => '<section id="s' + i + '"><h2>S' + i + '</h2></section>').join('') + '</main>';
        const list = [...document.querySelectorAll('section')];
        list.forEach((section, i) => vi.spyOn(section, 'getBoundingClientRect').mockReturnValue({ top: tops[i] }));
        return list;
    }

    it('shows the first section, and anything already on screen, at once; the rest wait', () => {
        const { win } = fakeWindow();
        const list = sections([100, 500, 1200, 2400]);
        revealOnScroll(list, { win });
        expect(list.map((s) => s.dataset.reveal)).toEqual(['shown', 'shown', 'pending', 'pending']);
    });

    it('reveals each section once, as it enters the viewport', () => {
        const { win, observer } = fakeWindow();
        const list = sections([100, 1200, 2400]);
        revealOnScroll(list, { win });
        observer.show(list[1]);
        expect(list[1].dataset.reveal).toBe('shown');
        expect(observer.observers[0].targets.has(list[1])).toBe(false);
        expect(list[2].dataset.reveal).toBe('pending');
    });

    it('changes nothing with reduced motion or without an observer, so content stays visible', () => {
        const list = sections([100, 1200]);
        revealOnScroll(list, { win: fakeWindow({ matchMedia: () => ({ matches: true }) }).win });
        revealOnScroll(list, { win: fakeWindow({ IntersectionObserver: undefined }).win });
        expect(list.every((s) => s.dataset.reveal === undefined)).toBe(true);
    });

    it('shows an anchor target at once, so in-page links land precisely', () => {
        const { win } = fakeWindow({ location: new URL('https://vernacchio.live/markets/econometrics/regression/') });
        const list = sections([100, 1200, 2400]);
        revealOnScroll(list, { win });
        const link = document.createElement('a');
        link.href = 'https://vernacchio.live/markets/econometrics/regression/#s2';
        document.body.appendChild(link);
        link.addEventListener('click', (event) => event.preventDefault());
        link.click();
        expect(list[2].dataset.reveal).toBe('shown');
        expect(list[1].dataset.reveal).toBe('pending');
    });

    it('shows a section from anything inside it, and leaves shown sections alone', () => {
        const { win } = fakeWindow();
        const list = sections([100, 1200]);
        revealOnScroll(list, { win });
        revealNow(list[1].querySelector('h2'));
        expect(list[1].dataset.reveal).toBe('shown');
        expect(list[1].style.transition).toBe('');
        revealOnScroll(list, { win });
        expect(list[1].dataset.reveal).toBe('shown');
    });

    it('is armed by CSS only through data-reveal, so the default state is visible', () => {
        const css = readProjectFile('markets/econometrics/econometrics.css');
        expect(css).toMatch(/\[data-reveal="pending"\]\s*\{\s*opacity: 0;/);
        expect(css).toMatch(/prefers-reduced-motion: reduce\)\s*\{\s*\[data-reveal\],/);
        expect(css).toMatch(/@media print\s*\{\s*\[data-reveal="pending"\]/);
    });
});

describe('learning panels move like a horizontal track', () => {
    const MARKETS = readProjectFile('markets/index.html');
    const TOPIC = readProjectFile('markets/econometrics/regression/index.html');
    let calls;

    beforeEach(() => {
        calls = [];
        Element.prototype.animate = function (keyframes, options) {
            const animation = { cancel: vi.fn() };
            calls.push({ element: this, keyframes, options });
            return animation;
        };
        Element.prototype.getAnimations = function () { return []; };
    });

    afterEach(() => {
        delete Element.prototype.animate;
        delete Element.prototype.getAnimations;
    });

    function start() {
        document.documentElement.innerHTML = MARKETS.replace(/^[\s\S]*?<html[^>]*>/i, '').replace(/<\/html>\s*$/i, '');
        const location = new URL('https://vernacchio.live/markets/');
        const history = { pushState: vi.fn() };
        const fetchImpl = vi.fn(() => Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(TOPIC) }));
        const api = startLearnSection(document, { location, history, fetchImpl, reducedMotion: () => false });
        return { api, section: document.querySelector('[data-learn]') };
    }

    const frame = (call) => call.keyframes.map((k) => k.transform);

    it('moves the introduction out to the left by its full width as the lesson enters from the right', async () => {
        const { api, section } = start();
        await api.show('regression');
        const intro = section.querySelector('[data-learn-panel="intro"]');
        const topic = section.querySelector('[data-learn-panel="regression"]');
        const out = calls.find((c) => c.element === intro);
        const into = calls.find((c) => c.element === topic);
        expect(frame(out)).toEqual(['translateX(0)', 'translateX(calc(-100% - 48px))']);
        expect(frame(into)).toEqual(['translateX(calc(100% + 48px))', 'translateX(0)']);
        expect(out.options.duration).toBe(280);
        // Horizontal movement dominates: the fade never goes below 0.4.
        expect(Math.min(...out.keyframes.map((k) => k.opacity), ...into.keyframes.map((k) => k.opacity))).toBeGreaterThanOrEqual(0.4);
        expect(section.querySelector('[data-learn-stage]').classList.contains('is-moving')).toBe(true);
        // The lesson itself slides in, not a loading line.
        expect(topic.querySelector('article')).not.toBeNull();
    });

    it('moves the other way going back, and releases the window afterwards', async () => {
        const { api, section } = start();
        await api.show('regression');
        await new Promise((resolve) => setTimeout(resolve, 400));
        calls = [];
        await api.show(INTRO);
        const intro = section.querySelector('[data-learn-panel="intro"]');
        const into = calls.find((c) => c.element === intro);
        expect(frame(into)).toEqual(['translateX(calc(-100% - 48px))', 'translateX(0)']);
        const outgoing = calls.find((c) => c.element !== intro);
        expect(frame(outgoing)).toEqual(['translateX(0)', 'translateX(calc(100% + 48px))']);
        await new Promise((resolve) => setTimeout(resolve, 400));
        const stage = section.querySelector('[data-learn-stage]');
        expect(stage.classList.contains('is-moving')).toBe(false);
        expect(stage.style.minHeight).toBe('');
        expect(section.querySelector('[data-learn-panel="regression"]')).toBeNull();
    });

    it('reverses a slide from where the panels are, rather than jumping back to the start', async () => {
        const { api, section } = start();
        await api.show('regression');
        const stage = section.querySelector('[data-learn-stage]');
        const intro = section.querySelector('[data-learn-panel="intro"]');
        const topic = section.querySelector('[data-learn-panel="regression"]');
        vi.spyOn(stage, 'getBoundingClientRect').mockReturnValue({ left: 100, top: 0 });
        vi.spyOn(intro, 'getBoundingClientRect').mockReturnValue({ left: -300 });
        vi.spyOn(topic, 'getBoundingClientRect').mockReturnValue({ left: 700 });
        calls = [];
        await api.show(INTRO);
        expect(frame(calls.find((c) => c.element === intro))).toEqual(['translateX(-400px)', 'translateX(0)']);
        expect(frame(calls.find((c) => c.element === topic))).toEqual(['translateX(600px)', 'translateX(calc(100% + 48px))']);
    });

    it('prepares the next topic while idle: laid out in the window but inert and hidden, then shown on opening', async () => {
        const observer = fakeObserver();
        const idle = [];
        vi.stubGlobal('IntersectionObserver', observer.Observer);
        vi.stubGlobal('requestIdleCallback', (task) => idle.push(task));
        try {
            const { api, section } = start();
            observer.show(section);
            await vi.waitFor(() => expect(idle.length).toBe(1));
            idle.shift()();
            const topic = section.querySelector('[data-learn-panel="regression"]');
            expect(topic.hasAttribute('data-standby')).toBe(true);
            expect(topic.inert).toBe(true);
            expect(topic.getAttribute('aria-hidden')).toBe('true');
            expect(topic.querySelectorAll('.katex').length).toBeGreaterThan(50);
            expect(api.current()).toBe(INTRO);
            await api.show('regression');
            expect(topic.hasAttribute('data-standby')).toBe(false);
            expect(topic.inert).toBe(false);
            expect(topic.hasAttribute('aria-hidden')).toBe(false);
            expect(section.querySelectorAll('[data-learn-panel="regression"]')).toHaveLength(1);
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('keeps a waiting topic out of sight and out of the page height', () => {
        const css = readProjectFile('markets/econometrics/econometrics.css');
        const rule = css.match(/\.learn__panel\[data-standby\]\s*\{([^}]*)\}/)[1];
        ['position: absolute', 'height: 0', 'overflow: hidden', 'visibility: hidden'].forEach((d) => expect(rule).toContain(d));
    });

    it('clips the window on both axes only while moving', () => {
        const css = readProjectFile('markets/econometrics/econometrics.css');
        expect(css).toMatch(/\.learn__stage\.is-moving\s*\{\s*overflow: clip;/);
    });
});
