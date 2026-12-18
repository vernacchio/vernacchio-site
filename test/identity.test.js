import { execSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { readProjectFile } from './fixtures.js';

// Site identity refinements (DECISIONS.md D-035): one favicon set from an SVG master, the logo's
// hover and focus growth, Sign Up in every page header that has the full menu, and the quieter
// "About the data" note on the Markets page.
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const HTML = execSync('git ls-files "*.html"', { cwd: ROOT }).toString().trim().split('\n');
// Article pages take their head links from articles/article_head.js; every other page declares them.
const STATIC_PAGES = HTML.filter((path) => !path.startsWith('articles/'));
const ICON_LINKS = [
    ['icon', '/favicon.ico'],
    ['icon', '/images/favicon.svg'],
    ['apple-touch-icon', '/images/apple-touch-icon.png'],
    ['manifest', '/site.webmanifest'],
];
const parse = (path) => new DOMParser().parseFromString(readProjectFile(path), 'text/html');

describe('favicon set', () => {
    it.each(STATIC_PAGES)('%s links the same icon set and nothing else', (path) => {
        const links = [...parse(path).querySelectorAll('link[rel="icon"], link[rel="apple-touch-icon"], link[rel="manifest"]')];
        expect(links.map((l) => [l.getAttribute('rel'), l.getAttribute('href')])).toEqual(ICON_LINKS);
        expect(links[0].getAttribute('sizes')).toBe('32x32'); // so browsers prefer the SVG to the ICO
        expect(links[1].getAttribute('type')).toBe('image/svg+xml');
    });

    it('gives the article pages the same set', () => {
        const script = readProjectFile('articles/article_head.js');
        ICON_LINKS.forEach(([rel, href]) => expect(script).toContain(`ensureLink('${rel}', '${href}'`));
        expect(script).not.toMatch(/favicon-\d+\.png/);
    });

    it('has an SVG master that is a single drawn path on the brand beige', () => {
        const svg = readProjectFile('images/favicon.svg');
        expect(svg).toMatch(/viewBox="0 0 512 512"/);
        expect(svg).toMatch(/<rect width="512" height="512" fill="#f3dfc1"\/>/);
        expect(svg.match(/<path /g)).toHaveLength(1);
        expect(svg).not.toMatch(/<text|font-family/); // drawn outlines, not a typeface
    });

    it('ships the raster fallbacks the head and manifest refer to', () => {
        const ico = readFileSync(join(ROOT, 'favicon.ico'));
        expect(ico.readUInt16LE(2)).toBe(1); // icon
        expect([0, 1, 2].map((i) => ico[6 + 16 * i])).toEqual([16, 32, 48]);
        const png = (path) => {
            const bytes = readFileSync(join(ROOT, path));
            expect(bytes.subarray(1, 4).toString()).toBe('PNG');
            return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
        };
        expect(png('images/apple-touch-icon.png')).toEqual([180, 180]);
        const manifest = JSON.parse(readProjectFile('site.webmanifest'));
        manifest.icons.forEach((icon) => {
            const size = Number(icon.sizes.split('x')[0]);
            expect(png(icon.src.slice(1))).toEqual([size, size]);
        });
        [16, 32, 48, 96, 144].forEach((size) => expect(existsSync(join(ROOT, `images/favicon-${size}.png`))).toBe(true));
    });
});

describe('header logo', () => {
    const css = readProjectFile('css/styles.css');

    it('grows slightly on hover (hover devices only) and on keyboard focus, without affecting layout', () => {
        expect(css).toMatch(/@media \(hover: hover\) \{\s*#navbar__logo:hover \{\s*transform: scale\(1\.05\);/);
        expect(css).toMatch(/#navbar__logo:focus-visible \{\s*transform: scale\(1\.05\);/);
        expect(css).toMatch(/#navbar__logo \{[^}]*transform-origin: left center;[^}]*transition: transform 0\.18s/);
    });

    it('does not animate under reduced motion', () => {
        const reduced = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
        expect(reduced.slice(0, reduced.indexOf('transition: none'))).toContain('#navbar__logo');
    });
});

describe('Sign Up in the header', () => {
    it.each(['markets/index.html', 'contact/index.html', 'articles/article_design.html'])('%s links to the sign-up form from the menu and the bar', (path) => {
        const doc = parse(path);
        const mobile = doc.querySelector('.navbar__menu > li.navbar__btn.mobile > a.button');
        const desktop = doc.querySelector('.navbar__container > .navbar__btn.desktop > a.button');
        [mobile, desktop].forEach((a) => {
            expect(a.textContent.trim()).toBe('Sign Up');
            expect(a.getAttribute('href')).toBe('/#signup'); // opens the form on Home (script.js)
        });
    });

    it('opens the form directly on Home', () => {
        expect(parse('index.html').querySelectorAll('.navbar [data-signup-trigger]')).toHaveLength(2);
    });
});

describe('About the data', () => {
    it('keeps its wording', () => {
        const section = parse('markets/index.html').querySelector('.markets__context');
        expect(section.querySelector('h2').textContent).toBe('Sourced, dated and never invented');
        const text = section.querySelector(':scope > p').textContent.replace(/\s+/g, ' ');
        ['freely licensed source', '(FRED)', 'shows the date it was observed', 'displayed by TradingView', 'whose prices are not index levels'].forEach((phrase) => expect(text).toContain(phrase));
        expect(section.querySelector('a').getAttribute('href')).toBe('/markets/analysis/');
    });

    it('is a ruled note, not a filled card', () => {
        const css = readProjectFile('markets/markets.css');
        const rule = css.match(/\.markets__context \{([^}]*)\}/)[1];
        expect(rule).toMatch(/border-top: 1px solid/);
        expect(rule).not.toMatch(/background|border-radius|padding:/);
    });
});
