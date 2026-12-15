// Econometrics on the Trading Floor inside the Markets page (DECISIONS.md D-029).
//
// The Markets page scrolls vertically; only this section moves horizontally, between its
// introduction and the published topics. Each topic is read vertically, as on its own page.
//
// - One source per topic: the stand-alone page /markets/econometrics/<id>/ holds the content.
//   It is fetched when the topic is first opened, its lesson is embedded (headings moved down
//   two levels to sit under the Markets page's h1 and this section's h2), and the existing
//   renderMath and mountLabs run on it. Nothing is rewritten or duplicated.
// - Only the open topic is shown. Others are kept, detached, in a cache, so a topic's generic
//   section ids (#question) never collide and its experiment keeps its state. The one exception
//   is the next topic, prepared while idle and waiting in the window, inert and invisible.
// - Panels move like a horizontal track: the outgoing panel slides its full width out as the
//   incoming one slides in from the other side (DECISIONS.md D-029 addendum).
// - URL state: ?topic=<id>. The hash belongs to the dashboard's tabs (#rates), so it is kept when
//   it names a tab and otherwise set to #econometrics. Choosing a topic adds a history entry;
//   back and forward move between topics.
// - KaTeX and topic pages load only when the section comes near the viewport or a topic is
//   opened, so the dashboard never waits for them.
import { parseRoute } from '../dashboard.js';
import { h } from '../ui/dom.js';
import { loadKatex, renderMath } from '../ui/math.js';
import { revealNow, revealOnScroll } from '../ui/reveal.js';
import { mountLabs } from './page.js';
import { SECTION, TOPIC_PARAM, topicById, topicHref, TOPICS } from './topics.js';

export const INTRO = 'intro';

// The panels in order: the introduction, then each published topic.
export const SEQUENCE = Object.freeze([INTRO].concat(TOPICS.map(function (topic) { return topic.id; })));

// ?topic=regression → 'regression'; anything not published → the introduction.
export function panelFromSearch(search) {
    const id = new URLSearchParams(search || '').get(TOPIC_PARAM);
    return id && topicById(id) ? id : INTRO;
}

// The URL for a panel, keeping any other query parameters and a dashboard-tab hash.
export function urlFor(href, id) {
    const url = new URL(href);
    if (id === INTRO) url.searchParams.delete(TOPIC_PARAM);
    else url.searchParams.set(TOPIC_PARAM, id);
    if (!parseRoute(url.hash)) url.hash = 'econometrics';
    return url.pathname + url.search + url.hash;
}

// Headings move down two levels, never past h6.
function demote(element, doc) {
    element.querySelectorAll('h1, h2, h3, h4').forEach(function (heading) {
        const level = Math.min(6, Number(heading.tagName.slice(1)) + 2);
        const replacement = doc.createElement('h' + level);
        Array.from(heading.attributes).forEach(function (attribute) { replacement.setAttribute(attribute.name, attribute.value); });
        while (heading.firstChild) replacement.appendChild(heading.firstChild);
        heading.replaceWith(replacement);
    });
}

// The lesson from a stand-alone topic page, ready to embed: an <article> holding its header and
// sections, without the page's own journey bar, pager and feedback line (the section has its own).
export function extractLesson(html, topic, doc = globalThis.document) {
    const source = new DOMParser().parseFromString(html, 'text/html');
    const main = source.querySelector('main[data-topic="' + topic.id + '"]');
    if (!main) throw new Error('The page for "' + topic.id + '" has no lesson.');
    main.querySelectorAll('[data-journey], [data-pager], .markets__feedback').forEach(function (element) { element.remove(); });
    const article = doc.createElement('article');
    article.className = 'lesson lesson--embedded';
    article.dataset.topic = topic.id;
    Array.from(main.childNodes).forEach(function (node) { article.appendChild(doc.importNode(node, true)); });
    demote(article, doc);
    const title = article.querySelector('.lesson__header h3');
    if (title) {
        title.id = title.id || 'learn-' + topic.id + '-title';
        title.tabIndex = -1;
        article.setAttribute('aria-labelledby', title.id);
    }
    return article;
}

