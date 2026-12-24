import type { MarketQuote, WatchlistItem } from '@actual-app/core/types/models';

import {
  sortWatchlistRows,
  targetDistance,
  watchlistRows,
} from './watchlistRows';

// Invented tickers and prices.
const usd = (units: string) => ({ code: 'USD', scale: 2, units });
function item(
  symbol: string,
  extra: Partial<WatchlistItem> = {},
): WatchlistItem {
  return {
    id: symbol.toLowerCase(),
    symbol,
    assetType: 'stock',
    note: null,
    target: null,
    addedAt: '2026-12-20T12:00:00.000Z',
    ...extra,
  };
}
function quote(symbol: string, price: string, before: string): MarketQuote {
  return {
    symbol,
    price: usd(price),
    previousClose: usd(before),
    asOf: '2026-12-22',
    source: 'tiingo',
  };
}
const below = (minor: string) => ({
  direction: 'below' as const,
  price: { code: 'USD', scale: 2, minor },
});

describe('targetDistance', () => {
  it('says how far the price has to move, and when it has got there', () => {
    expect(targetDistance(below('4500'), usd('5000'))).toEqual({
      percent: -10,
      isReached: false,
    });
    expect(targetDistance(below('4500'), usd('4400'))).toMatchObject({
      isReached: true,
    });
    expect(
      targetDistance(
        {
          direction: 'above',
          price: { code: 'USD', scale: 4, minor: '550000' },
        },
        usd('5000'),
      ),
    ).toEqual({ percent: 10, isReached: false });
  });
});

describe('watchlistRows', () => {
  const quotes = new Map([
    ['LMNG', quote('LMNG', '5000', '4900')],
    ['HDVX', quote('HDVX', '2000', '2100')],
  ]);
  const rows = watchlistRows(
    [
      item('LMNG', { target: below('4500'), note: 'b note' }),
      item('HDVX', { assetType: 'etf', note: 'A note' }),
      item('CGRX', { assetType: 'mutual-fund' }),
    ],
    quotes,
    [
      { holdingId: 'h1', ticker: 'HDVX', type: 'etf' },
      // The same letters as another kind of security: not it.
      { holdingId: 'h2', ticker: 'LMNG', type: 'etf' },
    ],
  );

  it('works out the day, the target and whether it is held, on each read', () => {
    expect(
      rows.map(row => [row.item.symbol, row.day?.percent ?? null]),
    ).toEqual([
      ['LMNG', 2.04],
      ['HDVX', -4.76],
      ['CGRX', null],
    ]);
    expect(rows[0].toTarget).toEqual({ percent: -10, isReached: false });
    expect(rows.map(row => row.holdingId)).toEqual([null, 'h1', null]);
  });

  it('sorts by any heading, with unknowns last both ways', () => {
    const symbols = (key: Parameters<typeof sortWatchlistRows>[1]) =>
      sortWatchlistRows(rows, key).map(row => row.item.symbol);
    expect(symbols({ key: 'price', isDescending: true })).toEqual([
      'LMNG',
      'HDVX',
      'CGRX',
    ]);
    expect(symbols({ key: 'price', isDescending: false })).toEqual([
      'HDVX',
      'LMNG',
      'CGRX',
    ]);
    expect(symbols({ key: 'symbol', isDescending: false })).toEqual([
      'CGRX',
      'HDVX',
      'LMNG',
    ]);
    expect(symbols({ key: 'held', isDescending: false })[0]).toBe('HDVX');
    expect(symbols({ key: 'note', isDescending: false })).toEqual([
      'HDVX',
      'LMNG',
      'CGRX',
    ]);
    expect(symbols({ key: 'target', isDescending: true })[0]).toBe('LMNG');
  });
});
