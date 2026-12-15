import { afterEach, describe, expect, it, vi } from 'vitest';
import { extractLesson, INTRO, panelFromSearch, SEQUENCE, startLearnSection, urlFor } from '../markets/js/econometrics/learn.js';
import { SECTION, topicById, topicHref, TOPICS } from '../markets/js/econometrics/topics.js';
import { readProjectFile } from './fixtures.js';
import { readableText } from './math-text.js';

// Econometrics on the Trading Floor inside the Markets page (DECISIONS.md D-029).
const MARKETS = readProjectFile('markets/index.html');
const TOPIC = readProjectFile('markets/econometrics/regression/index.html');
const ENTRY = readProjectFile('markets/js/econometrics/entry.js');
const SECTIONS = ['question', 'desk', 'intuition', 'experiment', 'mathematics', 'by-hand', 'reading', 'limits', 'markets', 'further'];

function load(html) {
    document.documentElement.innerHTML = html.replace(/^[\s\S]*?<html[^>]*>/i, '').replace(/<\/html>\s*$/i, '');
    return document;
}

// A stand-in for window.location and history that the section can push to.
function browser(href) {
    const location = new URL(href);
    const history = {
        entries: [href],
        pushState: vi.fn(function (_state, _title, url) {
            const next = new URL(url, location.href);
            location.href = next.href;
            history.entries.push(next.href);
        })
    };
    return { location, history };
}

function okFetch(html = TOPIC) {
    return vi.fn(() => Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(html) }));
}

function start(href = 'https://vernacchio.live/markets/', fetchImpl = okFetch()) {
    const doc = load(MARKETS);
    const { location, history } = browser(href);
    const api = startLearnSection(doc, { location, history, fetchImpl, reducedMotion: () => true });
    return { doc, api, location, history, fetchImpl, section: doc.querySelector('[data-learn]') };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
    document.documentElement.innerHTML = '<head></head><body></body>';
});

describe('URL state', () => {
    it('reads the open topic from ?topic=, and only for published topics', () => {
        expect(panelFromSearch('?topic=regression')).toBe('regression');
        expect(panelFromSearch('?topic=garch')).toBe(INTRO);
        expect(panelFromSearch('')).toBe(INTRO);
        expect(panelFromSearch('?api=http://localhost:8787/api/market-data&topic=regression')).toBe('regression');
    });

    it('builds URLs that keep other parameters and a dashboard-tab hash', () => {
        expect(urlFor('https://vernacchio.live/markets/', 'regression')).toBe('/markets/?topic=regression#econometrics');
        expect(urlFor('https://vernacchio.live/markets/?topic=regression#mathematics', INTRO)).toBe('/markets/#econometrics');
        expect(urlFor('https://vernacchio.live/markets/#rates/us10y', 'regression')).toBe('/markets/?topic=regression#rates/us10y');
        expect(urlFor('http://localhost:5500/markets/?api=x', 'regression')).toBe('/markets/?api=x&topic=regression#econometrics');
    });

    it('gives every panel a real link', () => {
        expect(topicHref(null)).toBe('/markets/#econometrics');
        expect(topicHref('regression')).toBe('/markets/?topic=regression#econometrics');
        expect(SECTION.home).toBe(topicHref(null));
        expect(SEQUENCE).toEqual([INTRO].concat(TOPICS.map((t) => t.id)));
    });
});

describe('direct entry (entry.js)', () => {
    // Runs the classic script against a stand-in location.
    function forward(path, topic) {
        const url = new URL(path, 'https://vernacchio.live');
        const location = { search: url.search, hash: url.hash, replace: vi.fn() };
        const script = { getAttribute: () => topic };
        new Function('document', 'location', ENTRY)({ currentScript: script }, location);
        return location.replace.mock.calls.map((call) => call[0]);
    }

    it('forwards the topic page and its anchors into the Markets page, replacing the history entry', () => {
        expect(forward('/markets/econometrics/regression/', 'regression')).toEqual(['/markets/?topic=regression#econometrics']);
        expect(forward('/markets/econometrics/regression/#mathematics', 'regression')).toEqual(['/markets/?topic=regression#mathematics']);
        expect(forward('/markets/econometrics/', '')).toEqual(['/markets/#econometrics']);
    });

    it('stays on the stand-alone page with ?view=page, so a failure can never loop', () => {
        expect(forward('/markets/econometrics/regression/?view=page', 'regression')).toEqual([]);
    });
});

