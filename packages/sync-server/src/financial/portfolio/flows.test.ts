import { describe, expect, it } from 'vitest';

import {
  coversPeriod,
  datedBetween,
  moneyAdded,
  moneyMoved,
  recordsOf,
} from './flows';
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

describe('the records of a period', () => {
  const covered: ActivityCoverage = {
    source,
    from: '2026-12-01',
    to: '2026-12-14',
    refusedOn: ['2026-12-09', '2026-12-12'],
    readAt: '2026-12-14T22:00:00Z',
  };

  it('are those after the first day and up to the last, each once', () => {
    const records = ['12', '09', '11', '10', '11'].map((day, index) =>
      record({ date: `2026-12-${day}`, ...money(String(10 ** index)) }),
    );
    const between = datedBetween(
      recordsOf(records, source),
      '2026-12-09',
      '2026-12-11',
    );
    expect(moneyAdded(between, securities, usd)).toBe(11_100n);
    expect(moneyAdded([], securities, usd)).toBe(0n);
  });

  it('leave out another connection and what its source no longer reports', () => {
    const kept = record({});
    expect(
      recordsOf(
        [
          kept,
          record({ source: { provider: 'fixture', connectionId: 'two' } }),
          record({
            missing: { version: 2, observedAt: '2026-12-12T00:00:00Z' },
          }),
        ],
        source,
      ),
    ).toEqual([kept]);
  });

  it('do not say what was added when one cannot be told apart', () => {
    expect(
      moneyAdded([record({}), record({ type: 'other' })], securities, usd),
    ).toBeNull();
  });

  it.each<[string, ActivityCoverage | undefined, boolean]>([
    ['read for all of it', covered, true],
    ['never read', undefined, false],
    ['read from a later day', { ...covered, from: '2026-12-11' }, false],
    ['not read up to the last day', { ...covered, to: '2026-12-10' }, false],
    [
      'read with one of those days refused',
      { ...covered, refusedOn: ['2026-12-11'] },
      false,
    ],
    [
      'read with one of an unknown day refused',
      { ...covered, refusedOn: [null] },
      false,
    ],
    [
      'read before the holdings were',
      { ...covered, readAt: '2026-12-11T21:59:59Z' },
      false,
    ],
  ])('count only when activity was %s', (_case, coverage, expected) => {
    expect(
      coversPeriod(
        coverage,
        { from: '2026-12-10', to: '2026-12-11' },
        '2026-12-11T22:00:00Z',
      ),
    ).toBe(expected);
  });
});
