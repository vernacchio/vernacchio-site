import { afterEach, describe, expect, it } from 'vitest';
import { ols } from '../markets/js/analytics/regression.js';
import { mountLabs, renderJourney, renderPager, startLearningPage } from '../markets/js/econometrics/page.js';
import { neighbours, SECTION, topicById, TOPICS } from '../markets/js/econometrics/topics.js';
import {
    dataset, decomposedSSR, describeFit, FESTIVAL_DAY, FIRST_GUESS, heightAtMean, ICE_CREAM,
    interceptFromHeight, mountLeastSquaresLab, sumOfSquaredResiduals
} from '../markets/js/econometrics/labs/least-squares.js';
import { readProjectFile } from './fixtures.js';
import { readableText } from './math-text.js';

// Econometrics on the Trading Floor (ROADMAP.md M8, DECISIONS.md D-027): the topic registry,
// the shared page shell, the Topic 1 experiment and the Topic 1 page.
const HUB = readProjectFile('markets/econometrics/index.html');
const MARKETS = readProjectFile('markets/index.html');
const TOPIC = readProjectFile('markets/econometrics/regression/index.html');
const REFERENCE = JSON.parse(readProjectFile('test/fixtures/econometrics/teaching-reference.json')).iceCream;

function load(html) {
    document.documentElement.innerHTML = html.replace(/^[\s\S]*?<html[^>]*>/i, '').replace(/<\/html>\s*$/i, '');
    return document;
}

afterEach(() => {
    document.documentElement.innerHTML = '<head></head><body></body>';
});