function prefersReducedMotion() {
    return typeof matchMedia !== 'function' || matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function describe(id) {
    if (id === INTRO) return 'Introduction to ' + SECTION.title;
    const topic = topicById(id);
    return topic.title + ', topic ' + topic.number + ' of ' + TOPICS.length;
}

// root: the document. Returns a small API for tests: { show, current }.
export function startLearnSection(root = document, {
    location = globalThis.location,
    history = globalThis.history,
    fetchImpl = globalThis.fetch && globalThis.fetch.bind(globalThis),
    reducedMotion = prefersReducedMotion
} = {}) {
    const section = root.querySelector('[data-learn]');
    if (!section) return null;
    const doc = section.ownerDocument;
    const stage = section.querySelector('[data-learn-stage]');
    const intro = section.querySelector('[data-learn-panel="' + INTRO + '"]');
    const controls = section.querySelector('[data-learn-controls]');
    const panels = new Map([[INTRO, intro]]);
    const pages = new Map();
    let current = INTRO;
    let leaving = null;

    // Controls: the topic strip, a position count and previous/next arrows, plus a live region.
    const indicator = h('span', { className: 'learn__indicator', 'aria-hidden': 'true' });
    const stripLinks = SEQUENCE.map(function (id) {
        const topic = topicById(id);
        return h('a', { className: 'learn__strip-link', href: topicHref(id === INTRO ? null : id), dataset: { learnGo: id } }, topic
            ? [h('span', { className: 'learn__strip-number', text: String(topic.number) }), h('span', { text: topic.title })]
            : [h('span', { text: 'Introduction' })]);
    });
    const strip = h('nav', { className: 'learn__strip', 'aria-label': SECTION.title + ': introduction and topics' }, [
        h('ol', {}, stripLinks.map(function (link) { return h('li', {}, [link]); })),
        indicator
    ]);
    const arrow = function (direction) {
        const path = direction === 'previous' ? 'M19 12H5M11 6l-6 6 6 6' : 'M5 12h14M13 6l6 6-6 6';
        const button = h('button', { type: 'button', className: 'learn__arrow learn__arrow--' + direction, dataset: { learnStep: direction } });
        button.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><path d="' + path + '" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
        return button;
    };
    const previous = arrow('previous');
    const next = arrow('next');
    const count = h('p', { className: 'learn__count', 'aria-hidden': 'true' });
    const announcer = h('p', { className: 'visually-hidden', 'aria-live': 'polite', dataset: { learnAnnouncer: '' } });
    if (controls) {
        controls.replaceChildren(strip, h('div', { className: 'learn__steps' }, [count, previous, next]), announcer);
        controls.hidden = false;
    }

    function neighbour(id, offset) {
        return SEQUENCE[SEQUENCE.indexOf(id) + offset] || null;
    }

    function placeIndicator() {
        const link = stripLinks[SEQUENCE.indexOf(current)];
        if (!link || !link.offsetWidth) return;
        indicator.style.width = link.offsetWidth + 'px';
        indicator.style.transform = 'translate(' + link.offsetLeft + 'px, ' + (link.offsetTop + link.offsetHeight - 2) + 'px)';
    }

    function updateControls() {
        stripLinks.forEach(function (link, index) {
            if (SEQUENCE[index] === current) link.setAttribute('aria-current', 'true');
            else link.removeAttribute('aria-current');
        });
        [[previous, neighbour(current, -1), 'Previous'], [next, neighbour(current, 1), 'Next']].forEach(function (entry) {
            const target = entry[1];
            entry[0].setAttribute('aria-disabled', String(!target));
            entry[0].setAttribute('aria-label', target
                ? entry[2] + ': ' + (target === INTRO ? 'Introduction' : topicById(target).title)
                : entry[2] + ': none');
        });
        const topic = topicById(current);
        count.textContent = topic ? 'Topic ' + topic.number + ' of ' + TOPICS.length : 'Introduction';
        section.dataset.learnCurrent = current;
        placeIndicator();
    }

    // Prefetches a topic page's HTML (cached) and KaTeX.
    function fetchPage(topic) {
        if (!pages.has(topic.id)) {
            const request = Promise.resolve()
                .then(function () { return fetchImpl(topic.path); })
                .then(function (response) {
                    if (!response.ok) throw new Error('HTTP ' + response.status + ' for ' + topic.path);
                    return response.text();
                });
            request.catch(function () { pages.delete(topic.id); });
            pages.set(topic.id, request);
        }
        return pages.get(topic.id);
    }

    function pagerFor(id) {
        const link = function (target, direction) {
            if (!target) return null;
            const topic = topicById(target);
            return h('a', { className: 'pager__link pager__link--' + direction, href: topicHref(topic ? target : null), dataset: { learnGo: target } }, [
                h('span', { className: 'pager__label', text: direction === 'next' ? 'Next topic' : (topic ? 'Previous topic' : 'Back to') }),
                h('span', { className: 'pager__title', text: topic ? topic.number + '. ' + topic.title : 'Introduction to ' + SECTION.title })
            ]);
        };
        return h('nav', { className: 'pager learn__pager', 'aria-label': 'Topics' }, [
            link(neighbour(id, -1), 'previous'), link(neighbour(id, 1), 'next')
        ].filter(Boolean));
    }

    // A topic's panel: a shell at once, its lesson when the page and KaTeX have loaded. The lab is
    // mounted only once the panel is in the document, so it measures its real width.
    function panelFor(id) {
        const existing = panels.get(id);
        // A panel that failed to load is rebuilt (and the page fetched again) when next opened.
        if (existing && !(existing.failed && !existing.isConnected)) return existing;
        const topic = topicById(id);
        const status = h('p', { className: 'learn__status', role: 'status', text: 'Loading ' + topic.title + '…' });
        const panel = h('div', { className: 'learn__panel', role: 'region', 'aria-label': topic.title, dataset: { learnPanel: id } }, [status]);
        panels.set(id, panel);
        panel.ready = Promise.all([fetchPage(topic), loadKatex({ doc: doc })])
            .then(function (results) {
                const lesson = extractLesson(results[0], topic, doc);
                panel.replaceChildren(lesson, pagerFor(id));
                panel.loaded = true;
                if (panel.isConnected) finishPanel(panel);
                else typesetWhenIdle(panel);
                return panel;
            })
            .catch(function (error) {
                console.error('Unable to load the topic "' + id + '".', error);
                panel.failed = true;
                panel.loaded = true;
                panel.replaceChildren(h('p', { className: 'learn__status', role: 'status' }, [
                    'This topic could not be loaded here. ',
                    h('a', { href: topic.path + '?view=page', text: 'Open ' + topic.title + ' as a separate page' }), '.'
                ]));
                return panel;
            });
        return panel;
    }

    // A prefetched topic is typeset while the browser is idle, before it is opened, so opening it
    // only moves the panels: typesetting ~100 expressions on the click would delay the slide.
    function typeset(panel) {
        if (panel.typeset) return;
        panel.typeset = true;
        renderMath(panel);
    }

    function typesetWhenIdle(panel) {
        const win = doc.defaultView || globalThis;
        const later = typeof win.requestIdleCallback === 'function'
            ? function (task) { win.requestIdleCallback(task, { timeout: 2000 }); }
            : function (task) { setTimeout(task, 0); };
        later(function () {
            typeset(panel);
            standBy(panel);
        });
    }

    // A prepared topic waits inside the window, laid out but invisible, inert and hidden from
    // assistive technology, so its first appearance does not pay for laying out the whole lesson.
    function standBy(panel) {
        if (panel.isConnected || panel.failed || current === panel.dataset.learnPanel) return;
        panel.setAttribute('data-standby', '');
        panel.setAttribute('aria-hidden', 'true');
        panel.inert = true;
        stage.appendChild(panel);
        void panel.offsetHeight; // lay it out now, while idle
    }

    function finishPanel(panel) {
        if (panel.finished || !panel.querySelector('article')) return;
        panel.finished = true;
        typeset(panel);
        mountLabs(panel);
        // Each main section fades in once as it scrolls into view; the first is shown at once.
        revealOnScroll(panel.querySelectorAll('.lesson__section'), { reducedMotion: reducedMotion });
    }

    function attach(panel) {
        if (panel.hasAttribute('data-standby')) {
            panel.removeAttribute('data-standby');
            panel.removeAttribute('aria-hidden');
            panel.inert = false;
        }
        if (panel === intro) intro.hidden = false;
        else if (!panel.isConnected) stage.appendChild(panel);
        finishPanel(panel);
    }

    function detach(panel) {
        panel.removeAttribute('data-leaving');
        panel.style.removeProperty('transform');
        panel.style.removeProperty('opacity');
        if (panel === intro) intro.hidden = true;
        else panel.remove();
    }

    // Panels move like pages on a horizontal track: the outgoing panel travels its full width out of
    // the window while the incoming one travels in from the other side, with a gutter between them.
    // Only the two panels involved are laid out side by side, and only while moving: a permanent
    // track would make the window as tall as the tallest panel and keep every topic in the page.
    // Cleanup runs on a timer rather than on the animation's promise, and a panel that comes back
    // while still leaving simply stops leaving, so quick back-and-forth never loses the panel shown.
    const DURATION = 280;
    const GUTTER = 48;
    const EASING = 'cubic-bezier(0.45, 0, 0.15, 1)';
    let leavingTimer = 0;
    function settleLeaving(keep) {
        if (!leaving) return;
        clearTimeout(leavingTimer);
        const panel = leaving;
        leaving = null;
        stage.classList.remove('is-moving');
        stage.style.removeProperty('min-height');
        if (typeof panel.getAnimations === 'function') panel.getAnimations().forEach(function (a) { a.cancel(); });
        if (panel === keep) panel.removeAttribute('data-leaving');
        else detach(panel);
    }

    function offset(sign) {
        return 'translateX(calc(' + (sign > 0 ? '100% + ' : '-100% - ') + GUTTER + 'px))';
    }

    // Where a panel sits now, relative to the window, when a slide is reversed mid-way.
    function positionOf(panel) {
        if (!panel || !panel.isConnected || panel.hidden) return null;
        return panel.getBoundingClientRect().left - stage.getBoundingClientRect().left;
    }

    function animate(incoming, outgoing, direction) {
        // A new choice during a slide continues from where the panels are, rather than jumping back.
        const interrupted = Boolean(leaving);
        const incomingFrom = interrupted ? positionOf(incoming) : null;
        const outgoingFrom = interrupted ? positionOf(outgoing) : null;
        settleLeaving(incoming);
        const outgoingShown = outgoing && outgoing !== incoming && outgoing.isConnected && !outgoing.hidden;
        if (reducedMotion() || typeof incoming.animate !== 'function' || !outgoingShown) {
            if (outgoing && outgoing !== incoming) detach(outgoing);
            return;
        }
        leaving = outgoing;
        // Hold the window open at the outgoing panel's visible height while it travels, so it neither
        // spills over the page below nor disappears abruptly when the incoming panel is shorter.
        const viewport = doc.defaultView.innerHeight || 0;
        const visible = Math.min(outgoing.offsetHeight, Math.max(0, viewport - stage.getBoundingClientRect().top));
        stage.style.minHeight = Math.round(visible) + 'px';
        stage.classList.add('is-moving');
        outgoing.setAttribute('data-leaving', '');
        const startOut = outgoingFrom === null ? 'translateX(0)' : 'translateX(' + Math.round(outgoingFrom) + 'px)';
        const startIn = incomingFrom === null ? offset(direction) : 'translateX(' + Math.round(incomingFrom) + 'px)';
        outgoing.animate([{ transform: startOut, opacity: 1 }, { transform: offset(-direction), opacity: 0.4 }],
            { duration: DURATION, easing: EASING, fill: 'forwards' });
        incoming.animate([{ transform: startIn, opacity: incomingFrom === null ? 0.4 : 1 }, { transform: 'translateX(0)', opacity: 1 }],
            { duration: DURATION, easing: EASING });
        leavingTimer = setTimeout(function () { settleLeaving(null); }, DURATION + 40);
    }

    // From deep inside a long topic the jump is instant: the slide is the transition, and a long
    // smooth scroll while the page's height changes is disorienting.
    function revealTop() {
        if (typeof section.scrollIntoView !== 'function') return;
        const top = section.getBoundingClientRect().top;
        const viewport = doc.defaultView.innerHeight || 0;
        if (top < 0 || top > viewport) {
            const near = Math.abs(top) < viewport;
            section.scrollIntoView({ block: 'start', behavior: near && !reducedMotion() ? 'smooth' : 'auto' });
        }
    }

    // The strip, URL and announcement change at once; the panels move once the incoming topic's
    // content is ready (it is normally prefetched), or after 400 ms with its loading line, so the
    // reader sees the lesson arrive rather than a placeholder. A newer choice supersedes an older one.
    let showToken = 0;
    const WAIT_FOR_CONTENT = 400;
    function show(id, { push = false, animated = true, focus = true, reveal = true } = {}) {
        if (!SEQUENCE.includes(id)) id = INTRO;
        if (id === current) return Promise.resolve(panels.get(id));
        const direction = SEQUENCE.indexOf(id) > SEQUENCE.indexOf(current) ? 1 : -1;
        const outgoing = panels.get(current);
        const incoming = panelFor(id);
        current = id;
        const token = ++showToken;
        if (push && history && history.pushState) history.pushState({ learn: id }, '', urlFor(location.href, id));
        updateControls();
        announcer.textContent = 'Showing ' + describe(id) + '.';

        const move = function () {
            if (token !== showToken) return;
            if (reveal) revealTop();
            attach(incoming);
            if (animated) animate(incoming, outgoing, direction);
            else {
                settleLeaving(incoming);
                if (outgoing && outgoing !== incoming) detach(outgoing);
            }
        };
        const moved = animated && incoming.ready && !incoming.loaded
            ? Promise.race([incoming.ready, new Promise(function (resolve) { setTimeout(resolve, WAIT_FOR_CONTENT); })]).then(move)
            : Promise.resolve(move());

        const settle = Promise.all([moved, incoming.ready]).then(function () { return incoming; });
        if (focus) {
            settle.then(function () {
                if (current !== id || !incoming.isConnected) return;
                const target = id === INTRO ? intro : incoming.querySelector('.lesson__header h3') || incoming;
                if (!target.hasAttribute('tabindex')) target.tabIndex = -1;
                target.focus({ preventScroll: true });
            });
        }
        return settle;
    }

    // Links and arrows. Modified clicks (new tab, new window) keep their native behaviour.
    section.addEventListener('click', function (event) {
        const link = event.target.closest('[data-learn-go]');
        const step = event.target.closest('[data-learn-step]');
        if (link) {
            if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            show(link.dataset.learnGo, { push: true });
        } else if (step) {
            const target = neighbour(current, step.dataset.learnStep === 'next' ? 1 : -1);
            if (target) show(target, { push: true, focus: false });
        }
    });

    // Left and right arrows move along the strip.
    strip.addEventListener('keydown', function (event) {
        const index = stripLinks.indexOf(event.target);
        if (index < 0 || (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft')) return;
        const target = stripLinks[index + (event.key === 'ArrowRight' ? 1 : -1)];
        if (!target) return;
        event.preventDefault();
        target.focus();
    });

    // Touch swipe, on the section heading and the introduction only: never inside a topic, where
    // it would fight sliders, wide tables and vertical reading. touch-action: pan-y (CSS) keeps
    // vertical scrolling native.
    let swipe = null;
    [section.querySelector('[data-learn-head]'), intro].filter(Boolean).forEach(function (area) {
        area.addEventListener('pointerdown', function (event) {
            if (event.pointerType !== 'touch' || event.target.closest('input, select, textarea')) return;
            swipe = { x: event.clientX, y: event.clientY, time: Date.now() };
        });
        area.addEventListener('pointerup', function (event) {
            if (!swipe || event.pointerType !== 'touch') return;
            const dx = event.clientX - swipe.x;
            const dy = event.clientY - swipe.y;
            const quick = Date.now() - swipe.time < 700;
            swipe = null;
            if (!quick || Math.abs(dx) < 56 || Math.abs(dx) < 2 * Math.abs(dy)) return;
            const target = neighbour(current, dx < 0 ? 1 : -1);
            if (target) show(target, { push: true, focus: false });
        });
        area.addEventListener('pointercancel', function () { swipe = null; });
    });

    if (typeof window !== 'undefined') {
        window.addEventListener('popstate', function () { show(panelFromSearch(location.search), { focus: false }); });
        window.addEventListener('resize', placeIndicator);
    }

    // Prefetch the topics and KaTeX once the page has loaded and the section is on screen, so they
    // never compete with the dashboard's own requests.
    function prefetchWhenSeen() {
        if (typeof IntersectionObserver !== 'function') return;
        const observer = new IntersectionObserver(function (entries) {
            if (!entries.some(function (entry) { return entry.isIntersecting; })) return;
            observer.disconnect();
            // Every topic page is fetched (small); the panel next to the current one is also built
            // and typeset while idle, so opening it only moves the panels.
            TOPICS.forEach(function (topic) { fetchPage(topic).catch(function () {}); });
            loadKatex({ doc: doc }).catch(function () {});
            const next = neighbour(current, 1);
            if (next && next !== INTRO) panelFor(next);
        });
        observer.observe(section);
    }
    if (doc.readyState === 'complete') prefetchWhenSeen();
    else if (doc.defaultView) doc.defaultView.addEventListener('load', prefetchWhenSeen, { once: true });

    // Opening /markets/?topic=<id>: show the topic at once, then go to the section, or to the
    // in-topic anchor the URL names (/markets/?topic=regression#mathematics).
    const initial = panelFromSearch(location && location.search);
    updateControls();
    if (initial !== INTRO) {
        show(initial, { animated: false, focus: false, reveal: false }).then(function (panel) {
            const hash = location.hash ? decodeURIComponent(location.hash.slice(1)) : '';
            const anchor = hash && panel.querySelector('[id="' + hash.replace(/"/g, '') + '"]');
            if (anchor) revealNow(anchor);
            const target = anchor || section;
            if (typeof target.scrollIntoView === 'function') target.scrollIntoView({ block: 'start' });
        });
    }
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(placeIndicator);

    return { show: show, current: function () { return current; } };
}
