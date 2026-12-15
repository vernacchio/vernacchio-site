// Count-up: a figure counts from zero to its value once, formatted at every frame by the caller's
// formatter, so units, decimals, signs and separators are those of the final figure, and the last
// frame writes exactly format(value).
//
// The element's final width is reserved while it counts, so nothing around it moves. A new value
// arriving mid-count redirects the count to it without restarting. Nothing animates when the
// reader asks for reduced motion, the page is hidden or animation frames are unavailable.
// The visible text is decoration only: callers keep the final value in an accessible label.

const DURATION = 700;
const counts = new WeakMap();

function easeOutCubic(p) {
    return 1 - Math.pow(1 - p, 3);
}

function prefersReducedMotion(win) {
    return Boolean(win && typeof win.matchMedia === 'function' && win.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

export function canCount(win = globalThis.window) {
    return Boolean(win && typeof win.requestAnimationFrame === 'function')
        && !prefersReducedMotion(win)
        && !(win.document && win.document.hidden);
}

export function isCounting(element) {
    return counts.has(element);
}

// Starts a count, or redirects one in progress to the new value. Returns a promise for the end.
export function countUp(element, value, format, { win = globalThis.window, duration = DURATION } = {}) {
    const running = counts.get(element);
    if (running) {
        running.value = value;
        running.format = format;
        reserve(element, format(value));
        return running.done;
    }
    if (typeof value !== 'number' || !Number.isFinite(value) || !canCount(win)) {
        element.textContent = format(value);
        return Promise.resolve();
    }

    const count = { value: value, format: format, start: null, done: null };
    reserve(element, format(value));
    element.textContent = format(0);
    count.done = new Promise(function (resolve) {
        function frame(time) {
            if (count.start === null) count.start = time;
            const progress = Math.min(1, (time - count.start) / duration);
            if (progress < 1) {
                element.textContent = count.format(count.value * easeOutCubic(progress));
                win.requestAnimationFrame(frame);
                return;
            }
            element.textContent = count.format(count.value);
            element.style.removeProperty('min-width');
            counts.delete(element);
            resolve();
        }
        win.requestAnimationFrame(frame);
    });
    counts.set(element, count);
    return count.done;
}

// Reserves the width of the final text (measured in place) for the length of the count.
function reserve(element, finalText) {
    element.textContent = finalText;
    const width = element.getBoundingClientRect().width;
    if (width > 0) element.style.minWidth = Math.ceil(width) + 'px';
}

// Shows the starting figure (zero, in the final format) at the final width, ready for countUp.
export function holdAtStart(element, value, format) {
    reserve(element, format(value));
    element.textContent = format(0);
}

// Calls start() once the element is at least partly on screen; never, without IntersectionObserver.
export function whenVisible(element, start, { win = globalThis.window, threshold = 0.25 } = {}) {
    if (!win || typeof win.IntersectionObserver !== 'function') return false;
    const observer = new win.IntersectionObserver(function (entries) {
        if (!entries.some(function (entry) { return entry.isIntersecting; })) return;
        observer.disconnect();
        start();
    }, { threshold: threshold });
    observer.observe(element);
    return true;
}
