import { describe, expect, it } from 'vitest';

import type { CategoryGroupEntity } from '#types/models';

import { buildOneOffsTally, getLeftOutIds, getOneOffsQuery } from './one-offs';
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
