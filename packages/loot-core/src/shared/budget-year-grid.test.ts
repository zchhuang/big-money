import { describe, expect, it } from 'vitest';

import type { CategoryGroupEntity } from '#types/models';

import type { MonthCells } from './budget-over-time';
import { buildYearGrid, yearGridMonths } from './budget-year-grid';

const food: CategoryGroupEntity = {
  id: 'food',
  name: 'Food',
  categories: [
    { id: 'eat', name: 'Eating out', group: 'food' },
    { id: 'old', name: 'Old', group: 'food', hidden: true },
  ],
};
const income: CategoryGroupEntity = {
  id: 'income',
  name: 'Income',
  is_income: true,
  categories: [{ id: 'pay', name: 'Pay', group: 'income' }],
};

/** A month in which `eat` spent `spent` of `budgeted`. */
function sheet(month: string, spent: number, budgeted: number): MonthCells {
  return {
    month,
    cells: {
      'sum-amount-eat': 0 - spent,
      'budget-eat': budgeted,
      'total-spent': 0 - spent,
      'total-budgeted': 0 - budgeted,
    },
  };
}

function grid(sheets: MonthCells[], overrides = {}) {
  return buildYearGrid({
    groups: [food, income],
    sheets,
    selected: '2026-12',
    current: '2026-12',
    shown: 6,
    payments: [],
    outsideGroups: new Set(),
    ...overrides,
  });
}

const year = (spent: (index: number) => number, budgeted = 100) =>
  Array.from({ length: 13 }, (_, index) =>
    sheet(
      `20${index < 1 ? '25-12' : `26-${String(index).padStart(2, '0')}`}`,
      spent(index),
      budgeted,
    ),
  );

describe('yearGridMonths', () => {
  it('reads twelve finished months and the one chosen', () => {
    const months = yearGridMonths('2026-12', '2026-12', 6, {
      start: '2020-01',
      end: '2027-12',
    });
    expect(months[0]).toBe('2025-12');
    expect(months.at(-1)).toBe('2026-12');
    expect(months).toHaveLength(13);
  });

  it('reads further back when more months are shown', () => {
    expect(
      yearGridMonths('2026-12', '2026-12', 18, {
        start: '2020-01',
        end: '2027-12',
      })[0],
    ).toBe('2025-06');
  });

  it('starts no earlier than the budget', () => {
    expect(
      yearGridMonths('2026-12', '2026-12', 18, {
        start: '2026-09',
        end: '2027-12',
      }),
    ).toEqual(['2026-09', '2026-10', '2026-11', '2026-12']);
  });
});

describe('buildYearGrid', () => {
  it('shows the months before the one chosen, by category and group', () => {
    const result = grid(year(index => 50 + index));
    expect(result.months).toEqual([
      '2026-06',
      '2026-07',
      '2026-08',
      '2026-09',
      '2026-10',
      '2026-11',
    ]);
    // Income and hidden categories are not spending to show.
    expect(result.groups.map(group => group.id)).toEqual(['food']);
    const [eat] = result.groups[0].categories;
    expect(result.groups[0].categories).toHaveLength(1);
    expect(eat.months.map(entry => entry.spent)).toEqual([
      56, 57, 58, 59, 60, 61,
    ]);
    expect(result.groups[0].months[5]).toEqual({
      month: '2026-11',
      spent: 61,
      budgeted: 100,
    });
  });

  it('flags a category over its budget most months', () => {
    const [eat] = grid(year(index => (index % 2 ? 150 : 80))).groups[0]
      .categories;
    expect(eat.stats.overCount).toBe(6);
    expect(eat.stats.counted).toBe(12);
    expect(eat.stats.usual).toBe(115);
    expect(eat.flags).toEqual(['over']);
  });

  it('flags a category that is rising', () => {
    const [eat] = grid(year(index => (index > 8 ? 90 : 60))).groups[0]
      .categories;
    expect(eat.stats.trend).toBe(50);
    expect(eat.flags).toEqual(['rising']);
  });

  it('flags a budget that is mostly unused', () => {
    const [eat] = grid(year(() => 30)).groups[0].categories;
    expect(eat.stats.usual).toBe(30);
    expect(eat.flags).toEqual(['unused']);
  });

  it('judges only finished months', () => {
    const [eat] = grid(
      year(() => 30),
      {
        selected: '2026-12',
        current: '2026-10',
      },
    ).groups[0].categories;
    expect(eat.stats.counted).toBe(10);
  });

  it('says nothing with too few months', () => {
    const [eat] = grid(year(() => 300).slice(-3)).groups[0].categories;
    expect(eat.stats).toEqual({
      usual: null,
      overCount: 0,
      counted: 2,
      trend: null,
      lastThree: null,
      average: null,
    });
    expect(eat.flags).toEqual([]);
  });

  it('leaves months before the budget began out', () => {
    const sheets = year(() => 30);
    sheets[0] = { month: '2025-12', cells: {} };
    sheets[1] = { month: '2026-01', cells: {} };
    expect(grid(sheets).groups[0].categories[0].stats.counted).toBe(10);
  });

  it('leaves payments kept outside the month out', () => {
    const [eat] = grid(
      year(() => 100),
      {
        payments: [
          { id: 't', date: '2026-11-03', category: 'eat', amount: -70 },
        ],
      },
    ).groups[0].categories;
    expect(eat.months.at(-1)?.spent).toBe(30);
  });

  it('flags a few large months as lumpy, not over', () => {
    const [eat] = grid(year(index => (index === 3 || index === 8 ? 900 : 20)))
      .groups[0].categories;
    expect(eat.stats.usual).toBe(20);
    expect(eat.stats.overCount).toBe(2);
    expect(eat.flags).toEqual(['lumpy']);
  });

  it('calls large months up to the last a change, not a lump', () => {
    const [eat] = grid(year(index => (index > 9 ? 900 : 20))).groups[0]
      .categories;
    expect(eat.flags).not.toContain('lumpy');
  });

  it('still calls it lumpy when the latest of its large months is the last', () => {
    // Trips in March, July and November.
    const [eat] = grid(year(index => ([3, 7, 11].includes(index) ? 400 : 0)))
      .groups[0].categories;
    expect(eat.stats.usual).toBe(0);
    expect(eat.flags).toEqual(['lumpy']);
  });

  it('does not call a budget unused when the year spends it', () => {
    // A bill of 300 every third month, budgeted 100 a month.
    const [eat] = grid(year(index => (index % 3 === 2 ? 300 : 0))).groups[0]
      .categories;
    expect(eat.stats.usual).toBe(0);
    expect(eat.stats.average).toBe(100);
    expect(eat.flags).not.toContain('unused');
  });

  it('judges a category from its first budget or spending', () => {
    const sheets = year(index => (index > 9 ? 75 : 0)).map(entry =>
      entry.month < '2026-10'
        ? { ...entry, cells: { ...entry.cells, 'budget-eat': 0 } }
        : entry,
    );
    const [eat] = grid(sheets).groups[0].categories;
    expect(eat.stats.counted).toBe(2);
    expect(eat.flags).toEqual([]);
  });

  it('gives a group kept outside the month no flags', () => {
    const [eat] = grid(
      year(() => 300),
      {
        outsideGroups: new Set(['food']),
      },
    ).groups[0].categories;
    expect(eat.flags).toEqual([]);
  });
});
