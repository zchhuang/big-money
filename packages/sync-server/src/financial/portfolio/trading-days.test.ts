import { describe, expect, it } from 'vitest';

import {
  isMarketHoliday,
  marketDate,
  previousTradingDay,
  sessionOpenedBy,
  tradingDaysBetween,
} from './trading-days';

// docs/big-money/FINANCIAL_DATA.md, Day change. Dates are the NYSE's own
// published closings.
describe('isMarketHoliday', () => {
  it.each([
    [
      '2025',
      [
        '01-01',
        '01-20',
        '02-17',
        '04-18',
        '05-26',
        '06-19',
        '07-04',
        '09-01',
        '11-27',
        '12-25',
      ],
    ],
    // Independence Day on a Saturday is kept on the Friday.
    [
      '2026',
      [
        '01-01',
        '01-19',
        '02-16',
        '04-03',
        '05-25',
        '06-19',
        '07-03',
        '09-07',
        '11-26',
        '12-25',
      ],
    ],
    // Juneteenth on a Saturday; Independence Day on a Sunday, kept on Monday.
    [
      '2027',
      [
        '01-01',
        '01-18',
        '02-15',
        '03-26',
        '05-31',
        '06-18',
        '07-05',
        '09-06',
        '11-25',
        '12-24',
      ],
    ],
    // New Year's Day on a Saturday is not kept at all.
    [
      '2022',
      [
        '01-17',
        '02-21',
        '04-15',
        '05-30',
        '06-20',
        '07-04',
        '09-05',
        '11-24',
        '12-26',
      ],
    ],
    // Before Juneteenth was one. New Year's Day 2021 was a Friday.
    [
      '2021',
      [
        '01-01',
        '01-18',
        '02-15',
        '04-02',
        '05-31',
        '07-05',
        '09-06',
        '11-25',
        '12-24',
      ],
    ],
  ])('has every weekday closing of %s and no other', (year, closings) => {
    const found: string[] = [];
    for (
      let at = Date.parse(`${year}-01-01`);
      at <= Date.parse(`${year}-12-31`);
      at += 86_400_000
    ) {
      const date = new Date(at).toISOString().slice(0, 10);
      const weekday = new Date(at).getUTCDay();
      if (weekday !== 0 && weekday !== 6 && isMarketHoliday(date)) {
        found.push(date.slice(5));
      }
    }
    expect(found).toEqual(closings);
  });
});

describe('previousTradingDay', () => {
  it.each([
    ['2026-12-15', '2026-12-14'], // Tuesday
    ['2026-12-14', '2026-12-11'], // Monday
    ['2026-12-13', '2026-12-11'], // Sunday
    ['2026-07-06', '2026-07-02'], // After a holiday weekend
  ])('before %s is %s', (date, expected) => {
    expect(previousTradingDay(date, 'USD')).toBe(expected);
  });

  it('keeps a US holiday as a day for a price in another currency', () => {
    expect(previousTradingDay('2026-11-27', 'CAD')).toBe('2026-11-26');
  });
});

describe('tradingDaysBetween', () => {
  it.each([
    ['the next day', '2026-12-10', '2026-12-11', 'USD', 1],
    ['Friday to Monday', '2026-12-11', '2026-12-14', 'USD', 1],
    ['a week', '2026-12-03', '2026-12-11', 'USD', 6],
    ['across Thanksgiving', '2026-11-24', '2026-11-27', 'USD', 2],
    ['across Thanksgiving, elsewhere', '2026-11-24', '2026-11-27', 'CAD', 3],
  ])('counts %s', (_case, since, on, code, count) => {
    expect(tradingDaysBetween(since, on, code)).toBe(count);
  });
});

describe('sessionOpenedBy', () => {
  it.each([
    // 2026-12-11 is a Friday; New York is UTC-5 in December.
    ['before the open', '2026-12-11T14:29:00Z', '2026-12-10'],
    ['at the open', '2026-12-11T14:30:00Z', '2026-12-11'],
    ['after the close', '2026-12-11T22:00:00Z', '2026-12-11'],
    [
      'after midnight UTC, still Friday in New York',
      '2026-12-12T03:00:00Z',
      '2026-12-11',
    ],
    ['on a Sunday', '2026-12-13T18:00:00Z', '2026-12-11'],
    ['on a holiday', '2026-11-26T18:00:00Z', '2026-11-25'],
    // Summer time: UTC-4.
    ['at the open in summer', '2026-07-08T13:30:00Z', '2026-07-08'],
  ])('is the last day opened %s', (_case, time, day) => {
    expect(sessionOpenedBy(time)).toBe(day);
  });
});

describe('marketDate', () => {
  it.each([
    ['midday', '2026-12-11T17:00:00Z', '2026-12-11'],
    ['a Friday evening, Saturday in UTC', '2026-12-12T02:00:00Z', '2026-12-11'],
    ['just after midnight in New York', '2026-12-12T05:00:00Z', '2026-12-12'],
    ['a summer evening', '2027-07-09T03:59:00Z', '2027-07-08'],
  ])('is the New York date at %s', (_case, time, date) => {
    expect(marketDate(time)).toBe(date);
  });
});
