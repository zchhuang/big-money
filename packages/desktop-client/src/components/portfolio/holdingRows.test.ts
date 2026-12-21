import { describe, expect, it } from 'vitest';

import {
  groupRows,
  holdingRows,
  latestPriceDay,
  shownDay,
  sortRows,
  totalOf,
} from './holdingRows';
import type { PortfolioPosition } from './holdingRows';

const usd = { code: 'USD', scale: 2 };
const everything = { search: '', accountId: null, kind: null };

function money(minor: number) {
  return { ...usd, minor: String(minor) };
}

type Parts = {
  shares?: string;
  scale?: number;
  value?: number | null;
  gain?: number | null;
  day?: { on: string; amount: number; before: number } | null;
  pricedOn?: string | null;
};
function position(
  ticker: string,
  accountId: string,
  { shares = '10', scale = 0, value = 1000, gain = 100, ...rest }: Parts = {},
  patch: Partial<PortfolioPosition> = {},
): PortfolioPosition {
  const { day = { on: '2026-12-10', amount: 10, before: 990 }, pricedOn } =
    rest;
  return {
    accountId,
    securityId: `${ticker}-${accountId}`,
    holdingId: ticker,
    name: `${ticker} Company`,
    ticker,
    type: 'equity',
    subtype: null,
    isCash: false,
    side: 'long',
    quantity: { units: shares, scale },
    price: { ...usd, units: '100' },
    priceAsOf: pricedOn === undefined ? (day?.on ?? null) : pricedOn,
    pricedOn: pricedOn === undefined ? (day?.on ?? null) : pricedOn,
    value: value === null ? null : money(value),
    valueFrom: 'price',
    costBasis: value === null || gain === null ? null : money(value - gain),
    basis: null,
    unrealizedGain: gain === null ? null : money(gain),
    dayChange: day && {
      on: day.on,
      since: '2026-12-09',
      sessions: 1,
      amount: money(day.amount),
      previousValue: money(day.before),
    },
    weight: null,
    valueBreak: null,
    isSplitSuspected: false,
    dayChangeGap: null,
    ...patch,
  };
}

function rowsOf(positions: PortfolioPosition[]) {
  const day = latestPriceDay(positions);
  return holdingRows(positions, everything, 'combined', day, usd);
}

