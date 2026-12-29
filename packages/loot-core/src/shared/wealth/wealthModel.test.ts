import { describe, expect, it } from 'vitest';

import {
  addUp,
  alignTransfers,
  ASSET_CLASSES,
  buildSeries,
  changeSince,
  classifyAccount,
  coversRange,
  joinsSince,
  LIABILITY_CLASSES,
  monthStart,
  percentChange,
  periodStart,
  rangeStart,
  summarizeClasses,
  summarizeTotal,
} from './wealthModel';
import type { LedgerDay, TransferLeg, WealthAccount } from './wealthModel';

const TODAY = '2026-12-15';

function account(
  id: string,
  days: Array<[date: string, amount: number, opening?: number]>,
  patch: Partial<WealthAccount> = {},
): WealthAccount {
  const rows = days.map(([date, amount, opening = 0]) => ({
    account: id,
    date,
    amount,
    opening,
  }));
  return {
    id,
    name: id,
    closed: false,
    class: 'cash',
    isLinked: true,
    balance: rows.reduce((total, row) => total + row.amount, 0),
    isPartial: false,
    hasHistory: true,
    openedOn: rows.find(row => row.opening !== 0)?.date ?? null,
    knownFrom: null,
    continuedBy: null,
    endedOn: null,
    disagreement: null,
    maybeSameAs: [],
    lastChangedOn: rows.at(-1)?.date ?? null,
    wholeMoves: [],
    days: rows,
    ...patch,
  };
}

const checking = account('checking', [
  ['2026-10-01', 500_00, 500_00],
  ['2026-12-02', 120_00],
]);
const brokerage = account(
  'brokerage',
  [
    ['2026-12-05', 9_000_00, 9_000_00],
    ['2026-12-12', 80_00],
  ],
  { class: 'investment' },
);
const card = account(
  'card',
  [
    ['2026-10-01', -200_00, -200_00],
    ['2026-12-10', -45_00],
  ],
  { class: 'card' },
);
const loan = account('loan', [['2026-10-01', -4_000_00, -4_000_00]], {
  class: 'loan',
  hasHistory: false,
});

describe('classifyAccount', () => {
  const byHand = { linkedTypes: [], chosen: undefined, name: 'Fixture' };
  it('believes the bank over a choice made before the account was connected', () => {
    expect(
      classifyAccount({
        linkedTypes: ['credit_card'],
        chosen: 'cash',
        name: 'Fixture 401k',
        isOffBudget: false,
        startedOwed: false,
      }),
    ).toBe('card');
  });
  it('takes the choice for an account kept by hand, and ignores an unknown one', () => {
    const base = {
      linkedTypes: [],
      name: 'Fixture',
      isOffBudget: true,
      startedOwed: false,
    };
    expect(classifyAccount({ ...base, chosen: 'investment' })).toBe(
      'investment',
    );
    expect(classifyAccount({ ...base, chosen: 'yacht' })).toBe('other');
  });
  it('guesses from the budget and the sign otherwise', () => {
    const guess = (isOffBudget: boolean, startedOwed: boolean) =>
      classifyAccount({ ...byHand, isOffBudget, startedOwed });
    expect(guess(false, false)).toBe('cash');
    expect(guess(false, true)).toBe('card');
    expect(guess(true, false)).toBe('other');
    expect(guess(true, true)).toBe('loan');
  });
  it.each([
    ['Fixture 401k', 'investment'],
    ['Old 401(k)', 'investment'],
    ['School 403(b)', 'investment'],
    ['Rollover IRA', 'investment'],
    ['roth', 'investment'],
    ['Family HSA', 'investment'],
    ['Joint Brokerage', 'investment'],
    // A person, and words that only hold the letters.
    ["Ira's car", 'other'],
    ['Mirage', 'other'],
    ['Philip Roth Checking', 'other'],
    ['Roth family savings', 'other'],
    ['Growth fund shares', 'other'],
  ])('reads the name %s as %s', (name, expected) => {
    const account = { ...byHand, name, isOffBudget: true, startedOwed: false };
    expect(classifyAccount(account)).toBe(expected);
    expect(classifyAccount({ ...account, chosen: 'cash' })).toBe('cash');
  });
  it.each([
    ['House Asset', 'property'],
    ['Lake home', 'property'],
    ['Downtown condo', 'property'],
    ['Rental property', 'property'],
    ['Real estate', 'property'],
    ['Land in Vermont', 'property'],
    ['Townhouse', 'property'],
    // Words that only hold the letters, and a bank account.
    ['Homestead fund', 'other'],
    ['Landscaping budget', 'other'],
    ['Home savings', 'other'],
  ])('reads the off-budget name %s as %s', (name, expected) => {
    const account = { ...byHand, name, isOffBudget: true, startedOwed: false };
    expect(classifyAccount(account)).toBe(expected);
    expect(classifyAccount({ ...account, chosen: 'other' })).toBe('other');
  });
  it('keeps a home loan a loan and a house fund on budget cash', () => {
    const home = { ...byHand, name: 'Home equity line' };
    expect(
      classifyAccount({ ...home, isOffBudget: true, startedOwed: true }),
    ).toBe('loan');
    expect(
      classifyAccount({
        ...home,
        name: 'House fund',
        isOffBudget: false,
        startedOwed: false,
      }),
    ).toBe('cash');
  });
  it('takes property as a choice', () => {
    expect(
      classifyAccount({
        ...byHand,
        chosen: 'property',
        isOffBudget: false,
        startedOwed: false,
      }),
    ).toBe('property');
  });
  it('keeps a loan from a 401(k) a loan', () => {
    expect(
      classifyAccount({
        ...byHand,
        name: '401k loan',
        isOffBudget: true,
        startedOwed: true,
      }),
    ).toBe('loan');
  });
});

