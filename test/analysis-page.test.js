import { describe, expect, it, vi } from 'vitest';
import { prepareComparison, toCsv } from '../markets/js/analysis/prepare.js';
import { describeSample, startAnalysisPage } from '../markets/js/analysis/page.js';
import { parseState, rangeFor, serializeState } from '../markets/js/analysis/state.js';
import { getIndicator } from '../markets/js/indicators.js';
import { jsonResponse, readProjectFile } from './fixtures.js';

// Analysis page (ROADMAP.md M3.1; DECISIONS.md D-021, D-022).
const TODAY = '2026-12-09';

describe('analysis state in the URL', () => {
    it('defaults to a weekly comparison of levels over five years', () => {
        expect(parseState('', TODAY)).toEqual({
            state: { series: ['us2y', 'usdjpy'], period: '5y', from: null, to: null, frequency: 'weekly', display: 'levels', window: null, pair: null, regression: null },
            notices: []
        });
    });

    it('round-trips through the query string', () => {
        const { state } = parseState('?s=us10y,usdbroad,wti&from=2020-01-01&to=2024-12-31&f=m&t=changes', TODAY);
        expect(state).toEqual({ series: ['us10y', 'usdbroad', 'wti'], period: 'custom', from: '2020-01-01', to: '2024-12-31', frequency: 'monthly', display: 'changes', window: null, pair: null, regression: null });
        expect(serializeState(state)).toBe('?s=us10y,usdbroad,wti&from=2020-01-01&to=2024-12-31&f=m&t=changes');
        expect(rangeFor(parseState('?p=1y', TODAY).state, TODAY)).toEqual({ from: '2025-12-09', to: TODAY });
    });

    it('ignores invalid parameters and says so', () => {
        const { state, notices } = parseState('?s=gold,xyz,us2y,us2y&p=3y&f=q&t=pie&from=2026-13-01&to=2026-01-01', TODAY);
        expect(state.series).toEqual(['us2y']);
        expect(state).toMatchObject({ period: '5y', frequency: 'weekly', display: 'levels' });
        expect(notices).toHaveLength(5);
        expect(notices[0]).toMatch(/“gold” is not an available series/);
    });

    it('keeps at most four series', () => {
        const { state, notices } = parseState('?s=us2y,us5y,us10y,us30y,wti', TODAY);
        expect(state.series).toEqual(['us2y', 'us5y', 'us10y', 'us30y']);
        expect(notices).toEqual(['At most 4 series can be compared; the first 4 were kept.']);
    });
});

const pts = (pairs) => pairs.map(([date, value]) => ({ date, value }));
const SERIES = [
    { indicator: getIndicator('us2y'), source: 'FRED: DGS2', fetchedAt: '2026-12-09T10:00:00Z',
        points: pts([['2026-11-02', 4.0], ['2026-11-06', 4.1], ['2026-11-13', 4.05], ['2026-11-20', 4.2], ['2026-11-27', 4.3]]) },
    { indicator: getIndicator('eurusd'), source: 'FRED: DEXUSEU', fetchedAt: '2026-12-09T10:00:00Z',
        points: pts([['2026-11-06', 1.08], ['2026-11-20', 1.1], ['2026-11-26', 1.12]]) },
    { indicator: getIndicator('wti'), source: 'FRED: DCOILWTICO', fetchedAt: '2026-12-09T10:00:00Z',
        points: pts([['2026-11-05', 80], ['2026-11-19', 84], ['2026-11-24', 88]]) }
];

