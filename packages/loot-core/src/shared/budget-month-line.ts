import type {
  AccountEntity,
  CategoryEntity,
  CategoryGroupEntity,
} from '#types/models';

import type { BudgetType } from './budget-over-time';
import * as monthUtils from './months';
import type { LeftOutPayment } from './one-offs';
import { q } from './query';
import type { ScheduleAccounts } from './schedule-kind';
import type { MonthSchedule, ScheduleOccurrence } from './schedule-month';

/** How many finished months a usual one is the average of. */
const USUAL_MONTHS = 3;

/** One category's transactions of one day. Signed cents, as in the ledger. */
export type DaySpending = {
  date: string;
  category: CategoryEntity['id'] | null;
  amount: number;
};

/** A scheduled payment still to make. `amount` is signed; null when unknown. */
export type PaymentDue = Pick<ScheduleOccurrence, 'date' | 'amount'>;

export type MonthLineDay = {
  /** 0 is the start of the month, before anything was spent. */
  day: number;
  /** Spent by the end of the day; null after today. */
  spent: number | null;
  /** From today on: with what is dated later and the bills to come. */
  expected: number | null;
  /** By this day of a usual month; null when there is none to go by. */
  usual: number | null;
};

/**
 * - `tight`: less is left for each day than a usual month spends besides bills.
 * - `under`: within the budget, with no days or no usual month to judge by.
 */
export type MonthLineStatus =
  | 'noBudget'
  | 'over'
  | 'tight'
  | 'onTrack'
  | 'under';

export type MonthLine = {
  month: string;
  when: 'past' | 'current' | 'future';
  days: MonthLineDay[];
  /** The day of the month it is; 0 before the month, its last day after it. */
  today: number;
  /** Zero or less counts as no budget. */
  budgeted: number;
  /** Everything in the month so far, also what is dated after today. */
  spent: number;
  due: { amount: number; count: number; unknownCount: number };
  /** What the budget leaves once the bills are paid. Negative: over it. */
  left: number;
  daysLeft: number;
  /** `left` for each day after today; null when none is left. */
  perDay: number | null;
  /** The whole of a usual month. */
  usual: number | null;
  /**
   * What a usual month spends from here on, besides the bills due, each day.
   * Null when the bills alone come to more: that says nothing of the rest.
   */
  usualPerDay: number | null;
  status: MonthLineStatus;
};

/**
 * The days to read for the lines of `first` to `last`: those months, and the
 * ones a usual month is made of.
 */
export function getMonthLineRange(first: string, last: string, today: string) {
  return {
    start: monthUtils.firstDayOfMonth(getUsualMonths(first, today)[0]),
    end: monthUtils.lastDayOfMonth(last),
  };
}

/** What counts in the budget's own totals: categorized, on a budget account. */
export function getDaySpendingQuery(start: string, end: string) {
  return q('transactions')
    .filter({
      $and: [{ date: { $gte: start } }, { date: { $lte: end } }],
      'account.offbudget': false,
      category: { $ne: null },
    })
    .groupBy(['date', 'category'])
    .select(['date', 'category', { amount: { $sum: '$amount' } }]);
}

/**
 * The categories the budget's total is made of: not those of a group kept
 * outside the month (L064).
 */
export function getSpendingCategories(
  budgetType: BudgetType,
  groups: readonly CategoryGroupEntity[],
  outside: ReadonlySet<CategoryGroupEntity['id']> = new Set(),
): ReadonlySet<CategoryEntity['id']> {
  // A tracking budget leaves what is hidden out of its totals.
  const counts = ({ hidden }: { hidden?: boolean }) =>
    budgetType === 'envelope' || !hidden;
  return new Set(
    groups
      .filter(
        group => !group.is_income && counts(group) && !outside.has(group.id),
      )
      .flatMap(group => group.categories ?? [])
      .filter(counts)
      .map(({ id }) => id),
  );
}

/**
 * Whether a scheduled payment will count as spending: it leaves the accounts
 * of the budget. Paying a card that is in the budget does not, as its purchases
 * counted already; paying into an account outside it does.
 */
export function isSpendingDue(
  { state, flow, amount }: ScheduleOccurrence,
  { _account, _payee }: Pick<MonthSchedule, '_account' | '_payee'>,
  { transferAccounts }: Pick<ScheduleAccounts, 'transferAccounts'>,
  offBudget: ReadonlySet<AccountEntity['id']>,
): boolean {
  const target = _payee == null ? undefined : transferAccounts.get(_payee);
  return (
    (state === 'overdue' || state === 'due' || state === 'upcoming') &&
    flow !== 'income' &&
    (amount ?? 0) <= 0 &&
    (_account == null || !offBudget.has(_account)) &&
    (target == null || offBudget.has(target))
  );
}