describe('changes', () => {
  const since = monthStart(TODAY);

  it('never counts an account being added as a gain', () => {
    expect(since).toBe('2026-11-30');
    expect(changeSince(brokerage, since, TODAY)).toBe(80_00);
    expect(changeSince(checking, '2026-09-30', TODAY)).toBe(120_00);
  });

  it('keeps an unknown balance or past unknown, and counts it', () => {
    const unread = account('unread', [], { balance: null });
    expect(changeSince(loan, since, TODAY)).toBeNull();
    expect(changeSince(unread, since, TODAY)).toBeNull();
    expect(summarizeTotal([checking, loan, unread], since, TODAY)).toEqual({
      balance: { value: 620_00 - 4_000_00, unknown: 1 },
      change: { value: 120_00, unknown: 2 },
    });
    expect(addUp([null])).toEqual({ value: null, unknown: 1 });
    expect(addUp([])).toEqual({ value: 0, unknown: 0 });
  });

  it('gives classes that add up to the whole, balance and change', () => {
    const accounts = [checking, brokerage, card, loan];
    const total = summarizeTotal(accounts, since, TODAY);
    const classes = [
      ...summarizeClasses(accounts, ASSET_CLASSES, since, TODAY),
      ...summarizeClasses(accounts, LIABILITY_CLASSES, since, TODAY),
    ];
    expect(classes.map(entry => entry.class)).toEqual([
      'cash',
      'investment',
      'card',
      'loan',
    ]);
    expect(addUp(classes.map(entry => entry.balance.value)).value).toBe(
      total.balance.value,
    );
    expect(total.change.value).toBe(120_00 + 80_00 - 45_00);
    expect(addUp(classes.map(entry => entry.change.value)).value).toBe(
      total.change.value,
    );
  });

  it('counts a closed, empty account without listing it', () => {
    const closed = account(
      'closed',
      [
        ['2026-10-01', 70_00, 70_00],
        ['2026-12-03', -70_00],
      ],
      { closed: true },
    );
    const [cash] = summarizeClasses(
      [checking, closed],
      ASSET_CLASSES,
      since,
      TODAY,
    );
    expect(cash.accounts.map(entry => entry.id)).toEqual(['checking']);
    expect(cash.change.value).toBe(50_00);
    expect(summarizeClasses([closed], LIABILITY_CLASSES, since, TODAY)).toEqual(
      [],
    );
  });
});

