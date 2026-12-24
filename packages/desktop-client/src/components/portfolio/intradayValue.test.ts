import type {
  MarketIntraday,
  PortfolioPrice,
} from '@actual-app/core/types/models';

import type { PortfolioPosition } from './holdingRows';
import { dayLine, dayMaxAgeMinutes, dayTickers } from './intradayValue';

// Invented holdings and prices. Wednesday 2026-12-16 opens at 14:30 UTC.
const USD = { code: 'USD', scale: 2 };

function price(units: string, scale = 2): PortfolioPrice {
  return { code: 'USD', units, scale };
}

function position(
  ticker: string | null,
  minor: string | null,
  patch: Partial<PortfolioPosition> = {},
): PortfolioPosition {
  return {
    accountId: 'a',
    securityId: `s-${ticker}`,
    holdingId: `h-${ticker}`,
    name: ticker,
    ticker,
    type: 'equity',
    subtype: null,
    isCash: false,
    side: 'long',
    quantity: { units: '10', scale: 0 },
    price: price('10000'),
    priceAsOf: '2026-12-15',
    pricedOn: '2026-12-15',
    value: minor === null ? null : { ...USD, minor },
    valueFrom: 'price',
    costBasis: null,
    basis: null,
    unrealizedGain: null,
    dayChange: null,
    dayChangeGap: null,
    isSplitSuspected: false,
    weight: null,
    valueBreak: null,
    ...patch,
  };
}

/** Prices by slot of five minutes from the opening of `day`. */
function intraday(
  symbol: string,
  prices: Record<number, string>,
  patch: Partial<MarketIntraday> & { day?: string } = {},
): MarketIntraday {
  const { day = '2026-12-16', ...rest } = patch;
  const opensAt = `${day}T14:30:00.000Z`;
  return {
    instrument: {
      symbol,
      name: null,
      assetType: 'stock',
      exchange: null,
      isActive: true,
    },
    range: '1d',
    intervalMinutes: 5,
    bars: Object.entries(prices).map(([slot, units]) => ({
      time: new Date(
        Date.parse(opensAt) + Number(slot) * 5 * 60_000,
      ).toISOString(),
      open: null,
      high: null,
      low: null,
      close: price(units),
    })),
    sessions: [{ day, opensAt, closesAt: `${day}T21:00:00.000Z` }],
    previousClose: price('10000'),
    isOpen: true,
    fetchedAt: `${day}T15:00:00.000Z`,
    stale: false,
    ...rest,
  };
}

describe('the tickers with prices during the day', () => {
  it('are the stocks and ETFs in the currency, once each, the largest first', () => {
    expect(
      dayTickers(
        [
          position('FIXA', '1000'),
          position('FIXB', '1500', { type: 'etf' }),
          // The same stock at another broker: together the largest.
          position('fixa', '900', { accountId: 'b' }),
          position('FUND', '9000', { type: 'mutual fund' }),
          position('CASH', '9000', { isCash: true }),
          position('EURO', '9000', {
            price: { code: 'EUR', units: '1', scale: 0 },
          }),
          position(null, '9000'),
        ],
        'USD',
      ),
    ).toEqual([
      { symbol: 'FIXA', assetType: 'stock' },
      { symbol: 'FIXB', assetType: 'etf' },
    ]);
  });

  it("stay under a Tiingo key's 50 requests an hour, however many are held", () => {
    const held = Array.from({ length: 60 }, (_, index) =>
      position(`F${index}`, '1000'),
    );
    const asked = dayTickers(held, 'USD').length;
    expect((asked * 60) / dayMaxAgeMinutes(asked)).toBeLessThan(50);
    expect(dayMaxAgeMinutes(1)).toBe(5);
  });
});

describe('the value through a session', () => {
  it('adds each price to the last known of the others, from the close before', () => {
    const line = dayLine(
      [
        position('FIXA', '100000'),
        position('FIXB', '100000', { quantity: { units: '25', scale: 1 } }),
        position('FUND', '50000', { type: 'mutual fund' }),
        position('CASH', '700', { isCash: true }),
      ],
      [
        intraday('FIXA', { 0: '10100', 1: '10200', 3: '10300' }),
        // Its first trade comes later, and one is missing.
        intraday('FIXB', { 1: '10040', 2: '9900' }),
      ],
      USD,
    );
    const others = 50700n;
    expect(line?.points.map(({ value }) => value)).toEqual([
      101000n + 25000n + others,
      102000n + 25100n + others,
      102000n + 24750n + others,
      103000n + 24750n + others,
    ]);
    expect(line?.points[1].date).toBe('2026-12-16T14:35:00.000Z');
    expect(line?.positions).toEqual([0, 1, 2, 3]);
    expect(line?.slots).toBe(78);
    // From 100000 + 25000 + 50700 = 175700.
    expect(line?.change).toEqual({ amount: 2750n, percent: 1.57 });
    // The fund; cash has no price to wait for.
    expect(line?.still).toBe(1);
    expect(line?.unknown).toBe(0);
  });

  it('counts a short as a debt, so a rise is a loss', () => {
    const line = dayLine(
      [
        position('FIXA', '-100000', { side: 'short' }),
        position('CASH', '300000', { isCash: true }),
      ],
      [intraday('FIXA', { 0: '10000', 1: '10100' })],
      USD,
    );
    expect(line?.change?.amount).toBe(-1000n);
  });

  it('has no change when a close before is not known, rather than a wrong one', () => {
    const line = dayLine(
      [position('FIXA', '100000'), position('FIXB', '100000')],
      [
        intraday('FIXA', { 0: '10100', 1: '10200' }),
        intraday('FIXB', { 0: '9900' }, { previousClose: null }),
      ],
      USD,
    );
    expect(line?.points).toHaveLength(2);
    expect(line?.change).toBeNull();
  });

  it('keeps still what has no prices in the latest session, and leaves out what has no value', () => {
    const line = dayLine(
      [
        position('FIXA', '100000'),
        position('OLD', '4000'),
        position('SAME', '3000'),
        position('NONE', null, { price: null }),
      ],
      [
        intraday('FIXA', { 0: '10100', 1: '10200' }),
        intraday('OLD', { 0: '99999' }, { day: '2026-12-15' }),
        // The same letters on another kind of security.
        intraday(
          'SAME',
          { 0: '99999' },
          {
            instrument: {
              symbol: 'SAME',
              name: null,
              assetType: 'etf',
              exchange: null,
              isActive: true,
            },
          },
        ),
      ],
      USD,
    );
    expect(line?.session.day).toBe('2026-12-16');
    expect(line?.points.at(-1)?.value).toBe(102000n + 7000n);
    expect(line?.still).toBe(2);
    expect(line?.unknown).toBe(1);
  });

  it('is nothing when no ticker has prices', () => {
    expect(dayLine([position('FIXA', '100000')], [], USD)).toBeNull();
  });
});
