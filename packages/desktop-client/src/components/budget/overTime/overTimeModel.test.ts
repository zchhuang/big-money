import type { CategoryGroupEntity } from '@actual-app/core/types/models';
import { describe, expect, it } from 'vitest';

import { buildOverTime, monthWindow, REST } from './overTimeModel';
import type { MonthCells } from './overTimeModel';

type Cell = [spent: number, budgeted: number, left?: number];

function group(
  id: string,
  categories: Array<{ id: string; hidden?: boolean }> = [{ id: `${id}-1` }],
  patch: Partial<CategoryGroupEntity> = {},
): CategoryGroupEntity {
  return {
    id,
    name: id,
    categories: categories.map(entry => ({
      name: entry.id,
      group: id,
      ...entry,
    })),
    ...patch,
  };
}

const income = group('income', [{ id: 'pay' }], { is_income: true });

/** A month's sheet as the envelope budget writes it. */
function sheet(
  month: string,
  groups: CategoryGroupEntity[],
  figures: Record<string, Cell>,
  extra: Record<string, number> = {},
): MonthCells {
  const cells: Record<string, number> = {};
  let spent = 0;
  let budgeted = 0;
  for (const { id, categories = [] } of groups) {
    const total = [0, 0, 0];
    for (const category of categories) {
      const [out, given, left = given - out] = figures[category.id] ?? [0, 0];
      cells[`sum-amount-${category.id}`] = -out;
      cells[`budget-${category.id}`] = given;
      cells[`leftover-${category.id}`] = left;
      total[0] += out;
      total[1] += given;
      total[2] += left;
    }
    cells[`group-sum-amount-${id}`] = -total[0];
    cells[`group-budget-${id}`] = total[1];
    cells[`group-leftover-${id}`] = total[2];
    spent += total[0];
    budgeted += total[1];
  }
  return {
    month,
    cells: {
      ...cells,
      'total-spent': -spent,
      'total-budgeted': -budgeted,
      ...extra,
    },
  };
}

describe('monthWindow', () => {
  const bounds = { start: '2025-01', end: '2027-12' };

  it('holds still while a month inside it is chosen', () => {
    const months = monthWindow('2026-12', '2026-12', bounds);
    expect(months).toHaveLength(7);
    expect([months.at(0), months.at(-1)]).toEqual(['2026-06', '2026-12']);
    expect(monthWindow('2026-06', '2026-12', bounds)).toEqual(months);
  });

  it('ends at a month outside it, within the budget', () => {
    expect(monthWindow('2027-02', '2026-12', bounds).at(-1)).toBe('2027-02');
    expect(monthWindow('2026-05', '2026-12', bounds).at(-1)).toBe('2026-05');
    expect(monthWindow('2025-03', '2026-12', bounds)).toEqual([
      '2025-01',
      '2025-02',
      '2025-03',
    ]);
  });
});

