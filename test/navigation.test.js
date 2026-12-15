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

// The modernised header (D-034): a drawn menu icon instead of Font Awesome, a menu sheet that is
// hidden from the keyboard when closed, and a menu that closes on Escape or on choosing a link.
describe('site header menu', () => {
    it.each([...PAGES, 'articles/article_design.html'])('%s draws its own menu icon and loads no icon font', (path) => {
        const html = readProjectFile(path);
        const doc = new DOMParser().parseFromString(html, 'text/html');
        const toggle = doc.querySelector('#mobile-menu');
        expect(toggle).not.toBeNull();
        expect(toggle.getAttribute('aria-expanded')).toBe('false');
        expect(toggle.querySelector('.navbar__toggle-icon[aria-hidden="true"]')).not.toBeNull();
        expect(toggle.textContent.trim()).toBe('');
        expect(html).not.toMatch(/fontawesome|fa-bars/);
    });

    it('hides the closed mobile menu from view and from the keyboard', () => {
        const css = readProjectFile('css/styles.css');
        const mobile = css.slice(css.indexOf('@media screen and (max-width: 968px)'));
        expect(mobile).toMatch(/\.navbar__menu \{[^}]*visibility: hidden;/);
        expect(mobile).toMatch(/\.navbar__menu\.active \{[^}]*visibility: visible;/);
        expect(css).toMatch(/\.navbar__toggle\.is-active \.navbar__toggle-icon::before \{\s*transform: rotate\(45deg\)/);
        expect(css).toMatch(/prefers-reduced-motion: reduce\)\s*\{\s*\.navbar__links,/);
    });

    it('opens and closes the menu with the toggle, a chosen link and Escape', () => {
        document.body.innerHTML = '<button id="mobile-menu" aria-expanded="false"></button>'
            + '<ul class="navbar__menu"><li><a href="#x" class="navbar__links">Home</a></li></ul>';
        // script.js is a classic script; run it in this document.
        new Function(readProjectFile('script.js'))();
        const toggle = document.getElementById('mobile-menu');
        const menu = document.querySelector('.navbar__menu');
        toggle.click();
        expect(menu.classList.contains('active')).toBe(true);
        expect(toggle.getAttribute('aria-expanded')).toBe('true');
        expect(toggle.classList.contains('is-active')).toBe(true);
        menu.querySelector('a').click();
        expect(menu.classList.contains('active')).toBe(false);
        toggle.click();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        expect(menu.classList.contains('active')).toBe(false);
        expect(toggle.getAttribute('aria-expanded')).toBe('false');
        expect(document.activeElement).toBe(toggle);
        // Wiring twice (an article page calling it again) adds no second handler.
        window.wireMobileMenu(toggle, menu);
        toggle.click();
        expect(menu.classList.contains('active')).toBe(true);
    });
});
