import type { MarketHistorySummary } from '@actual-app/core/types/models';

import { rangeChange } from './marketPrices';

const price = (units: string, scale = 2) => ({ code: 'USD', scale, units });

function summary(adjFirst: string, adjLast: string): MarketHistorySummary {
  return {
    first: {
      day: '2019-01-31',
      close: price('8000'),
      adjClose: price(adjFirst, 4),
    },
    last: {
      day: '2026-12-10',
      close: price('28416'),
      adjClose: price(adjLast, 4),
    },
    days: 1990,
    priceReturnPct: 255.2,
    totalReturnPct: 250.48,
    annualizedReturnPct: 17.3,
    maxDrawdown: null,
    highestClose: { day: '2026-12-10', close: price('28416') },
    lowestClose: { day: '2019-01-31', close: price('8000') },
  };
}

describe('rangeChange', () => {
  it('gives the change of the close, with its percent', () => {
    expect(rangeChange(summary('810773', '2841600'), 'price')).toEqual({
      amount: price('20416'),
      percent: 255.2,
    });
  });

  it.each([
    // 284.1600 − 81.0773 = 203.0827, to the cent of the closes.
    ['810773', '2841600', '20308'],
    // 203.0850 is half a cent: away from zero.
    ['810750', '2841600', '20309'],
    // A fall rounds the same way, away from zero.
    ['2841600', '810750', '-20309'],
  ])(
    'gives an adjusted change to the digits of the closes: %s to %s',
    (first, last, units) => {
      expect(rangeChange(summary(first, last), 'total')?.amount).toEqual(
        price(units),
      );
    },
  );

  it('has none with fewer than two days', () => {
    expect(rangeChange({ ...summary('1', '1'), days: 1 }, 'price')).toBeNull();
    expect(rangeChange(null, 'price')).toBeNull();
  });
});
