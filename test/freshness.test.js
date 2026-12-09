import { describe, expect, it } from 'vitest';
import { isDateOnly, isStale, parseObservation, weekdaysAfter } from '../markets/js/data/freshness.js';

// Calendar reference: 2026-12-03 is a Thursday; 2026-12-07 is a Monday.
const at = (iso) => Date.parse(iso);
const DAILY = { maxWeekdaysAfterObservation: 3 };

describe('parseObservation', () => {
    it('parses date-only values as calendar dates', () => {
        expect(parseObservation('2026-12-03')).toEqual({ time: at('2026-12-03T00:00:00Z'), dateOnly: true });
        expect(isDateOnly('2026-12-03')).toBe(true);
    });

    it('parses full timestamps with an explicit time zone', () => {
        expect(parseObservation('2026-12-06T17:11:30.614Z')).toEqual({ time: at('2026-12-06T17:11:30.614Z'), dateOnly: false });
        expect(parseObservation('2026-12-06T12:00:00+01:00')).toEqual({ time: at('2026-12-06T11:00:00Z'), dateOnly: false });
    });

    it.each([
        '2026-02-30',
        '2026-13-01',
        '03/12/2026',
        '2026-12-06T17:11:30',
        '',
        'not a date',
        null,
        undefined,
        20261203
    ])('rejects %s', (value) => {
        expect(parseObservation(value)).toBeNull();
    });
});

describe('weekdaysAfter', () => {
    it.each([
        ['same day', '2026-12-03T00:00:00Z', '2026-12-03T23:00:00Z', 0],
        ['Thursday to Friday', '2026-12-03T00:00:00Z', '2026-12-04T09:00:00Z', 1],
        ['Thursday to Sunday', '2026-12-03T00:00:00Z', '2026-12-06T12:00:00Z', 1],
        ['Thursday to Tuesday', '2026-12-03T00:00:00Z', '2026-12-08T12:00:00Z', 3],
        ['Thursday to Wednesday', '2026-12-03T00:00:00Z', '2026-12-09T12:00:00Z', 4],
        ['Friday to Monday', '2026-12-04T00:00:00Z', '2026-12-07T08:00:00Z', 1],
        ['observation in the future', '2026-12-09T00:00:00Z', '2026-12-03T00:00:00Z', 0]
    ])('%s', (_label, observation, now, expected) => {
        expect(weekdaysAfter(at(observation), at(now))).toBe(expected);
    });
});

describe('isStale (daily rule: more than 3 weekdays after the observation date)', () => {
    it('keeps a Thursday observation fresh over the weekend and until Tuesday', () => {
        expect(isStale('2026-12-03', DAILY, at('2026-12-06T12:00:00Z'))).toBe(false);
        expect(isStale('2026-12-03', DAILY, at('2026-12-07T21:00:00Z'))).toBe(false);
        expect(isStale('2026-12-03', DAILY, at('2026-12-08T23:59:00Z'))).toBe(false);
    });

    it('marks a Thursday observation stale from Wednesday', () => {
        expect(isStale('2026-12-03', DAILY, at('2026-12-09T00:00:00Z'))).toBe(true);
    });

    it('never marks indicators without a freshness rule as stale', () => {
        expect(isStale('2020-01-01', null, at('2026-12-09T00:00:00Z'))).toBe(false);
    });

    it('does not mark unparseable dates as stale (they are rejected elsewhere)', () => {
        expect(isStale('garbage', DAILY, at('2026-12-09T00:00:00Z'))).toBe(false);
    });
});
