// Mathematical typesetting for the whole site (DECISIONS.md D-026; the notation convention is
// in the shared CLAUDE.md §6B).
//
// KaTeX is self-hosted in /lib/katex/ and loaded as a classic `defer` script before the page's
// modules, so it is ready when they run. Authors write LaTeX between delimiters, in static HTML
// or in strings built by scripts:
//
//     inline:   \( \hat{\beta} = 0.0617 \)
//     display:  \[ y_t = \alpha + \beta x_t + \varepsilon_t \]
//
// and call renderMath(root) once the content is in the page. Each expression becomes HTML for
// sight (aria-hidden) and MathML for screen readers, with the LaTeX kept as a MathML annotation.
// Rendering is synchronous, so there is no reflow after a typesetting pass.
//
// Rules for the source (see CLAUDE.md §6B): no HTML tags inside an expression; in HTML files,
// write < > & as &lt; &gt; &amp;. A malformed expression is shown in red as its source rather than
// breaking the page, and the test suite compiles every expression in strict mode.

// Shared macros, so the same operator is written the same way everywhere.
export const MACROS = Object.freeze({
    '\\E': '\\mathbb{E}',
    '\\Var': '\\operatorname{Var}',
    '\\Cov': '\\operatorname{Cov}',
    '\\Corr': '\\operatorname{Corr}',
    '\\SE': '\\operatorname{SE}',
    '\\RSS': '\\mathrm{RSS}',
    '\\TSS': '\\mathrm{TSS}',
    '\\ESS': '\\mathrm{ESS}',
    '\\bp': '\\,\\text{bp}',
    '\\iid': '\\overset{\\text{iid}}{\\sim}'
});

export const DELIMITERS = /\\\(([\s\S]+?)\\\)|\\\[([\s\S]+?)\\\]/g;

// Elements whose text is never treated as mathematics.
const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'CODE', 'PRE', 'NOSCRIPT', 'OPTION', 'TITLE']);

function engine() {
    return globalThis.katex || null;
}

export function katexOptions(display, strict) {
    return {
        displayMode: display,
        throwOnError: Boolean(strict),
        strict: strict ? 'error' : 'ignore',
        output: 'htmlAndMathml',
        trust: false,
        // KaTeX can add to the macro table (\gdef), so each expression gets its own copy.
        macros: Object.assign({}, MACROS)
    };
}

// One expression as an element: <span class="math"> or <span class="math math--display">.
// A span either way, so display maths stays valid inside a paragraph.
export function mathElement(source, { display = false, doc = globalThis.document } = {}) {
    const element = doc.createElement('span');
    element.className = display ? 'math math--display' : 'math';
    const katex = engine();
    if (!katex) {
        // KaTeX failed to load: show the source quietly rather than nothing.
        element.classList.add('math--unrendered');
        element.textContent = source.trim();
        return element;
    }
    katex.render(source, element, katexOptions(display, false));
    return element;
}

function insideSkipped(node, root) {
    for (let element = node.parentElement; element; element = element.parentElement) {
        if (SKIP.has(element.tagName) || element.classList.contains('katex') || element.classList.contains('math--unrendered')) return true;
        if (element === root) return false;
    }
    return false;
}

// Replaces every delimited expression in the text below root. Returns how many it rendered.
// Safe to call more than once: rendered output is skipped.
export function renderMath(root) {
    if (!root) return 0;
    const doc = root.ownerDocument || root;
    const filter = doc.defaultView ? doc.defaultView.NodeFilter : globalThis.NodeFilter;
    const walker = doc.createTreeWalker(root, filter.SHOW_TEXT);
    const nodes = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text = node.nodeValue;
        if ((text.indexOf('\\(') >= 0 || text.indexOf('\\[') >= 0) && !insideSkipped(node, root)) nodes.push(node);
    }
    let count = 0;
    nodes.forEach(function (node) {
        const text = node.nodeValue;
        const fragment = doc.createDocumentFragment();
        let last = 0;
        text.replace(DELIMITERS, function (match, inline, display, offset) {
            const element = mathElement(inline !== undefined ? inline : display, { display: inline === undefined, doc: doc });
            count += 1;
            if (inline === undefined) {
                if (offset > last) fragment.appendChild(doc.createTextNode(text.slice(last, offset)));
                fragment.appendChild(element);
                last = offset + match.length;
                return match;
            }
            // Keep inline maths on one line with an opening bracket just before it and the
            // punctuation just after it, so a line never starts with ", between" or ")".
            const before = text.slice(last, offset);
            const opening = before.match(/[(\[“‘]$/);
            const after = text.slice(offset + match.length).match(/^(?:’s|[,.;:!?)\]’”%])+/);
            const plainBefore = opening ? before.slice(0, -1) : before;
            if (plainBefore) fragment.appendChild(doc.createTextNode(plainBefore));
            if (opening || after) {
                const group = doc.createElement('span');
                group.className = 'math-group';
                if (opening) group.appendChild(doc.createTextNode(opening[0]));
                group.appendChild(element);
                if (after) group.appendChild(doc.createTextNode(after[0]));
                fragment.appendChild(group);
            } else {
                fragment.appendChild(element);
            }
            last = offset + match.length + (after ? after[0].length : 0);
            return match;
        });
        if (last === 0) return;
        if (last < text.length) fragment.appendChild(doc.createTextNode(text.slice(last)));
        node.parentNode.replaceChild(fragment, node);
    });
    return count;
}

// Every expression in a piece of text, as [{ source, display }] (for tests and checks).
export function expressionsIn(text) {
    const found = [];
    text.replace(DELIMITERS, function (match, inline, display) {
        found.push({ source: inline !== undefined ? inline : display, display: inline === undefined });
        return match;
    });
    return found;
}

// A number for LaTeX: the typographic minus (U+2212) the site's formatters produce becomes an
// ASCII hyphen, which KaTeX typesets as a minus sign.
export function texNumber(text) {
    return String(text).replace(/−/g, '-');
}

// Text for use inside \text{…}: escapes the characters LaTeX treats specially.
export function texText(text) {
    return String(text).replace(/[\\{}$&#^_%~]/g, function (character) {
        if (character === '\\') return '\\textbackslash{}';
        if (character === '^') return '\\textasciicircum{}';
        if (character === '~') return '\\textasciitilde{}';
        return '\\' + character;
    });
}

// Loads KaTeX on demand, for pages that only sometimes show mathematics (the Markets page loads it
// when an econometrics topic is opened, so the dashboard never waits for it). Pages whose own markup
// contains mathematics keep loading KaTeX statically, as CLAUDE.md §6B requires. Resolves once both
// the stylesheet and the script are ready; resolves at once if KaTeX is already present.
let katexLoading = null;
export function loadKatex({ doc = globalThis.document, base = '/lib/katex/' } = {}) {
    if (engine()) return Promise.resolve(engine());
    if (katexLoading) return katexLoading;
    const load = function (element) {
        return new Promise(function (resolve, reject) {
            element.addEventListener('load', resolve, { once: true });
            element.addEventListener('error', function () { reject(new Error('Could not load ' + (element.src || element.href))); }, { once: true });
            doc.head.appendChild(element);
        });
    };
    const style = doc.createElement('link');
    style.rel = 'stylesheet';
    style.href = base + 'katex.min.css';
    const script = doc.createElement('script');
    script.src = base + 'katex.min.js';
    katexLoading = Promise.all([load(style), load(script)])
        .then(function () { return engine(); })
        .catch(function (error) { katexLoading = null; throw error; });
    return katexLoading;
}
