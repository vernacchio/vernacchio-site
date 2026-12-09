import { describe, expect, it } from 'vitest';
import {
    formatBasisPoints,
    formatFrequency,
    formatObservationDate,
    formatRetrievedAt,
    formatValue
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
    it('uses the indicator decimals', () => {
        expect(formatValue(indicator('us10y'), 5.08)).toBe('5.08');
        expect(formatValue(indicator('us10y'), 5)).toBe('5.00');
        expect(formatValue(indicator('eurusd'), 1.05)).toBe('1.0500');
    });

    it('formats currency indicators with their suffix', () => {
        expect(formatValue(indicator('gold'), 2650.5)).toBe('US$2,650.50 / oz');
    });

    it('shows a dash for non-numbers', () => {
        expect(formatValue(indicator('us10y'), null)).toBe('—');
    });
});

describe('formatFrequency', () => {
    it('labels known frequencies', () => {
        expect(formatFrequency('daily')).toBe('Daily data');
        expect(formatFrequency(null)).toBe('');
    });
});