describe('preparing a comparison', () => {
    it('aligns weekly, reports dropped periods, rebases prices and keeps yields in their units', () => {
        const prepared = prepareComparison(SERIES, { frequency: 'weekly', display: 'levels' });
        expect(prepared.keys).toEqual(['2026-11-06', '2026-11-20', '2026-11-27']);
        expect(prepared.sample).toMatchObject({ n: 3, dropped: [1, 0, 0] });
        expect(prepared.charts.map((chart) => chart.type)).toEqual(['rebased', 'single']);
        expect(prepared.charts[0].lines.map((line) => line.values.map((value) => Number(value.toFixed(6)))))
            .toEqual([[100, 101.851852, 103.703704], [100, 105, 110]]);
        expect(prepared.charts[1].points.map((point) => point.value)).toEqual([4.1, 4.2, 4.3]);
        expect(prepared.columns[0].dates).toEqual(['2026-11-06', '2026-11-20', '2026-11-27']);
    });

    it('shows changes in basis points for yields and per cent for prices', () => {
        const prepared = prepareComparison(SERIES.slice(0, 2), { frequency: 'weekly', display: 'changes' });
        expect(prepared.charts.map((chart) => chart.meta.unit)).toEqual(['basis-points', 'percent']);
        expect(prepared.charts[0].points.map((point) => Number(point.value.toFixed(9)))).toEqual([10, 10]);
        expect(prepared.charts[0].points.map((point) => point.date)).toEqual(['2026-11-20', '2026-11-27']);
    });

    it('describes the sample in words, with N and dropped periods', () => {
        const prepared = prepareComparison(SERIES.slice(0, 2), { frequency: 'weekly', display: 'changes' });
        expect(describeSample(prepared)).toBe('Sample: 6 Nov 2026 – 27 Nov 2026 · weekly: the last observation in each Monday-to-Sunday week, labelled by its Friday · N = 3 common weeks (2 changes) · periods dropped because another series had no observation: US 2Y 1 · shown as changes between consecutive periods: basis points for yields and spreads, percentage returns for prices.');
    });

    it('exports exactly the aligned values as CSV', () => {
        const prepared = prepareComparison(SERIES.slice(0, 2), { frequency: 'weekly', display: 'levels' });
        expect(toCsv(prepared)).toBe('period,us2y_observed,us2y_value,eurusd_observed,eurusd_value\n'
            + '2026-11-06,2026-11-06,4.1,2026-11-06,1.08\n2026-11-20,2026-11-20,4.2,2026-11-20,1.1\n2026-11-27,2026-11-27,4.3,2026-11-26,1.12\n');
    });
});

describe('analysis page', () => {
    const PAGE = readProjectFile('markets/analysis/index.html');

    async function open(search, fetchImpl) {
        document.documentElement.innerHTML = new DOMParser().parseFromString(PAGE, 'text/html').documentElement.innerHTML;
        const location = { hostname: 'vernacchio.live', href: 'https://vernacchio.live/markets/analysis/' + search, search, hash: '' };
        const history = { replaceState: vi.fn() };
        await startAnalysisPage(document, location, { fetchImpl, now: () => Date.parse(TODAY + 'T12:00:00Z'), history });
        return history;
    }
    const api = (failing = []) => vi.fn(async (url) => {
        const id = new URL(url).searchParams.get('id');
        if (failing.includes(id)) return jsonResponse({ error: 'The data provider returned an error.' }, 502);
        const series = SERIES.find((item) => item.indicator.id === id) || SERIES[0];
        return jsonResponse({ id, source: series.source, fetchedAt: series.fetchedAt, observations: series.points.map((p) => [p.date, p.value]) });
    });
    const text = (selector) => document.querySelector(selector)?.textContent.replace(/\s+/g, ' ').trim();

    it('loads the series in the URL, states the sample and offers the data', async () => {
        const fetchImpl = api();
        const history = await open('?s=us2y,eurusd,wti&p=1y&f=w&t=levels', fetchImpl);
        expect(fetchImpl.mock.calls.map(([url]) => new URL(url).searchParams.get('id'))).toEqual(['us2y', 'eurusd', 'wti']);
        expect(new URL(fetchImpl.mock.calls[0][0]).searchParams.get('from')).toBe('2025-12-09');
        expect(text('[data-analysis-sample]')).toMatch(/^Sample: 6 Nov 2026 – 27 Nov 2026 · weekly.* · N = 3 common weeks · periods dropped because another series had no observation: US 2Y 1 · shown as levels\.$/);
        expect(document.querySelectorAll('.analysis__chart svg')).toHaveLength(2);
        expect(text('.analysis__data summary')).toBe('Inspect the data (3 rows)');
        expect(document.querySelector('.analysis__download').getAttribute('href')).toMatch(/^data:text\/csv/);
        expect(history.replaceState).toHaveBeenCalledWith(null, '', '?s=us2y,eurusd,wti&p=1y&f=w&t=levels');
    });

    it('reports a series that fails and compares the rest', async () => {
        await open('?s=us2y,eurusd', api(['eurusd']));
        expect(text('.analysis__message--error')).toBe('Could not load: EUR/USD. The comparison below uses the remaining series.');
        expect(text('[data-analysis-sample]')).toMatch(/N = 4 common weeks/);
    });

    it('shows a notice for invalid URL parameters', async () => {
        await open('?s=gold', api());
        expect(document.querySelector('[data-analysis-notice]').hidden).toBe(false);
        expect(text('[data-analysis-notice]')).toMatch(/“gold” is not an available series/);
    });

    it('teaches frequency, changes, rebasing, correlation and regression, and warns against reading causation', () => {
        const page = new DOMParser().parseFromString(PAGE, 'text/html');
        expect([...page.querySelectorAll('.analysis__explainer summary')].map((node) => node.textContent)).toHaveLength(23); // including the correlation-size and horizon notes (D-036)
        expect(page.querySelector('.analysis__caution').textContent).toMatch(/not that one market causes the other/);
    });
});