describe('holdingRows', () => {
  it('shows a cost the broker sends where the gain is not known', () => {
    const rows = rowsOf([
      position(
        'NOPRICE',
        'a',
        { value: null, gain: null },
        { costBasis: money(50000) },
      ),
      position(
        'SHORT',
        'a',
        { value: -900, gain: null },
        { side: 'short', costBasis: money(700) },
      ),
      position('LONG', 'a'),
    ]);
    expect(rows.map(({ cost }) => cost)).toEqual([
      { value: 50000n, missing: 0 },
      { value: 700n, missing: 0 },
      { value: 900n, missing: 0 },
    ]);
    const total = totalOf(rows);
    // What a short brought in is not money put in.
    expect(total.cost).toEqual({ value: 50900n, missing: 1 });
    expect([total.shorts, total.costShorts]).toEqual([1, 1]);
    // The gain is a part of only the cost it was worked out from.
    expect([total.gain, total.gainBase]).toEqual([
      { value: 100n, missing: 2 },
      900n,
    ]);
  });

  it('joins one security held at two brokers, to the share and the cent', () => {
    const [row, ...others] = rowsOf([
      position('HTMX', 'taxable', {
        shares: '148212',
        scale: 3,
        value: 4211592,
        gain: 1105403,
      }),
      position('HTMX', 'roth', { shares: '545', scale: 1, value: 1548672 }),
    ]);

    expect(others).toEqual([]);
    expect(row.quantity).toEqual({ units: '202712', scale: 3 });
    expect(row.value).toEqual({ value: 5760264n, missing: 0 });
    // Cost is value less gain: 31,061.89 + 15,485.72.
    expect(row.cost.value).toBe(4654761n);
    // 46,547.61 ÷ 202.712 = 229.624…, to the cent.
    expect(row.averageCost).toEqual({ ...usd, units: '22962' });
    expect(row.accountIds).toEqual(['taxable', 'roth']);
  });

  it.each([
    // 1,000,000 units for $12.00.
    ['1000000', 0, 1200, { ...usd, scale: 6, units: '12' }],
    // 3 units for $1.00: four digits that count.
    ['3', 0, 100, { ...usd, scale: 4, units: '3333' }],
    // From a dollar up, cents are enough.
    ['3', 0, 1000, { ...usd, units: '333' }],
    ['10', 0, 0, { ...usd, units: '0' }],
  ])(
    'keeps the digits of a small average cost: %s units',
    (shares, scale, cost, averageCost) => {
      const [row] = rowsOf([
        position('COIN', 'a', { shares, scale, value: cost, gain: 0 }),
      ]);
      expect(row.averageCost).toEqual(averageCost);
    },
  );

  it('gives no average and marks the sum when one broker sends no cost', () => {
    const [row] = rowsOf([
      position('HTMX', 'a', { value: 1000, gain: 100 }),
      position('HTMX', 'b', { value: 1000, gain: null }),
    ]);
    expect(row.cost).toEqual({ value: 900n, missing: 1 });
    expect(row.averageCost).toBeNull();
  });

  it('keeps what is not known null, never zero', () => {
    const [row] = rowsOf([
      position('KSTL', 'a', { value: null, gain: null, day: null }),
    ]);
    for (const key of ['value', 'cost', 'gain', 'day'] as const) {
      expect(row[key]).toEqual({ value: null, missing: 1 });
    }
  });

  it('keeps a short position apart from a long one', () => {
    expect(
      rowsOf([
        position('HTMX', 'a'),
        position('HTMX', 'b', {}, { side: 'short' }),
      ]).map(({ isShort }) => isShort),
    ).toEqual([false, true]);
  });

  it('shows one price only when its brokers agree', () => {
    const other = { price: { ...usd, units: '101' } };
    const [row] = rowsOf([
      position('HTMX', 'a'),
      position('HTMX', 'b', {}, other),
    ]);
    expect(row.price).toBeNull();
  });

  it('puts all cash in one row that has no cost, gain or day change', () => {
    const cash = { isCash: true, type: 'cash', name: 'Sweep' };
    const [row, ...others] = rowsOf([
      position('SWP', 'a', { value: 500, gain: null, day: null }, cash),
      position('MMF', 'b', { value: 300, gain: null, day: null }, cash),
    ]);
    expect(others).toEqual([]);
    expect(row).toMatchObject({ kind: 'cash', ticker: null, name: 'Sweep' });
    expect(row.value.value).toBe(800n);
    // Nothing is missing from it either: a total with cash is not partial.
    expect(row.gain).toEqual({ value: null, missing: 0 });
    expect(row.day).toEqual({ value: null, missing: 0 });
  });

  it('finds a ticker or a name, in one account or type', () => {
    const positions = [
      position('HTMX', 'a', {}, { type: 'etf' }),
      position('HTMX', 'b', {}, { type: 'etf' }),
      position('ALDR', 'a'),
    ];
    const found = (filter: Partial<Parameters<typeof holdingRows>[1]>) =>
      holdingRows(
        positions,
        { ...everything, ...filter },
        'combined',
        null,
        usd,
      ).map(row => [row.ticker, row.accountIds.join()]);
    expect(found({ search: 'aldr c' })).toEqual([['ALDR', 'a']]);
    expect(found({ search: 'ht' })).toEqual([['HTMX', 'a,b']]);
    positions.push(
      position('USD', 'a', {}, { isCash: true, name: 'US Dollar' }),
    );
    expect(found({ search: 'Cash' })).toEqual([[null, 'a']]);
    expect(found({ accountId: 'b' })).toEqual([['HTMX', 'b']]);
    expect(found({ kind: 'stock' })).toEqual([['ALDR', 'a']]);
  });
});

