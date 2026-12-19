import {
  buildMonthLine,
  getDaySpendingQuery,
  getMonthLineRange,
  getSpendingCategories,
} from '@actual-app/core/shared/budget-month-line';
import type {
  DaySpending,
  MonthLine,
} from '@actual-app/core/shared/budget-month-line';
import type {
  BudgetOverTime,
  BudgetType,
} from '@actual-app/core/shared/budget-over-time';
import { getOutsideCategories } from '@actual-app/core/shared/one-offs';

import { useOutsideMonth } from '#components/budget/one-offs/useOutsideMonth';
import { useCategories } from '#hooks/useCategories';
import { useQuery } from '#hooks/useQuery';

import type { MonthBill, MonthBills } from './useMonthBills';

export type MonthLineState =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | {
      kind: 'ready';
      line: MonthLine;
      /** The bills to come, in date order. */
      due: MonthBill[];
      /** The schedules could not be read, so no bill is counted. */
      isWithoutBills: boolean;
    };

/** The days the lines of every month on the page are made of. */
export function useLineRange({ months }: BudgetOverTime, today: string) {
  return getMonthLineRange(months[0].month, months.at(-1)!.month, today);
}

export type MonthLineInput = {
  budgetType: BudgetType;
  budget: BudgetOverTime;
  month: string;
  today: string;
  range: { start: string; end: string };
  bills: MonthBills;
};

export function useMonthLine({
  budgetType,
  budget,
  month,
  today,
  range: { start, end },
  bills,
}: MonthLineInput): MonthLineState {
  const { data: categories } = useCategories();
  const { data: spending, error } = useQuery<DaySpending>(
    () => getDaySpendingQuery(start, end),
    [start, end],
  );
  // Kept outside the month (L064): not spending, nor in a usual month.
  const outside = useOutsideMonth(start, end);
  if (error || outside.kind === 'failed') return { kind: 'failed' };
  if (
    spending == null ||
    categories == null ||
    bills.kind === 'loading' ||
    outside.kind === 'loading'
  ) {
    return { kind: 'loading' };
  }
  const { groups: outsideGroups, payments } = outside.outside;
  const counted = getSpendingCategories(
    budgetType,
    categories.grouped,
    outsideGroups,
  );
  const due = (bills.kind === 'ready' ? bills.bills : []).filter(
    ({ category }) =>
      category == null ||
      !getOutsideCategories(categories.grouped, outsideGroups).has(category.id),
  );
  const budgeted =
    (budget.months.find(entry => entry.month === month)?.budgeted ?? 0) -
    budget.groups
      .filter(({ id }) => outsideGroups.has(id))
      .reduce(
        (total, { months }) =>
          total + (months.find(entry => entry.month === month)?.budgeted ?? 0),
        0,
      );
  return {
    kind: 'ready',
    line: buildMonthLine({
      month,
      today,
      budgeted,
      spending,
      categories: counted,
      due: due.map(({ occurrences }) => occurrences[0]),
      leftOut: payments,
    }),
    due,
    isWithoutBills: bills.kind === 'failed',
  };
}
