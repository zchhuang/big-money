import { describe, expect, it } from 'vitest';

import { holdingsChanged } from './holdings-change';

const fund = {
  quantity: 10,
  institution_price: 100,
  institution_price_as_of: '2026-12-10',
  institution_price_datetime: '2026-12-10T15:00:00Z',
};
const read = (holding: object | null = {}, security: object = {}) => ({
  holdings: holding ? [{ id: 'fund', value: { ...fund, ...holding } }] : [],
  securities: [
    { id: 'fund', value: { close_price_as_of: '2026-12-10', ...security } },
  ],
});

describe('holdingsChanged', () => {
  it.each([
    ['the same read again', read(), false],
    [
      'only the time of day of a price',
      read({ institution_price_datetime: '2026-12-10T21:00:00Z' }),
      false,
    ],
    ['a quantity', read({ quantity: 11 }), true],
    ['a price on the same date', read({ institution_price: 101 }), true],
    ['a position gone', read(null), true],
    [
      'only the closing date',
      read({}, { close_price_as_of: '2026-12-11' }),
      true,
    ],
  ])('for %s', (_case, after, expected) => {
    expect(holdingsChanged(read(), after)).toBe(expected);
  });
});
