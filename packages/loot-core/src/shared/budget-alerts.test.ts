import { describe, expect, it } from 'vitest';

import type { BudgetAlertSettings } from '#types/models/alert';

import { getCrossings, isPlannedBill } from './budget-alerts';
import type { CategoryPayment } from './budget-alerts';
import { buildOverTime } from './budget-over-time';
import type { BudgetType } from './budget-over-time';

const MONTH = '2026-12';
const DEFAULTS: BudgetAlertSettings = {
  close: 80,
  over: 100,
  month: true,
  categories: [],
};

type Figures = { spent: number; budgeted: number; left?: number };

/** The month as the Budget page builds it from the sheet. */
function budgetOf(
  figures: Record<string, Figures>,
  budgetType: BudgetType = 'envelope',
) {
  const cells: Record<string, number> = {};
  let spent = 0;
  let budgeted = 0;
  for (const [id, entry] of Object.entries(figures)) {
    cells[`sum-amount-${id}`] = -entry.spent;
    cells[`budget-${id}`] = entry.budgeted;
    cells[`leftover-${id}`] = entry.left ?? entry.budgeted - entry.spent;
    spent += entry.spent;
    budgeted += entry.budgeted;
  }
  return buildOverTime({
    budgetType,
    groups: [
      {
        id: 'group',
        name: 'Group',
        categories: Object.keys(figures).map(id => ({
          id,
          name: id,
          group: 'group',
        })),
      },
    ],
    sheets: [
      {
        month: MONTH,
        cells: {
          ...cells,
          'total-spent': -spent,
          'total-budgeted': budgetType === 'envelope' ? -budgeted : budgeted,
        },
      },
    ],
    selected: MONTH,
    current: MONTH,
  });
}

function crossings(
  figures: Record<string, Figures>,
  {
    settings = {},
    today = '2026-12-10',
    due = 0,
    budgetType,
  }: {
    settings?: Partial<BudgetAlertSettings>;
    today?: string;
    due?: number;
    budgetType?: BudgetType;
  } = {},
) {
  return getCrossings(budgetOf(figures, budgetType), due, {
    today,
    unit: 100,
    // Categories alone, unless a test is about the month.
    settings: { ...DEFAULTS, month: false, ...settings },
  }).map(({ categoryId, level }) => [categoryId, level]);
}

describe('getCrossings', () => {
  it('says close at 80% and over once more than the budget is spent', () => {
    expect(
      crossings({
        below: { spent: 39999, budgeted: 50000 },
        at: { spent: 40000, budgeted: 50000 },
        spentUp: { spent: 50000, budgeted: 50000 },
        past: { spent: 50001, budgeted: 50000 },
      }),
    ).toEqual([
      ['at', 'close'],
      ['spentUp', 'close'],
      ['past', 'over'],
    ]);
  });

  it('gives the figures of the Budget page, with what came in from before', () => {
    const [crossing] = getCrossings(
      budgetOf({ food: { spent: 45000, budgeted: 40000, left: 5000 } }),
      0,
      { today: '2026-12-10', unit: 100, settings: DEFAULTS },
    ).filter(({ categoryId }) => categoryId);
    expect(crossing).toMatchObject({ spent: 45000, limit: 50000 });
  });

  it('is not close when the month is further along than the money', () => {
    const food = { spent: 42500, budgeted: 50000 };
    expect(crossings({ food }, { today: '2026-12-26' })).toEqual([
      ['food', 'close'],
    ]);
    expect(crossings({ food }, { today: '2026-12-28' })).toEqual([]);
  });

  it('says nothing without a budget, with a refund, or of a spent-up debt', () => {
    expect(
      crossings({
        none: { spent: 9000, budgeted: 0 },
        refunded: { spent: -9000, budgeted: 5000 },
        inDebt: { spent: 2000, budgeted: 5000, left: -4000 },
      }),
    ).toEqual([]);
  });

  it('leaves small budgets alone until they are clearly over', () => {
    expect(
      crossings({
        almost: { spent: 1900, budgeted: 2000 },
        justOver: { spent: 2499, budgeted: 2000 },
        over: { spent: 2500, budgeted: 2000 },
      }),
    ).toEqual([['over', 'over']]);
  });

  it('follows the levels chosen, and a category its own or none', () => {
    const figures = {
      food: { spent: 30000, budgeted: 50000 },
      fun: { spent: 52000, budgeted: 50000 },
      gas: { spent: 46000, budgeted: 50000 },
    };
    const categories = [
      { categoryId: 'food', close: 50 },
      { categoryId: 'gas', close: null },
    ];
    expect(crossings(figures, { settings: { categories } })).toEqual([
      ['food', 'close'],
      ['fun', 'over'],
    ]);
    expect(crossings(figures, { settings: { close: null } })).toEqual([
      ['fun', 'over'],
    ]);
    // A level of its own holds with the general one off.
    expect(
      crossings(figures, { settings: { close: null, over: null, categories } }),
    ).toEqual([['food', 'close']]);
    expect(crossings(figures, { settings: { over: null } })).toEqual([
      ['fun', 'close'],
      ['gas', 'close'],
    ]);
    expect(crossings(figures, { settings: { over: 110 } })).toEqual([
      ['fun', 'close'],
      ['gas', 'close'],
    ]);
  });

  it.each(['envelope', 'tracking'] as const)(
    'judges the whole month of a budget kept as %s, with bills to come',
    budgetType => {
      const settings = { month: true };
      const month = (spent: number, due = 0) =>
        crossings(
          { a: { spent, budgeted: 100000 }, b: { spent: 0, budgeted: 100000 } },
          {
            settings: {
              ...settings,
              categories: [{ categoryId: 'a', close: null }],
            },
            due,
            budgetType,
          },
        );
      expect(month(150000)).toEqual([]);
      expect(month(160000)).toEqual([[null, 'close']]);
      expect(month(150000, 50000)).toEqual([]);
      expect(month(150000, 50001)).toEqual([[null, 'over']]);
    },
  );
});