describe('summarizeClasses joins', () => {
  const day = (id: string, date: string, patch: Partial<WealthAccount> = {}) =>
    account(id, [[date, 500_00, 500_00]], patch);

  it('names the accounts a class counts from later than the rest', () => {
    const classes = summarizeClasses(
      [
        day('checking', '2026-10-01'),
        day('old', '2026-10-01', { class: 'investment' }),
        day('roth', '2026-12-05', { class: 'investment' }),
      ],
      ASSET_CLASSES,
      '2026-11-30',
      TODAY,
    );
    expect(classes.map(entry => [entry.class, entry.joins])).toEqual([
      ['cash', []],
      ['investment', [{ date: '2026-12-05', names: ['roth'] }]],
    ]);
  });
});

describe('alignTransfers', () => {
  const days: LedgerDay[] = [
    { account: 'a', date: '2026-12-10', amount: -100, opening: 0 },
    { account: 'b', date: '2026-12-13', amount: 100, opening: 0 },
  ];
  const legs: TransferLeg[] = [
    {
      id: '1',
      transfer_id: '2',
      account: 'a',
      date: '2026-12-10',
      amount: -100,
    },
    {
      id: '2',
      transfer_id: '1',
      account: 'b',
      date: '2026-12-13',
      amount: 100,
    },
  ];
  const totalOn = (rows: LedgerDay[], date: string) =>
    rows
      .filter(row => row.date <= date)
      .reduce((total, row) => total + row.amount, 0);

  it('holds the total still while money is between two accounts', () => {
    expect(totalOn(days, '2026-12-11')).toBe(-100);
    const aligned = alignTransfers(days, legs, TODAY);
    expect(totalOn(aligned, '2026-12-11')).toBe(0);
    expect(totalOn(aligned, TODAY)).toBe(0);
    expect(
      totalOn(
        aligned.filter(row => row.account === 'a'),
        TODAY,
      ),
    ).toBe(-100);
  });

  it('leaves a transfer whose other side is still to come', () => {
    const aligned = alignTransfers([days[0]], legs, '2026-12-11');
    expect(aligned).toEqual([days[0]]);
  });
});

describe('buildSeries', () => {
  it('marks when an account was added, and everything before as partial', () => {
    const { points, joins } = buildSeries(
      [checking, brokerage],
      '2026-12-01',
      TODAY,
    );
    const on = (date: string) => points.find(point => point.date === date);
    expect(points).toHaveLength(15);
    expect(on('2026-12-01')).toEqual({
      date: '2026-12-01',
      value: 500_00,
      isPartial: true,
      change: null,
    });
    expect(on('2026-12-04')?.isPartial).toBe(true);
    expect(on('2026-12-05')).toEqual({
      date: '2026-12-05',
      value: 9_620_00,
      isPartial: false,
      // What was only added is no gain.
      change: 0,
    });
    expect(points.at(-1)?.value).toBe(9_700_00);
    expect(joins).toEqual([{ date: '2026-12-05', names: ['brokerage'] }]);
  });

  it('takes weekly points over a year, ending today, and keeps added days', () => {
    const { points } = buildSeries([checking, brokerage], '2025-12-15', TODAY);
    expect(points.length).toBeLessThan(60);
    expect(points.at(-1)).toMatchObject({ date: TODAY, value: 9_700_00 });
    expect(points.some(point => point.date === '2026-12-05')).toBe(true);
  });

  it('leaves out an account whose balance is unknown', () => {
    const unread = { ...brokerage, balance: null };
    const { points, joins } = buildSeries(
      [checking, unread],
      '2026-12-01',
      TODAY,
    );
    expect(points.at(-1)).toMatchObject({ value: 620_00, isPartial: false });
    expect(joins).toEqual([]);
  });
});

