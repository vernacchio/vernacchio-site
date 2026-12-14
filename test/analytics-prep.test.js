import { describe, expect, it } from 'vitest';
import { alignSeries, periodKey, resample } from '../markets/js/analytics/align.js';
import { basisPointChanges, changesFor, logReturns, percentReturns, rebase, seriesKind } from '../markets/js/analytics/transforms.js';
import { readProjectFile } from './fixtures.js';

// Checked against reference values computed independently with pandas and numpy
// (test/fixtures/analytics/gen_fixtures.py; DECISIONS.md D-021).
const REFERENCE = JSON.parse(readProjectFile('test/fixtures/analytics/analytics-reference.json'));
const TOLERANCE = 1e-9;

function expectClose(actual, expected) {
    expect(actual).toHaveLength(expected.length);
    actual.forEach((value, index) => expect(Math.abs(value - expected[index])).toBeLessThan(TOLERANCE));
}

describe('period keys', () => {
    it('labels Monday-to-Sunday weeks by their Friday and months by their last day', () => {
        expect(periodKey('2026-12-07', 'weekly')).toBe('2026-12-11'); // Monday
        expect(periodKey('2026-12-11', 'weekly')).toBe('2026-12-11'); // Friday
        expect(periodKey('2026-12-13', 'weekly')).toBe('2026-12-11'); // Sunday
        expect(periodKey('2026-12-14', 'weekly')).toBe('2026-12-18'); // next Monday
        expect(periodKey('2024-02-10', 'monthly')).toBe('2024-02-29');
        expect(periodKey('2026-12-09', 'daily')).toBe('2026-12-09');
    });
});

describe.each(Object.keys(REFERENCE.frequencies))('%s preparation matches pandas', (frequency) => {
    const expected = REFERENCE.frequencies[frequency];
    const rate = resample(REFERENCE.inputs.rate, frequency);
    const price = resample(REFERENCE.inputs.price, frequency);
    const aligned = alignSeries([rate, price]);

    it('resamples to the last observation in each period, without filling gaps', () => {
        expect([rate.length, price.length]).toEqual(expected.resampledCounts);
    });

    it('aligns on common periods and counts what was dropped', () => {
        expect(aligned.rows.map((row) => row.key)).toEqual(expected.keys);
        expect(aligned.rows.map((row) => row.dates[0])).toEqual(expected.rateDates);
        expect(aligned.rows.map((row) => row.dates[1])).toEqual(expected.priceDates);
        expectClose(aligned.rows.map((row) => row.values[0]), expected.rate);
        expectClose(aligned.rows.map((row) => row.values[1]), expected.price);
        expect(aligned.dropped).toEqual(expected.dropped);
        expect(aligned.n).toBe(expected.keys.length);
    });

    it('computes bp changes, percentage and log returns, and rebased levels', () => {
        const rates = aligned.rows.map((row) => row.values[0]);
        const prices = aligned.rows.map((row) => row.values[1]);
        expectClose(basisPointChanges(rates, 'percent'), expected.rateChangesBp);
        expectClose(percentReturns(prices), expected.pricePercentReturns);
        expectClose(logReturns(prices), expected.priceLogReturns);
        expectClose(rebase(prices), expected.priceRebased);
    });
});

describe('transform choice', () => {
    it('treats yields and spreads as rates and everything else as prices', () => {
        expect(['percent', 'basis-points'].map(seriesKind)).toEqual(['rate', 'rate']);
        expect(['fx-rate', 'index', 'usd-per-barrel'].map(seriesKind)).toEqual(['price', 'price', 'price']);
    });

    it('measures spread changes in bp without rescaling', () => {
        expect(basisPointChanges([20, 25, 22], 'basis-points')).toEqual([5, -3]);
        expectClose(changesFor([4.1, 4.15], 'percent'), [5]);
        expectClose(changesFor([100, 101], 'index'), [1]);
    });

    it('keeps a missing period missing rather than filling it', () => {
        const points = [{ date: '2026-12-01', value: 1 }, { date: '2026-12-15', value: 2 }];
        expect(resample(points, 'weekly').map((point) => point.key)).toEqual(['2026-12-04', '2026-12-18']);
    });
});