describe('embedding a topic', () => {
    it('keeps the whole lesson: all ten parts, every expression, the lab and the table', () => {
        const article = extractLesson(TOPIC, topicById('regression'), document);
        expect([...article.querySelectorAll('.lesson__section')].map((s) => s.id)).toEqual(SECTIONS);
        const source = new DOMParser().parseFromString(TOPIC, 'text/html').querySelector('main');
        const count = (root) => (root.textContent.match(/\\\(|\\\[/g) || []).length;
        expect(count(article)).toBe(count(source));
        expect(count(article)).toBeGreaterThan(100);
        expect(article.querySelector('[data-lab="least-squares"]')).not.toBeNull();
        expect(article.querySelectorAll('[data-worked-icecream] tbody tr')).toHaveLength(11);
        expect(article.querySelectorAll('details')).toHaveLength(2);
        expect(article.textContent).toContain('constructed numbers for illustration');
    });

    it('drops the stand-alone page chrome and moves headings two levels down', () => {
        const article = extractLesson(TOPIC, topicById('regression'), document);
        expect(article.querySelector('[data-journey], [data-pager], .markets__feedback')).toBeNull();
        expect(article.querySelector('h1, h2')).toBeNull();
        expect(article.querySelector('.lesson__header h3').textContent).toBe('Introduction to regression');
        expect(article.querySelector('#question-title').tagName).toBe('H4');
        expect(article.getAttribute('aria-labelledby')).toBe(article.querySelector('.lesson__header h3').id);
    });

    it('refuses a page without the lesson', () => {
        expect(() => extractLesson('<main></main>', topicById('regression'), document)).toThrow();
    });
});

describe('the section in the Markets page', () => {
    it('sits after the dashboard and its data note, and keeps everything else on the page', () => {
        const { doc, section } = start();
        const order = ['.markets__intro', '.markets__board', '.markets__context', '[data-learn]', '.markets__feedback'];
        const nodes = order.map((selector) => doc.querySelector(selector));
        nodes.forEach((node) => expect(node).not.toBeNull());
        for (let i = 1; i < nodes.length; i += 1) {
            expect(nodes[i - 1].compareDocumentPosition(nodes[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        }
        expect(doc.querySelectorAll('[role="tab"][data-tab]')).toHaveLength(5);
        expect(doc.querySelector('[data-portfolio-dialog]')).not.toBeNull();
        expect(doc.querySelector('.markets__routes a.markets-route--primary[href="/markets/analysis/"]')).not.toBeNull();
        expect(doc.querySelector('.markets__routes a.markets-route--secondary[href="#econometrics"]')).not.toBeNull();
        expect(section.id).toBe('econometrics');
    });

    it('keeps the introduction: the Analysis distinction, the topic list and the disclosures', () => {
        const { section } = start();
        const text = section.textContent.replace(/\s+/g, ' ');
        expect(text).toContain('what is the statistical relationship between the markets I choose?');
        expect(text).toContain('why does this method matter to someone working in markets, and when should it not be trusted?');
        expect(text).toContain('Experiments that use simulated or constructed data say so on the figure itself.');
        expect(text).toContain('No result here is a forecast or a trading signal.');
        // One feedback prompt closes the page, after the section, not a second one inside it.
        expect(section.querySelector('.learn__feedback, .markets__feedback')).toBeNull();
        expect(document.querySelectorAll('main a[href="/contact/"]')).toHaveLength(1);
        expect(document.querySelector('.markets__feedback').textContent).toMatch(/found a method unclear/);
    });

    it('draws a strip of the introduction and the published topics only, with honest position', () => {
        const { section } = start();
        const links = [...section.querySelectorAll('.learn__strip-link')];
        expect(links.map((a) => a.textContent)).toEqual(['Introduction'].concat(TOPICS.map((t) => t.number + t.title)));
        expect(links[0].getAttribute('aria-current')).toBe('true');
        expect(section.querySelector('.learn__count').textContent).toBe('Introduction');
        const [previous, next] = section.querySelectorAll('.learn__arrow');
        expect(previous.getAttribute('aria-disabled')).toBe('true');
        expect(next.getAttribute('aria-disabled')).toBe('false');
        expect(next.getAttribute('aria-label')).toBe('Next: Introduction to regression');
        expect(section.querySelector('[data-learn-controls]').hidden).toBe(false);
    });

    it('opens a topic in place: typeset, with its experiment, a history entry and an announcement', async () => {
        const { doc, section, history, fetchImpl } = start();
        section.querySelector('.hub__topic a').click();
        await flush();
        await flush();
        const panel = section.querySelector('[data-learn-panel="regression"]');
        expect(fetchImpl).toHaveBeenCalledWith('/markets/econometrics/regression/');
        expect(section.querySelector('[data-learn-panel="intro"]').hidden).toBe(true);
        expect(history.pushState).toHaveBeenCalledWith({ learn: 'regression' }, '', '/markets/?topic=regression#econometrics');
        expect(panel.querySelectorAll('.lesson__section')).toHaveLength(10);
        expect(panel.querySelectorAll('.math').length).toBeGreaterThan(100);
        expect(readableText(panel)).not.toMatch(/\\\(|\\\[/);
        await vi.waitFor(() => expect(panel.querySelector('[data-lab-slope]')).not.toBeNull());
        expect(section.querySelector('[data-learn-announcer]').textContent).toBe('Showing Introduction to regression, topic 1 of ' + TOPICS.length + '.');
        expect(section.querySelector('.learn__count').textContent).toBe('Topic 1 of ' + TOPICS.length);
        expect(doc.activeElement).toBe(panel.querySelector('.lesson__header h3'));
        expect(panel.querySelector('.learn__pager a[data-learn-go="intro"]').getAttribute('href')).toBe('/markets/#econometrics');
        // Analysis links survive the embedding.
        expect(panel.querySelector('a[href="/markets/analysis/?s=us2y,usdjpy&p=5y&f=w&t=levels"]')).not.toBeNull();
        expect(panel.querySelector('a[href="/markets/analysis/#learn-standard-errors"]')).not.toBeNull();
    });

    it('leaves every id on the composed page unique', async () => {
        const { doc, api } = start();
        await api.show('regression');
        await vi.waitFor(() => expect(doc.querySelector('[data-lab-slope]')).not.toBeNull());
        const ids = [...doc.querySelectorAll('[id]')].map((e) => e.id);
        expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
    });

    it('returns with the previous arrow, removing the topic but keeping its state for next time', async () => {
        const { section, api, fetchImpl } = start();
        await api.show('regression', { push: true });
        const panel = section.querySelector('[data-learn-panel="regression"]');
        await vi.waitFor(() => expect(panel.querySelector('[data-lab-slope]')).not.toBeNull());
        panel.querySelector('[data-lab-fit]').click();
        section.querySelector('.learn__arrow--previous').click();
        expect(api.current()).toBe(INTRO);
        expect(section.querySelector('[data-learn-panel="regression"]')).toBeNull();
        expect(section.querySelector('[data-learn-panel="intro"]').hidden).toBe(false);
        await api.show('regression');
        expect(section.querySelector('[data-learn-panel="regression"]')).toBe(panel);
        expect(panel.querySelector('[data-lab-reading]').textContent).toContain('least-squares line');
        expect(fetchImpl).toHaveBeenCalledTimes(1);
    });

    it('ignores the arrow at either end', () => {
        const { section, api, history } = start();
        section.querySelector('.learn__arrow--previous').click();
        expect(api.current()).toBe(INTRO);
        expect(history.pushState).not.toHaveBeenCalled();
    });

    it('follows the back and forward buttons', async () => {
        const { section, api, location } = start();
        await api.show('regression', { push: true });
        location.href = 'https://vernacchio.live/markets/#econometrics';
        window.dispatchEvent(new PopStateEvent('popstate'));
        expect(api.current()).toBe(INTRO);
        location.href = 'https://vernacchio.live/markets/?topic=regression#econometrics';
        window.dispatchEvent(new PopStateEvent('popstate'));
        expect(api.current()).toBe('regression');
        expect(section.querySelector('[data-learn-panel="regression"]')).not.toBeNull();
    });

    it('opens the topic named in the URL straight away, without a history entry', async () => {
        const { section, api, history } = start('https://vernacchio.live/markets/?topic=regression#mathematics');
        expect(api.current()).toBe('regression');
        expect(history.pushState).not.toHaveBeenCalled();
        await vi.waitFor(() => expect(section.querySelector('#mathematics')).not.toBeNull());
    });

    it('keeps native behaviour for modified clicks (new tab)', () => {
        const { section, api } = start();
        const link = section.querySelector('.hub__topic a');
        link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }));
        expect(api.current()).toBe(INTRO);
    });

    it('offers the stand-alone page if a topic cannot be loaded, and tries again next time', async () => {
        const failing = vi.fn(() => Promise.resolve({ ok: false, status: 500, text: () => Promise.resolve('') }));
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        const { section, api } = start('https://vernacchio.live/markets/', failing);
        await api.show('regression');
        const link = section.querySelector('[data-learn-panel="regression"] a');
        expect(link.getAttribute('href')).toBe('/markets/econometrics/regression/?view=page');
        await api.show(INTRO);
        expect(section.querySelector('[data-learn-panel="regression"]')).toBeNull();
        await api.show('regression');
        expect(failing).toHaveBeenCalledTimes(2);
        error.mockRestore();
    });

    it('never loses the panel being shown when switching back during a slide', async () => {
        // jsdom has no Web Animations: a stand-in that records animations and never finishes on its own.
        const animations = new Map();
        Element.prototype.animate = function () {
            const list = animations.get(this) || [];
            const animation = { cancel: () => animations.set(this, (animations.get(this) || []).filter((a) => a !== animation)) };
            animations.set(this, list.concat(animation));
            return animation;
        };
        Element.prototype.getAnimations = function () { return animations.get(this) || []; };
        try {
            const doc = load(MARKETS);
            const { location, history } = browser('https://vernacchio.live/markets/');
            const api = startLearnSection(doc, { location, history, fetchImpl: okFetch(), reducedMotion: () => false });
            const section = doc.querySelector('[data-learn]');
            await api.show('regression');
            const topic = section.querySelector('[data-learn-panel="regression"]');
            api.show(INTRO);
            expect(topic.hasAttribute('data-leaving')).toBe(true);
            api.show('regression');
            expect(topic.isConnected).toBe(true);
            expect(topic.hasAttribute('data-leaving')).toBe(false);
            await new Promise((resolve) => setTimeout(resolve, 400));
            expect(topic.isConnected).toBe(true);
            expect(section.querySelector('[data-learn-panel="intro"]').hidden).toBe(true);
            expect(section.querySelectorAll('[data-leaving]')).toHaveLength(0);
        } finally {
            delete Element.prototype.animate;
            delete Element.prototype.getAnimations;
        }
    });

    it('moves focus along the strip with the arrow keys', () => {
        const { doc, section } = start();
        const links = [...section.querySelectorAll('.learn__strip-link')];
        links[0].focus();
        links[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
        expect(doc.activeElement).toBe(links[1]);
    });
});
