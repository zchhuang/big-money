import type {
  MarketHistorySummary,
  MarketIntraday,
} from '@actual-app/core/types/models';

import {
  changeFrom,
  holdingOf,
  intradayLine,
  priceRangesOf,
  rangeChange,
} from './marketPrices';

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

describe('intraday prices', () => {
  // Two sessions of 30-minute bars: 13 slots each, 9:30 to 16:00 New York.
  const intraday: MarketIntraday = {
    instrument: {
      symbol: 'FIXA',
      name: null,
      assetType: 'stock',
      exchange: null,
      isActive: true,
    },
    range: '5d',
    intervalMinutes: 30,
    sessions: [
      {
        day: '2026-12-09',
        opensAt: '2026-12-09T14:30:00.000Z',
        closesAt: '2026-12-09T21:00:00.000Z',
      },
      {
        day: '2026-12-10',
        opensAt: '2026-12-10T14:30:00.000Z',
        closesAt: '2026-12-10T21:00:00.000Z',
      },
    ],
    bars: [
      ['2026-12-09T14:30:00.000Z', '10000'],
      ['2026-12-09T20:30:00.000Z', '10050'],
      ['2026-12-10T14:30:00.000Z', '10100'],
      ['2026-12-10T15:30:00.000Z', '1012', 1],
    ].map(([time, units, scale]) => ({
      time: String(time),
      open: null,
      high: null,
      low: null,
      close: price(String(units), Number(scale ?? 2)),
    })),
    previousClose: price('9900'),
    isOpen: true,
    fetchedAt: '2026-12-10T15:31:00.000Z',
    stale: false,
  };

  it('puts the sessions end to end, leaving room for the rest of one still trading', () => {
    const line = intradayLine(intraday, 'USD');
    expect(line.slots).toBe(13);
    expect(line.positions).toEqual([0, 12, 13, 15]);
    expect(line.scale).toBe(2);
    expect(line.points.map(point => point.value)).toEqual([
      10000n,
      10050n,
      10100n,
      10120n,
    ]);
    expect(intradayLine(intraday, 'EUR').points).toEqual([]);
  });

  it('measures the change from the close before, to the hundredth of a percent', () => {
    expect(changeFrom(price('9900'), price('1012', 1))).toEqual({
      amount: price('220'),
      percent: 2.22,
    });
    expect(changeFrom(price('300'), price('299'))).toEqual({
      amount: price('-1'),
      percent: -0.33,
    });
    expect(changeFrom(null, price('299'))).toBeNull();
  });

  it('has no 1D or 5D for a mutual fund, priced once a day', () => {
    expect(priceRangesOf('mutual-fund')).not.toContain('1D');
    expect(priceRangesOf('etf').slice(0, 3)).toEqual(['1D', '5D', '1M']);
    expect(priceRangesOf(null)).toContain('5D');
  });
});

describe('holdingOf', () => {
  const positions = [
    { holdingId: 'holding-etf', ticker: 'FIXE', type: 'etf' },
    { holdingId: 'holding-cash', ticker: 'CASH', type: 'cash' },
  ];
  it('matches a holding by ticker and kind (L034)', () => {
    expect(holdingOf(positions, 'FIXE', 'etf')).toBe('holding-etf');
    expect(holdingOf(positions, 'FIXE', null)).toBe('holding-etf');
    // The same letters as another kind of security are someone else's.
    expect(holdingOf(positions, 'FIXE', 'stock')).toBeNull();
    expect(holdingOf(positions, 'CASH', null)).toBeNull();
  });
});