/**
 * One month as a line: what was spent by each day, what the bills add to it,
 * the budget it has to stay under and what a usual month does.
 */
export function buildMonthLine({
  month,
  today,
  budgeted,
  spending,
  categories,
  due,
  leftOut = [],
}: {
  month: string;
  today: string;
  budgeted: number;
  /** For the whole of `getMonthLineRange`. */
  spending: readonly DaySpending[];
  categories: ReadonlySet<CategoryEntity['id']>;
  /** Payments sorted as other than usual (L064), for the same days. */
  leftOut?: readonly LeftOutPayment[];
  /** Those of the month that `isSpendingDue`, with what is overdue. */
  due: readonly PaymentDue[];
}): MonthLine {
  const current = monthUtils.monthFromDate(today);
  const when =
    month < current ? 'past' : month === current ? 'current' : 'future';
  const length = monthUtils.getDay(monthUtils.lastDayOfMonth(month));
  const now =
    when === 'past' ? length : when === 'future' ? 0 : monthUtils.getDay(today);

  // A sorted payment is taken back out of the day it is in.
  const counted = [
    ...spending,
    ...leftOut.map(({ date, category, amount }) => ({
      date,
      category,
      amount: -amount,
    })),
  ].filter(({ category }) => category != null && categories.has(category));
  const ofMonth = addUp(counted, month, length);
  const usual = getUsual(counted, getUsualMonths(month, today), length);

  // A month that is over has no bills to come: what was not paid is owed now.
  const bills = when === 'past' ? [] : due;
  const dueByDay = Array.from({ length: length + 1 }, () => 0);
  for (const { date, amount } of bills) {
    // What is overdue, or due today, can be paid today at the soonest.
    const day = date.startsWith(month) ? monthUtils.getDay(date) : 0;
    dueByDay[Math.max(day, now)] += 0 - (amount ?? 0);
  }

  let billsSoFar = 0;
  const days = ofMonth.map((spent, day): MonthLineDay => {
    billsSoFar += dueByDay[day];
    return {
      day,
      spent: day <= now ? spent : null,
      expected: when !== 'past' && day >= now ? spent + billsSoFar : null,
      usual: usual?.[day] ?? null,
    };
  });

  const spent = ofMonth[length];
  const left = budgeted - spent - billsSoFar;
  const daysLeft = length - now;
  const perDay = daysLeft > 0 ? left / daysLeft : null;
  const usualRest = usual ? usual[length] - usual[now] - billsSoFar : 0;
  const usualPerDay =
    daysLeft > 0 && usualRest > 0 ? usualRest / daysLeft : null;

  return {
    month,
    when,
    days,
    today: now,
    budgeted,
    spent,
    due: {
      amount: billsSoFar,
      count: bills.length,
      unknownCount: bills.filter(({ amount }) => amount == null).length,
    },
    left,
    daysLeft,
    perDay: perDay == null ? null : Math.trunc(perDay),
    usual: usual?.[length] ?? null,
    usualPerDay: usualPerDay == null ? null : Math.trunc(usualPerDay),
    status:
      budgeted <= 0
        ? 'noBudget'
        : left < 0
          ? 'over'
          : perDay == null || usualPerDay == null
            ? 'under'
            : perDay < usualPerDay
              ? 'tight'
              : 'onTrack',
  };
}

/** The last finished months before the one shown. */
function getUsualMonths(month: string, today: string) {
  const current = monthUtils.monthFromDate(today);
  const end = monthUtils.subMonths(month < current ? month : current, 1);
  return monthUtils.rangeInclusive(
    monthUtils.subMonths(end, USUAL_MONTHS - 1),
    end,
  );
}

/** Spent by the end of each day, from 0 for the start of the month. */
function addUp(
  spending: readonly DaySpending[],
  month: string,
  length: number,
): number[] {
  const byDay = Array.from({ length: length + 1 }, () => 0);
  for (const { date, amount } of spending) {
    if (date.startsWith(month)) {
      // A longer month ends on the last day of a shorter one.
      byDay[Math.min(monthUtils.getDay(date), length)] -= amount;
    }
  }
  let total = 0;
  return byDay.map(amount => (total += amount));
}

function getUsual(
  spending: readonly DaySpending[],
  months: readonly string[],
  length: number,
): number[] | null {
  // A month with nothing in it was before the budget, not a month of no
  // spending.
  const read = months
    .filter(month => spending.some(({ date }) => date.startsWith(month)))
    .map(month => addUp(spending, month, length));
  return read.length === 0
    ? null
    : Array.from({ length: length + 1 }, (_, day) =>
        Math.round(
          read.reduce((total, line) => total + line[day], 0) / read.length,
        ),
      );
}
