import { describe, expect, it } from 'vitest';

import { moneyAdded, moneyMoved } from './flows';
import type { Activity, ActivityCoverage, Security } from './models';

// docs/big-money/FINANCIAL_DATA.md, Money added.
const usd = { code: 'USD', scale: 2 };
const source = { provider: 'fixture', connectionId: 'one' };
const securities = new Map<string, Security>(
  (['fund', 'cash'] as const).map(id => [
    id,
    {
      id,
      name: id,
      ticker: null,
      figi: null,
      type: id === 'cash' ? 'cash' : 'etf',
      subtype: null,
      isCashEquivalent: id === 'cash',
      closePrice: null,
      closePriceAsOf: null,
    },
  ]),
);
function record(patch: Partial<Activity>): Activity {
  return {
    id: 'record',
    accountId: 'account',
    securityId: null,
    date: '2026-12-10',
    type: 'cash',
    subtype: 'deposit',
    quantity: { units: '0', scale: 0 },
    price: null,
    amount: { ...usd, minor: '100000' },
    fees: null,
    description: '',
    version: 1,
    source,
    missing: null,
    ...patch,
  };
}
const shares = (units: string, price: string | null) => ({
  securityId: 'fund',
  quantity: { units, scale: 0 },
  price: price === null ? null : { code: 'USD', units: price, scale: 2 },
});
const money = (minor: string) => ({ amount: { ...usd, minor } });

describe('moneyMoved', () => {
  it.each<[string, Partial<Activity>, bigint | null]>([
    ['a deposit', {}, 100_000n],
    ['a withdrawal', { subtype: 'withdrawal', ...money('-2500') }, -2500n],
    ['a dividend', { subtype: 'dividend' }, 0n],
    ['interest', { subtype: 'interest' }, 0n],
    ['cash with no subtype', { subtype: null }, null],
    ['a pending credit', { subtype: 'pending credit' }, null],
    ['a subtype nobody knows', { subtype: 'bonus' }, null],
    ['a buy', { type: 'buy', subtype: 'buy', ...money('-5000') }, 0n],
    [
      'a 401(k) contribution that buys shares',
      { type: 'buy', subtype: 'contribution', ...money('-5000') },
      5000n,
    ],
    [
      'a distribution that sells shares',
      { type: 'sell', subtype: 'distribution', ...money('5000') },
      -5000n,
    ],
    ['a fee', { type: 'fee', subtype: 'management fee' }, 0n],
    [
      'a split',
      { type: 'transfer', subtype: 'split', ...shares('5', '100') },
      0n,
    ],
    [
      'cash transferred in',
      { type: 'transfer', subtype: 'transfer', securityId: 'cash' },
      100_000n,
    ],
    [
      'shares transferred in',
      {
        type: 'transfer',
        subtype: 'transfer',
        ...shares('3', '1050'),
        ...money('0'),
      },
      3150n,
    ],
    [
      'shares transferred out, whatever sign the amount has',
      {
        type: 'transfer',
        subtype: 'transfer',
        ...shares('-3', '0'),
        ...money('3150'),
      },
      -3150n,
    ],
    [
      'shares moved with no price and no amount',
      {
        type: 'transfer',
        subtype: 'transfer',
        ...shares('3', null),
        ...money('0'),
      },
      null,
    ],
    ['an adjustment', { type: 'transfer', subtype: 'adjustment' }, null],
    ['another kind of record', { type: 'other' }, null],
    [
      'a deposit in another currency',
      { amount: { code: 'EUR', scale: 2, minor: '100' } },
      null,
    ],
    [
      'a deposit with sub-cent digits',
      { amount: { code: 'USD', scale: 4, minor: '100050' } },
      1001n,
    ],
  ])('reads %s', (_case, patch, expected) => {
    expect(moneyMoved(record(patch), securities, usd)).toBe(expected);
  });
});

describe('moneyAdded', () => {
  const covered: ActivityCoverage = {
    source,
    from: '2026-12-01',
    to: '2026-12-14',
    refusedOn: ['2026-12-09', '2026-12-12'],
    readAt: '2026-12-14T22:00:00Z',
  };
  const step = {
    after: '2026-12-09',
    upTo: '2026-12-11',
    heldAt: '2026-12-11T22:00:00Z',
    isFirstStep: false,
    change: { cash: null, securities: new Set<string>() },
  };
  const between = (
    activity: Activity[],
    coverage: ActivityCoverage | undefined = covered,
    range = step,
  ) => moneyAdded(activity, coverage, securities, usd, range);

  it('adds what moved after the first day and up to the last', () => {
    expect(
      between([
        record({ date: '2026-12-09', ...money('1') }),
        record({ date: '2026-12-10', ...money('20') }),
        record({ date: '2026-12-11', ...money('300') }),
        record({ date: '2026-12-12', ...money('4000') }),
      ]),
    ).toBe(320n);
  });

  it('is a known zero when those days were read and nothing moved', () => {
    expect(between([])).toBe(0n);
  });

  it.each([
    ['activity never read', undefined],
    ['activity read from a later day', { ...covered, from: '2026-12-11' }],
    ['activity not read up to the last day', { ...covered, to: '2026-12-10' }],
    [
      'a record of those days refused',
      { ...covered, refusedOn: ['2026-12-11'] },
    ],
    ['a record of an unknown day refused', { ...covered, refusedOn: [null] }],
    [
      'activity read before the holdings were',
      { ...covered, readAt: '2026-12-11T21:59:59Z' },
    ],
  ])('is unknown with %s', (_case, coverage) => {
    expect(moneyAdded([], coverage, securities, usd, step)).toBeNull();
  });

  it("is unknown from an account's first day when money moved or activity was not read on it", () => {
    const first = { ...step, isFirstStep: true };
    const deposit = record({ date: '2026-12-09' });
    const trade = record({ date: '2026-12-09', type: 'buy', subtype: 'buy' });
    expect(between([deposit], covered, first)).toBeNull();
    const read = { ...covered, refusedOn: [] };
    expect(between([trade], read, first)).toBe(0n);
    // `covered` had one refused on that first day.
    expect(between([trade], covered, first)).toBeNull();
    expect(between([], { ...covered, from: '2026-12-10' }, first)).toBeNull();
  });

  it('is unknown when one record cannot be told apart', () => {
    expect(between([record({}), record({ type: 'other' })])).toBeNull();
  });

  it("leaves out another connection's records and those no longer reported", () => {
    expect(
      between([
        record({}),
        record({ source: { provider: 'fixture', connectionId: 'two' } }),
        record({ missing: { version: 2, observedAt: '2026-12-12T00:00:00Z' } }),
      ]),
    ).toBe(100_000n);
  });
});