describe('joinsSince', () => {
  it('names the accounts added after the start, by the day', () => {
    const roth = account('roth', [['2026-12-05', 40_00, 40_00]]);
    expect(
      joinsSince([checking, brokerage, card, roth], '2026-11-30', TODAY),
    ).toEqual([{ date: '2026-12-05', names: ['brokerage', 'roth'] }]);
    // Added on the first day of the range: it counts for all of it.
    expect(joinsSince([checking, card], '2026-10-01', TODAY)).toEqual([]);
    expect(joinsSince([brokerage], '2026-12-05', TODAY)).toEqual([]);
  });

  it('leaves out one whose balance is unknown: no change counts it', () => {
    expect(
      joinsSince([{ ...brokerage, balance: null }], '2026-11-30', TODAY),
    ).toEqual([]);
  });
});

describe('ranges', () => {
  it('starts the same day a month back, or the last one that month has', () => {
    expect(rangeStart('1M', TODAY, '2020-01-01')).toBe('2026-11-15');
    expect(rangeStart('1M', '2026-03-31', '2020-01-01')).toBe('2026-02-28');
    expect(rangeStart('1Y', TODAY, '2020-01-01')).toBe('2025-12-15');
  });
  it('never starts before the first row', () => {
    expect(rangeStart('1Y', TODAY, '2026-10-01')).toBe('2026-10-01');
    expect(rangeStart('All', TODAY, '2026-10-01')).toBe('2026-10-01');
    expect(rangeStart('All', TODAY, null)).toBe(TODAY);
  });
});

describe('percentChange', () => {
  const first = { date: '2026-12-01', value: 1_000_00, isPartial: false };
  it('compares with a whole, positive start only', () => {
    const change = { value: 164_00, unknown: 0 };
    expect(percentChange(change, first)).toBe(16.4);
    expect(percentChange(change, { ...first, isPartial: true })).toBeNull();
    expect(percentChange(change, { ...first, value: -5 })).toBeNull();
    expect(percentChange({ ...change, unknown: 1 }, first)).toBeNull();
  });
});

describe('coversRange', () => {
  it('is true only when the history goes back that far', () => {
    expect(coversRange('1Y', '2026-12-15', '2025-01-01')).toBe(true);
    expect(coversRange('1Y', '2026-12-15', '2026-10-01')).toBe(false);
    expect(coversRange('1M', '2026-12-15', '2026-10-01')).toBe(true);
    expect(coversRange('1M', '2026-12-15', null)).toBe(false);
  });
});

describe('days and weeks', () => {
  it('starts a day, seven days and a month before their first day', () => {
    expect(periodStart('day', '2026-12-01')).toBe('2026-11-30');
    expect(periodStart('week', '2026-12-05')).toBe('2026-11-28');
    expect(periodStart('month', TODAY)).toBe('2026-11-30');
    expect(rangeStart('1W', TODAY, '2020-01-01')).toBe('2026-12-08');
    expect(rangeStart('1W', TODAY, '2026-12-12')).toBe('2026-12-12');
  });

  it('gives each point its change, which add up to the change of the range', () => {
    const since = '2026-12-01';
    const { points } = buildSeries([checking, brokerage], since, TODAY);
    expect(points[0].change).toBeNull();
    expect(points.reduce((sum, { change }) => sum + (change ?? 0), 0)).toBe(
      summarizeTotal([checking, brokerage], since, TODAY).change.value,
    );
  });

  it('does not take a market move of a month for the last day of it', () => {
    const monthly = {
      ...checking,
      wholeMoves: [{ from: '2026-11-30', to: TODAY }],
    };
    expect(changeSince(monthly, '2026-12-14', TODAY)).toBeNull();
    expect(changeSince(monthly, '2026-12-08', TODAY)).toBeNull();
    expect(changeSince(monthly, '2026-11-30', TODAY)).toBe(
      changeSince(checking, '2026-11-30', TODAY),
    );
    expect(buildSeries([monthly], '2026-12-13', TODAY).points.at(-1)).toEqual(
      expect.objectContaining({ change: null }),
    );
  });
});