describe('buildOverTime', () => {
  const food = group('food', [{ id: 'groceries' }, { id: 'eating-out' }]);
  const base = {
    budgetType: 'envelope',
    selected: '2026-12',
    current: '2026-12',
  } as const;

  it('turns the sheet into positive spending, with its own totals', () => {
    const {
      months,
      groups,
      income: received,
      available,
    } = buildOverTime({
      ...base,
      groups: [food, income],
      sheets: [
        sheet('2026-11', [food], { groceries: [300_00, 400_00] }),
        sheet(
          '2026-12',
          [food],
          { groceries: [120_00, 450_00], 'eating-out': [80_00, 50_00] },
          { 'total-income': 4_210_00, 'to-budget': 215_00 },
        ),
      ],
    });
    expect(
      months.map(({ month, spent, budgeted, isSoFar }) => [
        month,
        spent,
        budgeted,
        isSoFar,
      ]),
    ).toEqual([
      ['2026-11', 300_00, 400_00, false],
      ['2026-12', 200_00, 500_00, true],
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0].categories[1]).toEqual({
      id: 'eating-out',
      name: 'eating-out',
      spent: 80_00,
      budgeted: 50_00,
      left: -30_00,
      rollsOver: false,
      isOverspent: true,
    });
    expect([received, available]).toEqual([4_210_00, 215_00]);
  });

  it('starts at the first month with a record, never with empty ones', () => {
    const { months } = buildOverTime({
      ...base,
      groups: [food],
      sheets: [
        sheet('2026-09', [food], {}),
        sheet('2026-10', [food], { groceries: [5_00, 0] }),
        sheet('2026-11', [food], {}),
        sheet('2026-12', [food], {}),
      ],
    });
    expect(months.map(({ month }) => month)).toEqual([
      '2026-10',
      '2026-11',
      '2026-12',
    ]);
  });

  it('folds the groups past the sixth color, and adds up to the total', () => {
    const groups = Array.from({ length: 8 }, (_, index) => group(`g${index}`));
    const figures = Object.fromEntries(
      groups.map(({ id }, index) => [`${id}-1`, [index + 1, 10] as Cell]),
    );
    const result = buildOverTime({
      ...base,
      groups,
      sheets: [sheet('2026-12', groups, figures)],
    });
    expect(result.named.map(({ id }) => id)).toEqual([
      'g0',
      'g1',
      'g2',
      'g3',
      'g4',
    ]);
    expect(result.hasRest).toBe(true);
    expect(result.groups).toHaveLength(8);
    expect(result.months[0].byGroup[REST]).toBe(6 + 7 + 8);
    expect(
      Object.values(result.months[0].byGroup).reduce((a, b) => a + b, 0),
    ).toBe(result.months[0].spent);
  });

  it.each([false, true])(
    'keeps spending and money back apart in what is folded, hidden: %s',
    hidden => {
      const groups = Array.from({ length: 5 }, (_, index) =>
        group(`g${index}`),
      );
      const folded = ['home', 'giving'].map(id =>
        group(id, undefined, { hidden }),
      );
      const all = [...groups, ...folded];
      const result = buildOverTime({
        ...base,
        groups: all,
        sheets: [
          sheet('2026-12', all, {
            'g0-1': [50_00, 0],
            'home-1': [300_00, 0],
            'giving-1': [-300_00, 0],
          }),
        ],
      });
      expect(result.months[0].byGroup[REST]).toBe(0);
      expect(result.months[0].rest).toEqual({ spent: 300_00, back: -300_00 });
    },
  );

  it('counts what is hidden and says so', () => {
    const mixed = group('mixed', [
      { id: 'seen' },
      { id: 'gone', hidden: true },
    ]);
    const away = group('away', [{ id: 'trip' }], { hidden: true });
    const result = buildOverTime({
      ...base,
      groups: [mixed, away],
      sheets: [
        sheet('2026-12', [mixed, away], {
          seen: [10_00, 20_00],
          gone: [3_00, 5_00],
          trip: [7_00, 0],
        }),
      ],
    });
    expect(result.groups.map(({ id }) => id)).toEqual(['mixed']);
    expect(result.groups[0].hidden).toEqual({
      spent: 3_00,
      budgeted: 5_00,
      left: 2_00,
    });
    expect(result.hasRest).toBe(true);
    expect(result.months[0].spent).toBe(20_00);
    expect(result.months[0].byGroup[REST]).toBe(7_00);
  });

  it('asks to cover the most overspent first, and nothing that rolls over', () => {
    const { overspent } = buildOverTime({
      ...base,
      groups: [food, group('gifts', [{ id: 'gift' }, { id: 'loan' }])],
      sheets: [
        sheet(
          '2026-12',
          [food, group('gifts', [{ id: 'gift' }, { id: 'loan' }])],
          {
            groceries: [20_00, 10_00],
            gift: [54_49, 0],
            loan: [900_00, 0],
          },
          { 'carryover-loan': 1 },
        ),
      ],
    });
    expect(overspent.map(({ id, left }) => [id, left])).toEqual([
      ['gift', -54_49],
      ['groceries', -10_00],
    ]);
  });

  it('keeps a row for a hidden group that has a budget and no spending', () => {
    const away = group('away', [{ id: 'trip' }], { hidden: true });
    const result = buildOverTime({
      ...base,
      groups: [food, away],
      sheets: [
        sheet('2026-12', [food, away], {
          groceries: [10_00, 20_00],
          trip: [0, 5_00],
        }),
      ],
    });
    expect(result.months[0].budgeted).toBe(25_00);
    expect(result.hasRest).toBe(true);
  });

  it('reads a tracking budget, where nothing is covered', () => {
    const month = sheet('2026-12', [food], { groceries: [20_00, 10_00] });
    const result = buildOverTime({
      ...base,
      budgetType: 'tracking',
      groups: [food],
      sheets: [
        {
          ...month,
          cells: {
            ...month.cells,
            'total-budgeted': 10_00,
            'real-saved': 5,
            'total-saved': 9,
          },
        },
      ],
    });
    expect(result.months[0].budgeted).toBe(10_00);
    // The month is not over: as in the table, what it is to save.
    expect([result.available, result.isProjected]).toEqual([9, true]);
    expect(result.overspent).toEqual([]);
    expect(result.groups[0].categories[0].isOverspent).toBe(true);
  });
});