describe('isPlannedBill', () => {
  const rent = (
    date: string,
    patch: Partial<CategoryPayment> = {},
  ): CategoryPayment => ({
    category: 'rent',
    date,
    amount: -95000,
    schedule: null,
    ...patch,
  });
  const close = {
    categoryId: 'rent',
    name: 'Rent',
    level: 'close' as const,
    spent: 95000,
    limit: 100000,
    due: 0,
  };
  const isBill = (payments: CategoryPayment[], crossing = close) =>
    isPlannedBill(crossing, payments, '2026-12-03');

  it('knows one payment a month, and scheduled ones', () => {
    expect(isBill([rent('2026-11-01'), rent('2026-12-01')])).toBe(true);
    const schedule = 'schedule';
    expect(
      isBill([
        rent('2026-12-01', { schedule }),
        rent('2026-12-02', { schedule }),
      ]),
    ).toBe(true);
    // The first month of a new budget: the bill is all of it.
    expect(isBill([rent('2026-12-01')], { ...close, limit: 95000 })).toBe(true);
  });

  it('does not take everyday spending for a bill', () => {
    expect(isBill([rent('2026-12-01')])).toBe(false);
    expect(isBill([rent('2026-12-01'), rent('2026-12-02')])).toBe(false);
    expect(
      isBill([rent('2026-11-01'), rent('2026-11-09'), rent('2026-12-01')]),
    ).toBe(false);
    expect(
      isBill([
        rent('2026-12-01', { schedule: 'schedule' }),
        rent('2026-12-02'),
      ]),
    ).toBe(false);
  });
});

describe('getCrossings outside the month (L064)', () => {
  // Food: 400 of 500. Out: 5,840 of nothing, in a group outside the month.
  const budget = buildOverTime({
    budgetType: 'envelope',
    groups: [
      {
        id: 'home',
        name: 'Home',
        categories: [{ id: 'food', name: 'Food', group: 'home' }],
      },
      {
        id: 'out',
        name: 'Outside the month',
        categories: [{ id: 'one', name: 'One-offs', group: 'out' }],
      },
    ],
    sheets: [
      {
        month: MONTH,
        cells: {
          'sum-amount-food': -40000,
          'budget-food': 50000,
          'leftover-food': 10000,
          'group-sum-amount-home': -40000,
          'group-budget-home': 50000,
          'sum-amount-one': -584000,
          'budget-one': 0,
          'leftover-one': -584000,
          'group-sum-amount-out': -584000,
          'group-budget-out': 0,
          'total-spent': -624000,
          'total-budgeted': -50000,
        },
      },
    ],
    selected: MONTH,
    current: MONTH,
  });
  const day = { today: '2026-12-10', unit: 100, settings: DEFAULTS };

  it('says nothing of a group outside the month, nor counts it', () => {
    expect(
      getCrossings(budget, 0, day).map(({ categoryId, level }) => [
        categoryId,
        level,
      ]),
    ).toEqual([
      [null, 'over'],
      ['food', 'close'],
    ]);
    expect(
      getCrossings(budget, 0, day, { groups: new Set(['out']), payments: [] }),
    ).toEqual([
      {
        categoryId: null,
        name: null,
        level: 'close',
        spent: 40000,
        limit: 50000,
        due: 0,
      },
      {
        categoryId: 'food',
        name: 'Food',
        level: 'close',
        spent: 40000,
        limit: 50000,
        due: 0,
      },
    ]);
  });

  it('does not count a sorted payment left in its category', () => {
    const outside = {
      groups: new Set(['out']),
      payments: [
        { id: 't', date: '2026-12-02', category: 'food', amount: -30000 },
        { id: 'u', date: '2026-11-02', category: 'food', amount: -9000 },
      ],
    };
    expect(getCrossings(budget, 0, day, outside)).toEqual([]);
  });
});
