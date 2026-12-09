import { beforeEach, describe, expect, it } from 'vitest';
import { setupPortfolioPicks } from '../markets/js/ui/portfolioPicks.js';
import { readProjectFile } from './fixtures.js';

// ROADMAP.md Part B, W-08: a skeleton only, with no picks, prices or performance.
const PAGE = readProjectFile('markets/index.html');

function load() {
    document.documentElement.innerHTML = new DOMParser().parseFromString(PAGE, 'text/html').documentElement.innerHTML;
    return {
        trigger: document.querySelector('[data-portfolio-open]'),
        dialog: document.querySelector('[data-portfolio-dialog]'),
        close: document.querySelector('[data-portfolio-close]')
    };
}

describe("Theo's Portfolio Picks placeholder", () => {
    let page;
    beforeEach(() => {
        page = load();
        setupPortfolioPicks(document);
    });

    it('shows a sidebar entry and a closed dialog', () => {
        expect(document.querySelector('.portfolio-picks').textContent).toMatch(/Theo’s Portfolio Picks/);
        expect(page.dialog.open).toBe(false);
    });

    it('opens on click and closes again, returning focus to the trigger', () => {
        page.trigger.click();
        expect(page.dialog.open).toBe(true);
        expect(page.dialog.textContent).toMatch(/still being selected/);
        expect(page.dialog.textContent).toMatch(/Future updates will appear here/);
        page.close.click();
        expect(page.dialog.open).toBe(false);
        // jsdom does not fire the dialog "close" event, so dispatch it as a browser would.
        page.dialog.dispatchEvent(new Event('close'));
        expect(document.activeElement).toBe(page.trigger);
    });

    it('contains no figures: no prices, returns or tickers are invented', () => {
        const text = page.dialog.textContent + document.querySelector('.portfolio-picks').textContent;
        expect(text).not.toMatch(/\d/);
        expect(document.querySelector('[data-pick-current-price], [data-featured-pick-select]')).toBeNull();
    });

    it('no longer loads the old static stock-pick scripts', () => {
        expect(PAGE).not.toMatch(/stock-picks(-data)?\.js/);
    });
});
