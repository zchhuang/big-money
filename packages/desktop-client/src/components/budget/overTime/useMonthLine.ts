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
  if (error) return { kind: 'failed' };
  if (spending == null || categories == null || bills.kind === 'loading') {
    return { kind: 'loading' };
  }
  const due = bills.kind === 'ready' ? bills.bills : [];
  return {
    kind: 'ready',
    line: buildMonthLine({
      month,
      today,
      budgeted:
        budget.months.find(entry => entry.month === month)?.budgeted ?? 0,
      spending,
      categories: getSpendingCategories(budgetType, categories.grouped),
      due: due.map(({ occurrences }) => occurrences[0]),
    }),
    due,
    isWithoutBills: bills.kind === 'failed',
  };
}
