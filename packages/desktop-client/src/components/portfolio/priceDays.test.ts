import { describe, expect, it } from 'vitest';

import { closeLine, hasWeekdayBetween } from './priceDays';

describe('hasWeekdayBetween', () => {
  it.each([
    ['the next day', '2026-12-09', '2026-12-10', false],
    ['Friday to Monday', '2026-12-11', '2026-12-14', false],
    ['a day missed', '2026-12-08', '2026-12-10', true],
    ['Thursday to Monday', '2026-12-10', '2026-12-14', true],
  ])('is %s: %s', (_case, older, newer, expected) => {
    expect(hasWeekdayBetween(older, newer)).toBe(expected);
  });
});

describe('closeLine', () => {
  it('draws closes of one currency, the oldest first, at one scale', () => {
    const { points, scale } = closeLine(
      [
        { day: '2026-12-10', price: { code: 'USD', units: '10125', scale: 2 } },
        { day: '2026-12-09', price: { code: 'USD', units: '1', scale: 0 } },
        { day: '2026-12-08', price: { code: 'CAD', units: '5', scale: 0 } },
        { day: '2026-12-07', price: { code: 'USD', units: '99875', scale: 3 } },
      ],
      'USD',
    );
    expect(scale).toBe(3);
    expect(points.map(({ date, value }) => [date, value])).toEqual([
      ['2026-12-07', 99875n],
      ['2026-12-09', 1000n],
      ['2026-12-10', 101250n],
    ]);
  });
});
