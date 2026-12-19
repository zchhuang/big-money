import type { CategoryEntity } from '#types/models';
import type { BudgetAlertSettings } from '#types/models/alert';

import type { BudgetOverTime, OverTimeCategory } from './budget-over-time';
import * as monthUtils from './months';
import { NOTHING_OUTSIDE_MONTH, sumLeftOutByCategory } from './one-offs';
import type { OutsideMonth } from './one-offs';
import { q } from './query';

/** How many finished months say whether a category is one bill a month. */
const BILL_MONTHS = 3;
/** Units of the currency: 80% of less than this leaves nothing to act on. */
const SMALL_BUDGET = 25;
/** A small budget is only told as over once it is over by this many units. */
const SMALL_OVERSPEND = 5;

/** `close`: most of the budget is spent early. `over`: more than it is. */
export type BudgetAlertLevel = 'close' | 'over';

/** One budget that is close to its limit, or over it. Integer amounts. */
export type BudgetCrossing = {
  /** Null for the month as a whole. */
  categoryId: CategoryEntity['id'] | null;
  name: string | null;
  level: BudgetAlertLevel;
  spent: number;
  /** What there was to spend: the budget, and what earlier months left in it. */
  limit: number;
  /** Scheduled payments still to come. Only known for the whole month. */
  due: number;
};

/** A payment, or a refund, in a category. Signed, as in the ledger. */
export type CategoryPayment = {
  category: CategoryEntity['id'];
  date: string;
  amount: number;
  schedule: string | null;
};

type Day = {
  today: string;
  /** Minor units in one unit of the currency: 100 for dollars. */
  unit: number;
  settings: BudgetAlertSettings;
};

function isAtLeast(spent: number, limit: number, percent: number) {
  return spent * 100 >= limit * percent;
}

/** Close only counts while money goes faster than the month does. */
function isAheadOfMonth(spent: number, limit: number, today: string) {
  const length = monthUtils.getDay(monthUtils.lastDayOfMonth(today));
  return spent * length > limit * monthUtils.getDay(today);
}

function judgeCategory(
  { id, name, spent: all, left }: OverTimeCategory,
  /** What sorted payments of the month take out of it. Positive. */
  leftOut: number,
  { today, unit, settings }: Day,
): BudgetCrossing | null {
  const own = settings.categories.find(({ categoryId }) => categoryId === id);
  if (own?.close === null) return null;
  // The limit stays the budget's own; only what counts as spent is less.
  const limit = all + left;
  const spent = all - leftOut;
  // No budget, or a debt from earlier months has used it up: nothing to cross.
  if (limit <= 0 || spent <= 0) return null;

  const isSmall = limit < SMALL_BUDGET * unit;
  const crossing = { categoryId: id, name, spent, limit, due: 0 };
  if (
    settings.over !== null &&
    spent > limit &&
    isAtLeast(spent, limit, settings.over) &&
    (!isSmall || spent - limit >= SMALL_OVERSPEND * unit)
  ) {
    return { ...crossing, level: 'over' };
  }
  const close = own?.close ?? settings.close;
  return close !== null &&
    !isSmall &&
    isAtLeast(spent, limit, close) &&
    isAheadOfMonth(spent, limit, today)
    ? { ...crossing, level: 'close' }
    : null;
}

function judgeMonth(
  { months }: BudgetOverTime,
  due: number,
  /** What is outside the month, from its spending and its budget. */
  outside: { spent: number; budgeted: number },
  { today, settings }: Day,
): BudgetCrossing | null {
  const month = months.find(
    entry => entry.month === monthUtils.getMonth(today),
  );
  if (!settings.month || !month) return null;
  const spent = month.spent - outside.spent;
  const limit = month.budgeted - outside.budgeted;
  if (limit <= 0) return null;
  const crossing = { categoryId: null, name: null, spent, limit, due };
  // As the Budget page has it: the bills to come are as good as spent.
  if (
    settings.over !== null &&
    spent + due > limit &&
    isAtLeast(spent + due, limit, settings.over)
  ) {
    return { ...crossing, level: 'over' };
  }
  return settings.close !== null &&
    isAtLeast(spent, limit, settings.close) &&
    isAheadOfMonth(spent, limit, today)
    ? { ...crossing, level: 'close' }
    : null;
}

/**
 * The budgets that are close to their limit or over it, the month first. The
 * figures are the Budget page's own (`buildOverTime`), so the two agree.
 * `due` is what scheduled payments still take from the month. A group kept
 * outside the month has no alert, and payments sorted as other than usual
 * are not counted (L064).
 */
export function getCrossings(
  budget: BudgetOverTime,
  due: number,
  day: Day,
  { groups: outsideGroups, payments }: OutsideMonth = NOTHING_OUTSIDE_MONTH,
): BudgetCrossing[] {
  const month = monthUtils.getMonth(day.today);
  const leftOut = sumLeftOutByCategory(payments, month);
  const outOf = (id: string) => 0 - (leftOut.get(id) ?? 0);
  const [outside, inside] = [true, false].map(isOutside =>
    budget.groups.filter(({ id }) => outsideGroups.has(id) === isOutside),
  );
  const ofMonth = outside.map(({ months }) =>
    months.find(entry => entry.month === month),
  );
  const sortedOut = inside
    .flatMap(({ categories }) => categories)
    .reduce((total, { id }) => total + outOf(id), 0);
  return [
    judgeMonth(
      budget,
      due,
      {
        spent:
          ofMonth.reduce((total, entry) => total + (entry?.spent ?? 0), 0) +
          sortedOut,
        budgeted: ofMonth.reduce(
          (total, entry) => total + (entry?.budgeted ?? 0),
          0,
        ),
      },
      day,
    ),
    ...inside
      .flatMap(({ categories }) => categories)
      .map(category => judgeCategory(category, outOf(category.id), day)),
  ].filter(crossing => crossing !== null);
}

/** What `isPlannedBill` goes by, for the categories that are close. */
export function getCategoryPaymentsQuery(
  categories: ReadonlyArray<CategoryEntity['id']>,
  today: string,
) {
  const month = monthUtils.getMonth(today);
  return q('transactions')
    .filter({
      $and: [
        {
          date: {
            $gte: monthUtils.firstDayOfMonth(
              monthUtils.subMonths(month, BILL_MONTHS),
            ),
          },
        },
        { date: { $lte: monthUtils.lastDayOfMonth(month) } },
      ],
      'account.offbudget': false,
      category: { $oneof: [...categories] },
      amount: { $lt: 0 },
    })
    .select(['category', 'date', 'amount', 'schedule']);
}

/**
 * Whether what was spent is the bill the budget is there for. Rent reaching its
 * budget is the plan working, not a warning; going over it still is one.
 */
export function isPlannedBill(
  { categoryId, spent, limit }: BudgetCrossing,
  payments: readonly CategoryPayment[],
  today: string,
): boolean {
  const own = payments.filter(({ category }) => category === categoryId);
  const countIn = (month: string) =>
    own.filter(({ date }) => monthUtils.getMonth(date) === month);
  const month = monthUtils.getMonth(today);
  const now = countIn(month);
  if (now.length > 0 && now.every(({ schedule }) => schedule)) return true;
  if (now.length !== 1) return false;
  const before = monthUtils
    .rangeInclusive(
      monthUtils.subMonths(month, BILL_MONTHS),
      monthUtils.subMonths(month, 1),
    )
    .map(entry => countIn(entry).length);
  return (
    spent === limit ||
    (before.some(count => count === 1) && before.every(count => count <= 1))
  );
}
