import { execSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { readProjectFile } from './fixtures.js';

// The site header looks the same on every page: the current section is marked only by
// aria-current="page", never by a persistent visual state, and the desktop menu sits in its
// own centred column so its position does not depend on what else is in the header.
const PAGES = execSync('git ls-files "*.html"', { cwd: join(dirname(fileURLToPath(import.meta.url)), '..') }).toString().trim().split('\n')
    .filter((path) => readProjectFile(path).includes('navbar__links'));
const STYLESHEETS = ['css/styles.css', 'css/article_styles.css', 'markets/markets.css', 'markets/econometrics/econometrics.css'];

describe('site navigation', () => {
    it('covers the pages with a header', () => {
        expect(PAGES).toEqual(expect.arrayContaining(['index.html', 'articles/article_design.html', 'markets/index.html', 'contact/index.html']));
    });

    it.each(PAGES)('%s gives no menu link a selected-state class', (path) => {
        const doc = new DOMParser().parseFromString(readProjectFile(path), 'text/html');
        const links = [...doc.querySelectorAll('.navbar__menu .navbar__links')];
        expect(links.map((a) => a.textContent.trim())).toEqual(['Home', 'Articles', 'Markets', 'Feedback']);
        links.forEach((a) => expect(a.className.trim()).toBe('navbar__links'));
        expect(links.filter((a) => a.hasAttribute('aria-current')).length).toBeLessThanOrEqual(1);
    });

    it.each(STYLESHEETS)('%s styles no active or current menu link', (path) => {
        const css = readProjectFile(path);
        expect(css).not.toMatch(/\.navbar__links(\.active|\[aria-current)/);
    });

    it('keeps hover and keyboard-focus states', () => {
        const css = readProjectFile('css/styles.css');
        expect(css).toMatch(/\.navbar__links:hover\s*\{/);
        expect(css).toMatch(/\.navbar__links:focus-visible\s*\{[^}]*outline:\s*2px solid/);
    });

    it('centres the desktop menu in its own grid column', () => {
        const css = readProjectFile('css/styles.css');
        expect(css).toMatch(/min-width:\s*969px\)\s*\{\s*\.navbar__container\s*\{\s*display:\s*grid;\s*grid-template-columns:\s*1fr auto 1fr;/);
    });
});
