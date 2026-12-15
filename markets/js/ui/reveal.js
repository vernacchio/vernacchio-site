// Progressive reveal: a page's main sections fade in, once each, as they enter the viewport.
// Reusable for any page: revealOnScroll(sections). Styles: [data-reveal] in econometrics.css.
//
// Content is hidden only after this script has armed it, and only when IntersectionObserver
// exists and the reader has not asked for reduced motion; otherwise nothing changes, so the
// content never depends on the effect. The first section, and any section already on screen or
// above it, is shown at once. Anchor targets are shown at once, so a link lands precisely.

const PENDING = 'pending';
const SHOWN = 'shown';
const installed = new WeakSet();

function prefersReducedMotion(win) {
    return Boolean(win && typeof win.matchMedia === 'function' && win.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

// Shows an element at once, without its transition. Accepts the section or anything inside it.
export function revealNow(element) {
    if (!element || typeof element.closest !== 'function') return;
    const target = element.closest('[data-reveal="' + PENDING + '"]');
    if (!target) return;
    target.style.transition = 'none';
    target.dataset.reveal = SHOWN;
    void target.offsetWidth;
    target.style.removeProperty('transition');
}

function revealAll(doc) {
    doc.querySelectorAll('[data-reveal="' + PENDING + '"]').forEach(revealNow);
}

function targetOf(doc, hash) {
    if (!hash || hash.length < 2) return null;
    let id = hash.slice(1);
    try { id = decodeURIComponent(id); } catch (error) { /* keep the raw id */ }
    return doc.getElementById(id);
}

// Once per document: same-page links, hash changes and printing show their targets at once.
function installGlobalHandlers(doc, win) {
    if (installed.has(win)) return;
    installed.add(win);
    doc.addEventListener('click', function (event) {
        const link = event.target && typeof event.target.closest === 'function' ? event.target.closest('a[href*="#"]') : null;
        if (!link || !link.hash) return;
        if (link.pathname !== win.location.pathname) return;
        revealNow(targetOf(doc, link.hash));
    }, true);
    win.addEventListener('hashchange', function () { revealNow(targetOf(doc, win.location.hash)); });
    win.addEventListener('beforeprint', function () { revealAll(doc); });
}

export function revealOnScroll(elements, {
    win = globalThis.window,
    reducedMotion = function () { return prefersReducedMotion(win); },
    rootMargin = '0px 0px -8% 0px'
} = {}) {
    const sections = Array.from(elements || []).filter(function (element) { return !element.dataset.reveal; });
    if (!sections.length || !win || typeof win.IntersectionObserver !== 'function' || reducedMotion()) return null;
    const doc = sections[0].ownerDocument;
    installGlobalHandlers(doc, win);

    const viewport = win.innerHeight || 0;
    const observer = new win.IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
            if (!entry.isIntersecting) return;
            entry.target.dataset.reveal = SHOWN;
            observer.unobserve(entry.target);
        });
    }, { rootMargin: rootMargin, threshold: 0 });

    sections.forEach(function (section, index) {
        const top = section.getBoundingClientRect().top;
        if (index === 0 || top < viewport * 0.92) {
            section.dataset.reveal = SHOWN;
            return;
        }
        section.dataset.reveal = PENDING;
        observer.observe(section);
    });
    return observer;
}
