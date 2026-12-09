import { describe, expect, it } from 'vitest';
import {
    formatBasisPoints,
    formatFrequency,
    formatObservationDate,
    formatRetrievedAt,
    formatValue,
    describeMove
} from '../markets/js/ui/format.js';
import { INDICATORS } from '../markets/js/indicators.js';

const indicator = (id) => INDICATORS.find((item) => item.id === id);

describe('formatObservationDate', () => {
    it('shows a daily observation as a date without inventing a time of day', () => {
        expect(formatObservationDate('2026-12-03')).toBe('3 Dec 2026');
        expect(formatObservationDate('2026-12-03')).not.toMatch(/\d{2}:\d{2}|UTC/);
    });

    it('shows full timestamps with their time in UTC', () => {
        expect(formatObservationDate('2026-12-03T21:15:00Z')).toBe('3 Dec 2026, 21:15 UTC');
    });

    it('returns an empty string for invalid input', () => {
        expect(formatObservationDate('2026-02-30')).toBe('');
        expect(formatObservationDate(null)).toBe('');
    });
});

describe('formatRetrievedAt', () => {
    it('formats retrieval timestamps in UTC', () => {
        expect(formatRetrievedAt('2026-12-06T17:11:30.614Z')).toBe('6 Dec 2026, 17:11 UTC');
    });

    it('rejects date-only and invalid values', () => {
        expect(formatRetrievedAt('2026-12-06')).toBe('');
        expect(formatRetrievedAt(undefined)).toBe('');
    });
});

describe('formatBasisPoints', () => {
    it.each([
        [1, '+1 bp'],
        [15, '+15 bp'],
        [-3, '−3 bp'],
        [-3.456, '−3.5 bp'],
        [12.25, '+12.3 bp'],
        [0, '0 bp'],
        [0.04, '0 bp'],
        [-0.04, '0 bp'],
        [1234, '+1,234 bp']
    ])('%s -> %s', (input, expected) => {
        expect(formatBasisPoints(input)).toBe(expected);
    });

    it('returns an empty string for missing values', () => {
        expect(formatBasisPoints(null)).toBe('');
        expect(formatBasisPoints(Number.NaN)).toBe('');
    });
});

describe('formatValue', () => {
    it('formats each unit with its decimals and symbol', () => {
        expect(formatValue(indicator('us10y'), 5.08)).toBe('5.08%');
        expect(formatValue(indicator('us10y'), 5)).toBe('5.00%');
        expect(formatValue(indicator('us2s10s'), 22)).toBe('22 bp');
        expect(formatValue(indicator('us2s10s'), -15)).toBe('−15 bp');
        expect(formatValue(indicator('eurusd'), 1.05)).toBe('1.0500');
        expect(formatValue(indicator('usdbroad'), 124.5892)).toBe('124.59');
        expect(formatValue(indicator('wti'), 1286.7)).toBe('$1,286.70');
    });

    it('shows a dash for non-numbers', () => {
        expect(formatValue(indicator('us10y'), null)).toBe('—');
    });
});

describe('describeMove', () => {
    it('reports yield moves in basis points, never as a percentage', () => {
        expect(describeMove(indicator('us10y'), { change: 0.03, changeBasisPoints: 3, changePercent: 0.6 }))
            .toEqual({ text: '+3 bp', direction: 'up', spoken: 'up 3 basis points' });
        expect(describeMove(indicator('us2s10s'), { change: -3, changeBasisPoints: -3 }))
            .toMatchObject({ text: '−3 bp', direction: 'down' });
        expect(describeMove(indicator('us10y'), { change: 0, changeBasisPoints: 0 }))
            .toMatchObject({ text: '0 bp', direction: 'flat', spoken: 'unchanged' });
    });

    it('reports price moves in the unit and in per cent', () => {
        expect(describeMove(indicator('eurusd'), { change: 0.0022, changePercent: 0.20334597 }))
            .toMatchObject({ text: '+0.0022 (+0.20%)', direction: 'up' });
        expect(describeMove(indicator('wti'), { change: -1.2, changePercent: -1.364 }))
            .toMatchObject({ text: '−$1.20 (−1.36%)', direction: 'down' });
    });

    it('treats a move too small to display as flat', () => {
        expect(describeMove(indicator('eurusd'), { change: 0.00001, changePercent: 0.001 }))
            .toMatchObject({ text: '0.0000 (0.00%)', direction: 'flat' });
    });

    it('returns null without a usable change', () => {
        expect(describeMove(indicator('us10y'), { changeBasisPoints: null })).toBeNull();
        expect(describeMove(indicator('eurusd'), { change: null })).toBeNull();
        expect(describeMove(indicator('eurusd'), null)).toBeNull();
    });
});

describe('formatFrequency', () => {
    it('labels known frequencies', () => {
        expect(formatFrequency('daily')).toBe('Daily data');
        expect(formatFrequency(null)).toBe('');
    });
});
