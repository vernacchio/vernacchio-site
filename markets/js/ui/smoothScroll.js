// Smooth scrolling for in-page links (DECISIONS.md D-033). A link marked data-smooth-scroll
// glides to its target instead of jumping, then behaves as the native anchor would have: the URL
// gains the hash (one history entry, so Back returns to where the reader was) and focus moves to
// the target's heading so keyboard and screen-reader users continue from there.
//
// Native behaviour is kept wherever it is the better one: modified clicks (new tab, new window),
// non-primary buttons, prefers-reduced-motion (a direct jump), and a missing target. CSS
// scroll-behavior is deliberately not used: it would also make every scripted jump on the page
// smooth, including the Learn section's own instant scrolls.

const MIN_MS = 500;
const MAX_MS = 800;

// Duration grows with distance: a short hop takes 500 ms, a long journey at most 800 ms.
export function scrollDuration(distance) {
    const d = Math.abs(Number(distance) || 0);
    return Math.round(Math.min(MAX_MS, Math.max(MIN_MS, 450 + d * 0.12)));
}

// Gentle start and finish, so neither end of the movement feels abrupt.
export function easeInOutCubic(t) {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

// Where the page must scroll to so the target sits where a native jump would put it: below the
// fixed header, honouring the target's scroll-margin-top, and never beyond the end of the page.
export function targetScrollTop(target, win) {
    const doc = win.document;
    const style = win.getComputedStyle ? win.getComputedStyle(target) : null;
    const margin = style ? parseFloat(style.scrollMarginTop) || 0 : 0;
    const top = target.getBoundingClientRect().top + win.scrollY - margin;
    const root = doc.scrollingElement || doc.documentElement;
    const max = Math.max(0, root.scrollHeight - win.innerHeight);
    return Math.round(Math.min(max, Math.max(0, top)));
}

export function prefersReducedMotion(win) {
    return Boolean(win.matchMedia && win.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

// Whether a click should be left to the browser.
export function isPlainClick(event) {
    return !(event.defaultPrevented || event.button !== 0
        || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey);
}

// Animate the window to `to`. Any input from the reader (wheel, touch, keys) stops the glide at
// once, so the page never fights them. Resolves true if the glide finished, false if stopped.
export function glideTo(win, to, { duration, now = function () { return win.performance.now(); } } = {}) {
    const from = win.scrollY;
    const distance = to - from;
    const ms = duration == null ? scrollDuration(distance) : duration;
    const events = ['wheel', 'touchstart', 'keydown', 'mousedown'];
    return new Promise(function (resolve) {
        if (!distance || ms <= 0) {
            win.scrollTo(0, to);
            resolve(true);
            return;
        }
        let stopped = false;
        let listening = false;
        const stop = function () { stopped = true; };
        const finish = function (done) {
            if (listening) events.forEach(function (name) { win.removeEventListener(name, stop); });
            resolve(done);
        };
        const start = now();
        const step = function () {
            // Listen from the first frame, not at once: a link activated with Enter is clicked
            // while that keydown is still on its way up to the window, and must not stop itself.
            if (!listening) {
                listening = true;
                events.forEach(function (name) { win.addEventListener(name, stop, { passive: true }); });
            }
            if (stopped) { finish(false); return; }
            const t = Math.min(1, (now() - start) / ms);
            win.scrollTo(0, Math.round(from + distance * easeInOutCubic(t)));
            if (t < 1) win.requestAnimationFrame(step);
            else finish(true);
        };
        win.requestAnimationFrame(step);
    });
}

// Give the target's heading (or the target) focus without scrolling, as a reading position.
function focusTarget(target) {
    const heading = target.matches('h1, h2, h3, h4, h5, h6')
        ? target
        : target.querySelector('h1, h2, h3, h4, h5, h6') || target;
    if (!heading.hasAttribute('tabindex')) heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
}

export function setupSmoothScroll(doc = document, { win = doc.defaultView } = {}) {
    if (!win) return;
    doc.addEventListener('click', function (event) {
        const link = event.target.closest && event.target.closest('a[data-smooth-scroll]');
        if (!link || !isPlainClick(event)) return;
        const hash = link.getAttribute('href') || '';
        if (hash.charAt(0) !== '#' || hash.length < 2) return;
        const target = doc.getElementById(decodeURIComponent(hash.slice(1)));
        if (!target || prefersReducedMotion(win)) return; // the browser's own jump

        event.preventDefault();
        if (win.location.hash !== hash && win.history && win.history.pushState) {
            const url = new URL(win.location.href);
            url.hash = hash;
            win.history.pushState(null, '', url.href);
        }
        glideTo(win, targetScrollTop(target, win)).then(function (done) {
            if (!done) return; // the reader took over: leave the page and focus where they are
            // Content above may have changed height during the glide (late-loading frames).
            const settled = targetScrollTop(target, win);
            if (Math.abs(settled - win.scrollY) > 1) win.scrollTo(0, settled);
            focusTarget(target);
        });
    });
}
