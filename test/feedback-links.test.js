import { describe, expect, it } from 'vitest';
import { readProjectFile } from './fixtures.js';

// Feedback is reachable from the navigation (including the mobile menu) and the
// footer of every page, with a prompt on the Dashboard and Analysis pages.
const parse = (path) => new DOMParser().parseFromString(readProjectFile(path), 'text/html');
const PAGES = ['index.html', 'markets/index.html', 'markets/analysis/index.html', 'markets/econometrics/index.html', 'markets/econometrics/regression/index.html', 'markets/econometrics/fx-regression/index.html', 'markets/econometrics/rolling-correlation/index.html', 'markets/econometrics/stationarity/index.html', 'contact/index.html'];

describe('feedback links', () => {
    it.each([...PAGES, 'articles/article_design.html'])('%s has Feedback in the navigation menu', (path) => {
        const link = [...parse(path).querySelectorAll('.navbar__menu a')].find((a) => a.textContent.trim() === 'Feedback');
        expect(link?.getAttribute('href')).toBe('/contact/');
    });

    it.each(PAGES)('%s has Feedback in the footer', (path) => {
        const link = [...parse(path).querySelectorAll('footer a')].find((a) => a.textContent.trim() === 'Feedback');
        expect(link?.getAttribute('href')).toBe('/contact/');
    });

    it('article pages add the site footer with Feedback', () => {
        const script = readProjectFile('articles/article_design.js');
        expect(script).toContain("footer.className = 'site-footer'");
        expect(script).toContain('<a href="/contact/">Feedback</a>');
    });

    it.each(['markets/index.html', 'markets/analysis/index.html'])('%s prompts for feedback', (path) => {
        const prompt = parse(path).querySelector('.markets__feedback a');
        expect(prompt.getAttribute('href')).toBe('/contact/');
    });

    it('marks Feedback as the current page on the contact page', () => {
        const link = parse('contact/index.html').querySelector('.navbar__menu a[href="/contact/"]');
        expect(link.getAttribute('aria-current')).toBe('page');
    });
});
