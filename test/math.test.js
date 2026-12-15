import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import katex from 'katex';
import { describe, expect, it } from 'vitest';
import { expressionsIn, katexOptions, MACROS, mathElement, renderMath, texNumber, texText } from '../markets/js/ui/math.js';
import { readProjectFile } from './fixtures.js';
import { readableText } from './math-text.js';

// The site-wide mathematical notation system (DECISIONS.md D-026; CLAUDE.md §6B).

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(ROOT, path));

// Every published HTML page (tracked by Git, outside the development folders).
const PAGES = execSync('git ls-files "*.html"', { cwd: ROOT }).toString().trim().split('\n')
    .filter((path) => !/^(test|node_modules)\//.test(path));

// HTML text with entities decoded, as the browser would give it to the renderer.
function pageText(path) {
    return new DOMParser().parseFromString(readProjectFile(path), 'text/html').body.textContent;
}

function compileStrict(source, display) {
    return katex.renderToString(source, katexOptions(display, true));
}

describe('the self-hosted KaTeX copy', () => {
    it('is byte-for-byte the pinned npm release, with its licence', () => {
        const pinned = JSON.parse(read('package.json')).devDependencies.katex;
        expect(pinned).toMatch(/^\d+\.\d+\.\d+$/);
        expect(katex.version).toBe(pinned);
        expect(read('lib/katex/katex.min.js').equals(read('node_modules/katex/dist/katex.min.js'))).toBe(true);
        expect(read('lib/katex/katex.min.css').equals(read('node_modules/katex/dist/katex.min.css'))).toBe(true);
        expect(read('lib/katex/LICENSE').toString()).toMatch(/MIT License/);
        expect(read('lib/katex/README.md').toString()).toContain('KaTeX ' + pinned);
        ['Main-Regular', 'Math-Italic', 'Size1-Regular', 'AMS-Regular'].forEach((font) => {
            expect(read('lib/katex/fonts/KaTeX_' + font + '.woff2').length).toBeGreaterThan(1000);
        });
    });

    it('is published: GitHub Pages does not exclude lib/', () => {
        const excluded = readProjectFile('_config.yml').split('\n').filter((line) => /^\s+- /.test(line)).map((line) => line.trim().slice(2));
        expect(excluded).not.toContain('lib');
    });
});

describe('mathematics on every page', () => {
    it('finds the pages that carry mathematics', () => {
        const withMath = PAGES.filter((path) => expressionsIn(pageText(path)).length);
        expect(withMath).toContain('markets/analysis/index.html');
    });

    it.each(PAGES)('%s: every expression compiles in strict mode, and the page loads KaTeX if it has any', (path) => {
        const expressions = expressionsIn(pageText(path));
        expressions.forEach(({ source, display }) => {
            expect(() => compileStrict(source, display), source).not.toThrow();
        });
        if (expressions.length) {
            const html = readProjectFile(path);
            expect(html).toContain('<link rel="stylesheet" href="/lib/katex/katex.min.css" />');
            const script = html.indexOf('<script defer src="/lib/katex/katex.min.js"></script>');
            expect(script).toBeGreaterThan(-1);
            // Classic defer scripts and modules run in document order: KaTeX must come first.
            const module = html.indexOf('<script type="module"');
            expect(module === -1 || script < module).toBe(true);
        }
    });

    it('leaves no raw LaTeX and no rendering errors on the Analysis page once typeset', () => {
        const page = new DOMParser().parseFromString(readProjectFile('markets/analysis/index.html'), 'text/html');
        const count = renderMath(page.body);
        expect(count).toBeGreaterThan(150);
        expect(page.querySelectorAll('.katex-error')).toHaveLength(0);
        // Only the rendered MathML annotations may contain LaTeX source.
        page.querySelectorAll('annotation').forEach((node) => node.remove());
        expect(page.body.textContent).not.toMatch(/\\\(|\\\)|\\\[|\\\]/);
        expect(page.body.textContent).not.toMatch(/\\(hat|beta|frac|sqrt|bar)\b/);
    });

    it('keeps plain-text approximations out of the Analysis notes (no Unicode stand-ins for formulas)', () => {
        const page = new DOMParser().parseFromString(readProjectFile('markets/analysis/index.html'), 'text/html');
        page.querySelectorAll('code').forEach((node) => node.remove());
        const text = page.querySelector('.analysis__learn').textContent;
        // Outside \( \) and \[ \], no hats, bars, Greek estimates, sums, roots or squared symbols.
        const outside = text.replace(/\\\([\s\S]+?\\\)|\\\[[\s\S]+?\\\]/g, ' ');
        expect(outside).not.toMatch(/[ΣΔβαερσ√²ŷ]|x̄|ȳ/);
        expect(readProjectFile('markets/analysis/index.html')).not.toMatch(/<sub>|<sup>/);
    });
});

describe('renderMath', () => {
    const fragment = (html) => {
        const container = document.createElement('div');
        container.innerHTML = html;
        return container;
    };

    it('typesets inline and display mathematics, with MathML for screen readers and the HTML hidden from them', () => {
        const container = fragment('<p>The slope \\(\\hat{\\beta}_1\\) and</p><div>\\[ Y_t = \\alpha + \\beta X_t + \\varepsilon_t \\]</div>');
        expect(renderMath(container)).toBe(2);
        const [inline, display] = container.querySelectorAll('.math');
        expect(inline.className).toBe('math');
        expect(inline.tagName).toBe('SPAN');
        expect(display.className).toBe('math math--display');
        expect(display.querySelector('.katex-display')).not.toBeNull();
        expect(inline.querySelector('.katex-mathml math')).not.toBeNull();
        expect(inline.querySelector('.katex-html').getAttribute('aria-hidden')).toBe('true');
        expect(inline.querySelector('annotation[encoding="application/x-tex"]').textContent).toBe('\\hat{\\beta}_1');
        expect(readableText(container)).toBe('The slope \\hat{\\beta}_1 andY_t = \\alpha + \\beta X_t + \\varepsilon_t');
    });

    it('handles characters that HTML escapes, leaves code alone, and is safe to run twice', () => {
        const container = fragment('<p>\\(p &lt; 0.001\\), then <code>=T.DIST.2T(\\(x\\))</code></p>');
        expect(renderMath(container)).toBe(1);
        expect(container.querySelector('annotation').textContent).toBe('p < 0.001');
        expect(container.querySelector('code').textContent).toBe('=T.DIST.2T(\\(x\\))');
        expect(renderMath(container)).toBe(0);
        expect(container.querySelectorAll('.math')).toHaveLength(1);
    });

    it('keeps inline maths together with an opening bracket before it and punctuation after it', () => {
        const container = fragment('<p>a number, \\(r\\), between (\\(N\\)) and \\(x\\)’s change; \\(y\\) alone</p>');
        expect(renderMath(container)).toBe(4);
        const groups = [...container.querySelectorAll('.math-group')].map((group) => readableText(group));
        expect(groups).toEqual(['r,', '(N)', 'x’s']);
        expect(readableText(container)).toBe('a number, r, between (N) and x’s change; y alone');
    });

    it('shows a malformed expression as its source instead of breaking the page', () => {
        const container = fragment('<p>\\(\\frac{1}{\\)</p>');
        renderMath(container);
        expect(container.querySelector('.katex-error')).not.toBeNull();
    });

    it('falls back to the source, quietly, if KaTeX failed to load', () => {
        const saved = globalThis.katex;
        delete globalThis.katex;
        try {
            const element = mathElement('\\beta');
            expect(element.classList.contains('math--unrendered')).toBe(true);
            expect(element.textContent).toBe('\\beta');
        } finally {
            globalThis.katex = saved;
        }
    });

    it('writes numbers and text safely for LaTeX', () => {
        expect(texNumber('−0.042')).toBe('-0.042');
        expect(texText('USD/JPY 5% & co_1')).toBe('USD/JPY 5\\% \\& co\\_1');
        expect(() => compileStrict('\\text{' + texText('a_b % # & {x} ~ ^') + '}', false)).not.toThrow();
    });
});

describe('notation the curriculum will need (CLAUDE.md §6B)', () => {
    // Econometrics on the Trading Floor, Phases 1 to 3 (ROADMAP.md Part A, M8): each must
    // compile in strict mode with the site macros.
    const NEEDED = {
        'OLS estimator': '\\hat{\\beta}_1 = \\frac{\\sum_{i=1}^{n}(x_i-\\bar{x})(y_i-\\bar{y})}{\\sum_{i=1}^{n}(x_i-\\bar{x})^2}',
        'sub- and superscripts': 'R^2,\\quad \\sigma^2,\\quad \\beta_t,\\quad X_{t-1}',
        'Greek letters': '\\alpha,\\ \\beta,\\ \\epsilon,\\ \\varepsilon,\\ \\rho,\\ \\sigma,\\ \\phi,\\ \\theta,\\ \\lambda,\\ \\Delta,\\ \\Sigma',
        'partial derivative': '\\frac{\\partial V}{\\partial \\sigma} \\quad \\frac{\\partial^2 V}{\\partial S^2}',
        'integral': '\\int_{-\\infty}^{\\infty} f(x)\\,dx = 1',
        'matrices and vectors': '\\mathbf{y} = \\mathbf{X}\\boldsymbol{\\beta} + \\boldsymbol{\\varepsilon},\\quad \\hat{\\boldsymbol{\\beta}} = (\\mathbf{X}^{\\top}\\mathbf{X})^{-1}\\mathbf{X}^{\\top}\\mathbf{y}',
        'matrix layout': '\\begin{pmatrix} \\phi_{11} & \\phi_{12} \\\\ \\phi_{21} & \\phi_{22} \\end{pmatrix}\\begin{bmatrix} y_{1,t-1} \\\\ y_{2,t-1} \\end{bmatrix}',
        'expectation and variance': '\\E[\\varepsilon_t \\mid x_t] = 0,\\quad \\Var(\\hat{\\beta}) = \\frac{\\sigma^2}{S_{xx}},\\quad \\Cov(x, y)',
        'conditional probability': 'P(A \\mid B) = \\frac{P(B \\mid A)\\,P(A)}{P(B)}',
        'time-series operators': '\\Delta y_t = (1 - L)\\,y_t,\\quad \\phi(L)\\,y_t = \\theta(L)\\,\\varepsilon_t',
        'GARCH': '\\sigma_t^2 = \\omega + \\alpha\\,\\varepsilon_{t-1}^2 + \\beta\\,\\sigma_{t-1}^2',
        'distributions': '\\varepsilon_t \\iid \\mathcal{N}(0, \\sigma^2),\\quad \\hat{\\beta} \\sim t_{N-2}',
        'hypotheses': 'H_0\\colon \\rho = 1 \\quad \\text{against} \\quad H_1\\colon |\\rho| < 1',
        'aligned derivation': '\\begin{aligned} \\RSS &= \\sum_t e_t^2 \\\\ R^2 &= 1 - \\RSS/\\TSS \\end{aligned}',
        'cases': 'I_t = \\begin{cases} 1 & \\text{if event} \\\\ 0 & \\text{otherwise} \\end{cases}'
    };
    it.each(Object.entries(NEEDED))('%s', (name, source) => {
        expect(() => compileStrict(source, true)).not.toThrow();
    });

    it('defines the shared macros once', () => {
        expect(Object.keys(MACROS)).toEqual(expect.arrayContaining(['\\E', '\\Var', '\\Cov', '\\SE', '\\RSS', '\\TSS']));
    });
});