describe('the day change', () => {
  const late = { on: '2026-12-09', amount: 700, before: 300 };

  it('leaves out what is not priced for the latest day, and counts it', () => {
    const total = totalOf(
      rowsOf([
        position('HTMX', 'a'),
        position('MT50', 'a', { day: late }),
        position('NONE', 'a', { day: null, pricedOn: null }),
      ]),
    );
    expect(total.day).toEqual({ value: 10n, missing: 2 });
    expect(total.dayBase).toBe(990n);
    expect(total.waiting).toBe(1);
  });

  it("keeps Friday's change when one broker dates its price again on Saturday", () => {
    const friday = { on: '2026-12-11', amount: 10, before: 990 };
    const positions = [
      position('HTMX', 'a', { day: friday }),
      position('HTMX', 'b', { day: friday }, { priceAsOf: '2026-12-12' }),
    ];
    expect(latestPriceDay(positions)).toBe('2026-12-11');
    const total = totalOf(rowsOf(positions));
    expect(total.day).toEqual({ value: 20n, missing: 0 });
    expect(total.waiting).toBe(0);
  });

  it('is not held to a day only crypto has a price for', () => {
    const crypto = { type: 'cryptocurrency' };
    const weekend = { on: '2026-12-12', amount: 5, before: 95 };
    const positions = [
      position('HTMX', 'a'),
      position('BTC', 'a', { day: weekend }, crypto),
    ];
    expect(latestPriceDay(positions)).toBe('2026-12-10');
    // Friday's change never takes in Saturday's: it is counted apart.
    const rows = rowsOf(positions);
    const total = totalOf(rows);
    expect(total.day).toEqual({ value: 10n, missing: 1 });
    expect(total.dayBase).toBe(990n);
    expect([total.waiting, total.later.count]).toEqual([0, 1]);
    // Its own row still shows it.
    expect(rows[1].later).toEqual({
      count: 1,
      on: '2026-12-12',
      value: 5n,
      base: 95n,
    });
    expect(latestPriceDay([positions[1]])).toBe('2026-12-12');
  });

  it('keeps a change from an older close out of the day, and shows it since then', () => {
    const positions = [
      position('HTMX', 'a'),
      position(
        'GAP',
        'a',
        {},
        {
          dayChange: {
            on: '2026-12-10',
            since: '2026-12-07',
            sessions: 3,
            amount: money(30),
            previousValue: money(970),
          },
        },
      ),
    ];
    const rows = rowsOf(positions);
    const total = totalOf(rows);
    expect(total.day).toEqual({ value: 10n, missing: 1 });
    expect(total.span).toEqual({
      count: 1,
      since: '2026-12-07',
      value: 30n,
      base: 970n,
    });
    expect(shownDay(rows[1])).toEqual({
      sum: { value: 30n, missing: 0 },
      base: 970n,
      since: '2026-12-07',
    });
  });

  it('counts a holding new to the server, and says why on its row', () => {
    const gap = { reason: 'first-close', firstClose: '2026-12-10' } as const;
    const rows = rowsOf([
      position('HTMX', 'a'),
      position('NEW', 'a', { day: null }, { dayChangeGap: gap }),
    ]);
    expect(totalOf(rows).firsts).toBe(1);
    expect(rows[1].dayGap).toEqual(gap);
  });
});

describe('sortRows', () => {
  it("sorts by the size of the day's move, up or down, and leaves out older changes", () => {
    const day = (amount: number) => ({
      on: '2026-12-10',
      amount,
      before: 1000,
    });
    const rows = rowsOf([
      position('UP', 'a', { day: day(20) }),
      position('DOWN', 'a', { day: day(-50) }),
      position('FLAT', 'a', { day: day(1) }),
      position(
        'OLDER',
        'a',
        {},
        {
          dayChange: {
            on: '2026-12-10',
            since: '2026-12-07',
            sessions: 3,
            amount: money(900),
            previousValue: money(1000),
          },
        },
      ),
    ]);
    const order = (key: 'move' | 'dayPercent') =>
      sortRows(rows, { key, isDescending: true }).map(row => row.ticker);
    expect(order('move')).toEqual(['DOWN', 'UP', 'FLAT', 'OLDER']);
    expect(order('dayPercent')).toEqual(['UP', 'FLAT', 'DOWN', 'OLDER']);
  });

  it('puts what is not known last, whichever way it sorts', () => {
    const rows = rowsOf([
      position('LOW', 'a', { gain: -50 }),
      position('UNKNOWN', 'a', { gain: null }),
      position('HIGH', 'a', { gain: 700 }),
    ]);
    const order = (isDescending: boolean) =>
      sortRows(rows, { key: 'gain', isDescending }).map(row => row.ticker);
    expect(order(true)).toEqual(['HIGH', 'LOW', 'UNKNOWN']);
    expect(order(false)).toEqual(['LOW', 'HIGH', 'UNKNOWN']);
  });
});

describe('groupRows', () => {
  it('splits a security between its accounts, and each group adds up', () => {
    const positions = [
      position('HTMX', 'a', { value: 700 }),
      position('HTMX', 'b', { value: 300 }),
      position('ALDR', 'b', { value: 50 }),
    ];
    const rows = holdingRows(positions, everything, 'account', null, usd);
    expect(
      groupRows(rows, 'account', ['b', 'a', 'empty']).map(group => [
        group.id,
        group.rows.map(row => row.ticker),
        group.total.value.value,
      ]),
    ).toEqual([
      ['b', ['HTMX', 'ALDR'], 350n],
      ['a', ['HTMX'], 700n],
    ]);
  });
});