describe('topic registry', () => {
    it('numbers the topics in order, with unique ids and paths under the section', () => {
        TOPICS.forEach((topic, index) => {
            expect(topic.number).toBe(index + 1);
            expect(topic.path.startsWith(SECTION.path)).toBe(true);
        });
        expect(new Set(TOPICS.map((t) => t.id)).size).toBe(TOPICS.length);
    });

    it('lists only published topics: every registered topic has a page', () => {
        TOPICS.forEach((topic) => {
            const page = readProjectFile(topic.path.replace(/^\//, '') + 'index.html');
            expect(page).toContain('data-topic="' + topic.id + '"');
        });
    });

    it('matches the topic list in the Markets page, in the same order, with the same titles and questions', () => {
        const doc = load(MARKETS);
        const items = [...doc.querySelectorAll('[data-hub-topics] li')];
        expect(items).toHaveLength(TOPICS.length);
        items.forEach((item, index) => {
            expect(item.querySelector('a').getAttribute('href')).toBe(TOPICS[index].path);
            expect(item.querySelector('.hub__title').textContent.trim()).toBe(TOPICS[index].title);
            expect(item.querySelector('.hub__question').textContent.trim()).toBe(TOPICS[index].question);
        });
    });

    it('finds neighbours, with none outside the list', () => {
        expect(topicById('regression').number).toBe(1);
        expect(topicById('nope')).toBeNull();
        expect(neighbours('regression').previous).toBeNull();
        expect(neighbours('nope')).toEqual({ previous: null, next: null });
    });
});

describe('page shell', () => {
    it('renders the journey with the current topic marked', () => {
        const nav = document.createElement('nav');
        renderJourney(nav, 'regression');
        expect(nav.querySelector('.journey__title a').getAttribute('href')).toBe(SECTION.home);
        expect(nav.textContent).toContain('Topic 1 of ' + TOPICS.length);
        const current = nav.querySelectorAll('[aria-current="page"]');
        expect(current).toHaveLength(1);
        expect(current[0].getAttribute('href')).toBe('/markets/econometrics/regression/');
    });

    it('renders the pager with a link back to all topics', () => {
        const nav = document.createElement('nav');
        renderPager(nav, 'regression');
        expect(nav.querySelector('.pager__link--hub').getAttribute('href')).toBe(SECTION.home);
        expect(nav.querySelector('.pager__link--previous')).toBeNull();
        if (TOPICS.length === 1) expect(nav.querySelector('.pager__link--next')).toBeNull();
    });

    it('starts the topic page: journey, pager and every expression typeset', () => {
        const doc = load(TOPIC);
        expect(startLearningPage(doc)).toBe('regression');
        expect(doc.querySelector('[data-journey] .journey__list')).not.toBeNull();
        expect(doc.querySelectorAll('.math').length).toBeGreaterThan(60);
        expect(doc.querySelector('.katex-error')).toBeNull();
        const text = readableText(doc.querySelector('main'));
        expect(text).not.toMatch(/\\\(|\\\[/);
    });

    it('keeps /markets/econometrics/ as a short forwarding page, without the old hub content', () => {
        const doc = load(HUB);
        expect(HUB).toContain('<script src="/markets/js/econometrics/entry.js" data-topic=""></script>');
        expect(doc.querySelector('main a[href="/markets/#econometrics"]')).not.toBeNull();
        expect(doc.querySelector('[data-hub-topics]')).toBeNull();
        expect(HUB).not.toContain('How this differs from the Analysis page');
    });

    it('mounts the lab named by data-lab', async () => {
        const doc = load(TOPIC);
        await mountLabs(doc);
        expect(doc.querySelector('[data-lab="least-squares"] [data-lab-slope]')).not.toBeNull();
        expect(doc.querySelector('.lab__fallback')).toBeNull();
    });
});

describe('least-squares experiment: calculations against statsmodels', () => {
    it('uses the same constructed data as the reference', () => {
        expect([...ICE_CREAM.temperature]).toEqual(REFERENCE.temperature);
        expect([...ICE_CREAM.sales]).toEqual(REFERENCE.sales);
        expect({ ...FESTIVAL_DAY }).toEqual(REFERENCE.festival);
    });

    it.each([
        ['without', false, REFERENCE.fit],
        ['with', true, REFERENCE.fitWithFestival]
    ])('fits the line %s the festival day', (_label, withFestival, expected) => {
        const data = dataset(withFestival);
        const model = ols(data.x, data.y);
        for (const key of ['n', 'meanX', 'meanY', 'sxx', 'sxy', 'syy', 'intercept', 'slope', 'rss', 'tss', 'r2']) {
            expect(model[key]).toBeCloseTo(expected[key], 8);
        }
        model.residuals.forEach((value, index) => expect(value).toBeCloseTo(expected.residuals[index], 8));
    });

    it('sums squared residuals for any line', () => {
        REFERENCE.lines.forEach((line) => {
            expect(sumOfSquaredResiduals(REFERENCE.temperature, REFERENCE.sales, line.intercept, line.slope)).toBeCloseTo(line.ssr, 8);
        });
    });

    it('splits the sum exactly into a slope part and a height part', () => {
        const data = dataset(false);
        const model = ols(data.x, data.y);
        REFERENCE.lines.forEach((line) => {
            const height = heightAtMean(model, line.intercept, line.slope);
            const parts = decomposedSSR(model, line.slope, height);
            expect(parts.slopePart + parts.heightPart).toBeCloseTo(line.ssr, 6);
            expect(interceptFromHeight(model, height, line.slope)).toBeCloseTo(line.intercept, 10);
        });
        // The height part vanishes through the point of averages; the slope part is smallest at β̂.
        expect(decomposedSSR(model, model.slope, model.meanY).heightPart).toBe(0);
        expect(decomposedSSR(model, model.slope, model.meanY).slopePart).toBeCloseTo(model.rss, 8);
        expect(decomposedSSR(model, model.slope + 0.1, model.meanY).slopePart).toBeGreaterThan(model.rss);
        expect(decomposedSSR(model, 0, model.meanY).slopePart).toBeCloseTo(model.tss, 8);
    });

    it('describes a line against the minimum', () => {
        const data = dataset(false);
        const model = ols(data.x, data.y);
        const best = describeFit(model, { intercept: model.intercept, slope: model.slope }, data.x, data.y);
        expect(best.ratio).toBeCloseTo(1, 10);
        expect(best.share).toBeCloseTo(REFERENCE.fit.r2, 10);
        expect(best.text).toContain('least-squares line');
        const guess = describeFit(model, FIRST_GUESS, data.x, data.y);
        expect(guess.ssr).toBeCloseTo(REFERENCE.lines[0].ssr, 8);
        expect(guess.ratio).toBeGreaterThan(1);
    });
});

describe('least-squares experiment: behaviour', () => {
    function mount() {
        const container = document.createElement('div');
        document.body.appendChild(container);
        mountLeastSquaresLab(container);
        return container;
    }
    const meterWidth = (lab) => Number.parseFloat(lab.querySelector('.lab__meter-fill').style.width);
    const minimumLeft = (lab) => Number.parseFloat(lab.querySelector('.lab__meter-minimum').style.left);

    it('labels the data as constructed and starts from the first guess', () => {
        const lab = mount();
        expect(lab.querySelector('.lab__title').textContent).toContain('constructed data for illustration');
        expect(Number(lab.querySelector('[data-lab-slope]').value)).toBeCloseTo(FIRST_GUESS.slope, 6);
        expect(meterWidth(lab)).toBeGreaterThan(minimumLeft(lab));
        expect(lab.querySelectorAll('.lab__point')).toHaveLength(10 + 1); // ten days, plus the slope dot in the bowl
        expect(lab.querySelectorAll('.lab__square')).toHaveLength(10);
        expect(lab.querySelector('[data-lab-scatter] svg').getAttribute('aria-label')).toContain('constructed');
    });

    it('turns the line about the point of averages when the slope moves', () => {
        const lab = mount();
        const height = Number(lab.querySelector('[data-lab-height]').value);
        const slope = lab.querySelector('[data-lab-slope]');
        slope.value = '8';
        slope.dispatchEvent(new Event('input'));
        expect(Number(lab.querySelector('[data-lab-height]').value)).toBeCloseTo(height, 6);
        expect(readableText(lab.querySelector('[data-lab-equation]'))).toContain('8.00');
    });

    it('reaches the minimum with the fit button and returns with start again', () => {
        const lab = mount();
        lab.querySelector('[data-lab-fit]').click();
        expect(meterWidth(lab)).toBeCloseTo(minimumLeft(lab), 1);
        expect(lab.querySelector('[data-lab-reading]').textContent).toContain('least-squares line');
        expect(lab.querySelector('[data-lab-announcer]').textContent).toContain('least-squares line');
        expect(readableText(lab.querySelector('[data-lab-share]'))).toContain('0.84');
        lab.querySelector('[data-lab-reset]').click();
        expect(Number(lab.querySelector('[data-lab-slope]').value)).toBeCloseTo(FIRST_GUESS.slope, 6);
    });

    it('hides the squares, shows the least-squares line and adds the festival day on request', () => {
        const lab = mount();
        const squares = lab.querySelector('[data-lab-squares]');
        squares.checked = false;
        squares.dispatchEvent(new Event('change'));
        expect(lab.querySelectorAll('.lab__square')).toHaveLength(0);
        const olsBox = lab.querySelector('[data-lab-ols]');
        olsBox.checked = true;
        olsBox.dispatchEvent(new Event('change'));
        expect(lab.querySelectorAll('[data-lab-scatter] .lab__ols')).toHaveLength(1);
        const festival = lab.querySelector('[data-lab-festival]');
        festival.checked = true;
        festival.dispatchEvent(new Event('change'));
        expect(lab.querySelectorAll('.lab__point--festival')).toHaveLength(1);
        expect(lab.querySelector('[data-lab-announcer]').textContent).toContain('3.70');
        expect(readableText(lab.querySelector('[data-lab-share]'))).toContain('0.28');
    });

    it('leaves no raw LaTeX behind', () => {
        const lab = mount();
        expect(lab.textContent).not.toMatch(/\\\(|\\\)/);
    });
});

describe('Topic 1 page', () => {
    it('follows the ten-part structure', () => {
        const doc = load(TOPIC);
        const ids = [...doc.querySelectorAll('.lesson__section')].map((s) => s.id);
        expect(ids).toEqual(['question', 'desk', 'intuition', 'experiment', 'mathematics', 'by-hand', 'reading', 'limits', 'markets', 'further']);
        doc.querySelectorAll('.lesson__contents a').forEach((a) => {
            expect(doc.getElementById(a.getAttribute('href').slice(1))).not.toBeNull();
        });
    });

    it('loads KaTeX and the section stylesheet before the page module', () => {
        expect(TOPIC.indexOf('/lib/katex/katex.min.js')).toBeLessThan(TOPIC.indexOf('/markets/js/econometrics/app.js'));
        expect(TOPIC).toContain('/markets/econometrics/econometrics.css');
        expect(MARKETS).toContain('/markets/econometrics/econometrics.css');
        // The forwarding script runs first, before anything renders.
        expect(TOPIC.indexOf('/markets/js/econometrics/entry.js')).toBeLessThan(TOPIC.indexOf('<title>'));
    });

    it('labels the worked data as constructed', () => {
        const doc = load(TOPIC);
        expect(doc.getElementById('by-hand').textContent).toMatch(/constructed numbers for illustration/);
    });

    it('prints the worked table and figures that the reference gives', () => {
        const doc = load(TOPIC);
        const fit = REFERENCE.fit;
        const number = (text) => Number(text.trim().replace('−', '-').replace('+', ''));
        const rows = [...doc.querySelectorAll('[data-worked-icecream] tbody tr')];
        const body = rows.slice(0, 10);
        body.forEach((row, index) => {
            const cells = [...row.querySelectorAll('td')].map((td) => number(td.textContent));
            const x = fit.meanX + (REFERENCE.temperature[index] - fit.meanX);
            expect(cells[0]).toBe(REFERENCE.temperature[index]);
            expect(cells[1]).toBe(REFERENCE.sales[index]);
            expect(cells[2]).toBeCloseTo(x - fit.meanX, 6);
            expect(cells[3]).toBeCloseTo(REFERENCE.sales[index] - fit.meanY, 6);
            expect(cells[4]).toBeCloseTo((x - fit.meanX) ** 2, 2);
            expect(cells[5]).toBeCloseTo((x - fit.meanX) * (REFERENCE.sales[index] - fit.meanY), 1);
            expect(Math.abs(cells[6] - fit.fitted[index])).toBeLessThanOrEqual(0.05);
            expect(Math.abs(cells[7] - fit.residuals[index])).toBeLessThanOrEqual(0.05);
            expect(Math.abs(cells[8] - fit.residuals[index] ** 2)).toBeLessThanOrEqual(0.05);
        });
        const sums = [...rows[10].querySelectorAll('td')].map((td) => td.textContent.trim());
        expect(Number(sums[4])).toBeCloseTo(fit.sxx, 6);
        expect(Number(sums[5])).toBeCloseTo(fit.sxy, 6);
        expect(Math.abs(Number(sums[8]) - fit.rss)).toBeLessThanOrEqual(0.05);

        startLearningPage(doc);
        const text = readableText(doc.querySelector('main'));
        expect(text).toContain((fit.sxy / fit.sxx).toFixed(3)); // 5.876
        expect(text).toContain(fit.r2.toFixed(3)); // 0.840
        expect(text).toContain(fit.r.toFixed(3)); // 0.917
        expect(text).toContain(REFERENCE.fitWithFestival.slope.toFixed(2)); // 3.70
        expect(text).toContain(REFERENCE.fitWithFestival.r2.toFixed(2)); // 0.28
    });

    it('links only to anchors that exist on the Analysis page', () => {
        const analysis = readProjectFile('markets/analysis/index.html');
        const anchors = [...TOPIC.matchAll(/\/markets\/analysis\/#([a-z0-9-]+)/g)].map((m) => m[1]);
        expect(anchors.length).toBeGreaterThan(3);
        anchors.forEach((id) => expect(analysis).toContain('id="' + id + '"'));
    });
});
