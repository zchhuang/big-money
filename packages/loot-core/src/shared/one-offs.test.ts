import { describe, expect, it } from 'vitest';

import type { CategoryGroupEntity } from '#types/models';

import { buildOverTime, REST } from './budget-over-time';
import {
  buildOneOffsTally,
  getLeftOutIds,
  getOneOffsQuery,
  leaveOutOfMonths,
} from './one-offs';
import type { OneOffRow } from './one-offs';

const groups: CategoryGroupEntity[] = [
  {
    id: 'car',
    name: 'Car',
    categories: [{ id: 'repairs', name: 'Repairs', group: 'car' }],
  },
  {
    id: 'out',
    name: 'Outside the month',
    categories: [
      { id: 'one', name: 'One-offs', group: 'out' },
      { id: 'moved', name: 'Moved to investments', group: 'out' },
    ],
  },
];

function row(
  id: string,
  date: string,
  category: string,
  amount: number,
  transfer: string | null = null,
): OneOffRow {
  return { id, date, category, amount, payee: null, notes: null, transfer };
}

describe('buildOneOffsTally', () => {
  it('counts the group and the sorted payments by category and month', () => {
    const tally = buildOneOffsTally({
      year: '2026',
      groups,
      outside: new Set(['out']),
      sorted: { fix: 'oneOff', rent: 'usual', tyres: 'yearly' },
      rows: [
        row('tv', '2026-03-09', 'one', -84000),
        row('ira', '2026-04-01', 'moved', -500000, 'other-side'),
        row('fix', '2026-02-14', 'repairs', -90000),
        row('back', '2026-03-20', 'one', 4000),
        // Not the tally's: usual, yearly, another year.
        row('rent', '2026-02-01', 'repairs', -1000),
        row('tyres', '2026-05-01', 'repairs', -2000),
        row('old', '2025-12-30', 'one', -3000),
      ],
    });
    expect(tally).toMatchObject({
      total: 670000,
      spent: 170000,
      moved: 500000,
    });
    expect(
      tally.categories.map(({ id, name, groupName, months, total }) => ({
        id,
        name,
        groupName,
        months: months.flatMap((value, index) =>
          value ? [[index, value]] : [],
        ),
        total,
      })),
    ).toEqual([
      {
        id: 'one',
        name: 'One-offs',
        groupName: 'Outside the month',
        months: [[2, 80000]],
        total: 80000,
      },
      {
        id: 'moved',
        name: 'Moved to investments',
        groupName: 'Outside the month',
        months: [[3, 500000]],
        total: 500000,
      },
      {
        id: 'repairs',
        name: 'Repairs',
        groupName: 'Car',
        months: [[1, 90000]],
        total: 90000,
      },
    ]);
    expect(
      tally.payments.map(({ id, kind, isSortedOnly }) => [
        id,
        kind,
        isSortedOnly,
      ]),
    ).toEqual([
      ['tv', 'spent', false],
      ['ira', 'moved', false],
      ['fix', 'spent', true],
      ['back', 'spent', false],
    ]);
  });

  it('counts a payment sorted as moved as moved, transfer or not', () => {
    const tally = buildOneOffsTally({
      year: '2026',
      groups,
      outside: new Set(),
      sorted: { brokerage: 'moved' },
      rows: [row('brokerage', '2026-06-01', 'repairs', -100000)],
    });
    expect(tally).toMatchObject({ total: 100000, spent: 0, moved: 100000 });
  });
});

describe('getOneOffsQuery', () => {
  it('reads nothing when there is no group and nothing sorted to tally', () => {
    expect(
      getOneOffsQuery('2026', new Set(), { a: 'usual', b: 'yearly' }),
    ).toBeNull();
    expect(getOneOffsQuery('2026', new Set(['one']), {})).not.toBeNull();
    expect(getOneOffsQuery('2026', new Set(), { a: 'oneOff' })).not.toBeNull();
  });
});

describe('getLeftOutIds', () => {
  it('keeps every sorted payment that is not usual', () => {
    expect(
      getLeftOutIds({ d: 'moved', a: 'usual', c: 'yearly', b: 'oneOff' }),
    ).toEqual(['b', 'c', 'd']);
  });
});

describe('leaveOutOfMonths', () => {
  // Home spent 300 of 500 and Clothing is 60 over; the group outside the
  // month spent 5,840 of nothing and is 5,840 over.
  const budget = buildOverTime({
    budgetType: 'envelope',
    groups: [
      {
        id: 'home',
        name: 'Home',
        categories: [
          { id: 'food', name: 'Food', group: 'home' },
          { id: 'clothing', name: 'Clothing', group: 'home' },
        ],
      },
      {
        id: 'out',
        name: 'Outside the month',
        categories: [{ id: 'one', name: 'One-offs', group: 'out' }],
      },
    ],
    sheets: [
      {
        month: '2026-12',
        cells: {
          'sum-amount-food': -21000,
          'budget-food': 47000,
          'leftover-food': 26000,
          'sum-amount-clothing': -9000,
          'budget-clothing': 3000,
          'leftover-clothing': -6000,
          'group-sum-amount-home': -30000,
          'group-budget-home': 50000,
          'sum-amount-one': -584000,
          'leftover-one': -584000,
          'group-sum-amount-out': -584000,
          'total-spent': -614000,
          'total-budgeted': -50000,
        },
      },
    ],
    selected: '2026-12',
    current: '2026-12',
  });
  const groupOf = new Map([
    ['food', 'home'],
    ['clothing', 'home'],
    ['one', 'out'],
  ]);

  it('is the same budget when nothing is outside the month', () => {
    expect(
      leaveOutOfMonths(budget, { groups: new Set(), payments: [] }, groupOf),
    ).toBe(budget);
  });

  it('takes the group and sorted payments out of the month, its bars and Cover', () => {
    expect(budget.overspent.map(({ id }) => id)).toEqual(['one', 'clothing']);
    const left = leaveOutOfMonths(
      budget,
      {
        groups: new Set(['out']),
        payments: [
          { id: 't', date: '2026-12-03', category: 'food', amount: -20000 },
          { id: 'u', date: '2026-11-03', category: 'food', amount: -500 },
        ],
      },
      groupOf,
    );
    expect(left.months[0]).toMatchObject({ spent: 10000, budgeted: 50000 });
    expect(left.months[0].byGroup).toEqual({ home: 10000, [REST]: 0 });
    expect(left.named.map(({ id }) => id)).toEqual(['home']);
    expect(left.overspent.map(({ id }) => id)).toEqual(['clothing']);
    // "Where it went" still has the group, for its own row.
    expect(left.groups.map(({ id }) => id)).toEqual(['home', 'out']);
  });
});
