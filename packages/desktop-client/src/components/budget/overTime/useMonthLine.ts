import {
  buildMonthLine,
  getDaySpendingQuery,
  getMonthLineRange,
  getSpendingCategories,
  isSpendingDue,
} from '@actual-app/core/shared/budget-month-line';
import type {
  DaySpending,
  MonthLine,
} from '@actual-app/core/shared/budget-month-line';
import type {
  BudgetOverTime,
  BudgetType,
} from '@actual-app/core/shared/budget-over-time';

import { buildCalendarMonth } from '#components/schedules/expectedRows';
import type { ExpectedRow } from '#components/schedules/expectedRows';
import type { ExpectedPaymentsResult } from '#components/schedules/useExpectedPayments';
import { useAccounts } from '#hooks/useAccounts';
import { useCategories } from '#hooks/useCategories';
import { useQuery } from '#hooks/useQuery';

export type MonthLineState =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | {
      kind: 'ready';
      line: MonthLine;
      /** The bills to come, in date order. */
      due: ExpectedRow[];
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
  payments: ExpectedPaymentsResult;
};

export function useMonthLine({
  budgetType,
  budget,
  month,
  today,
  range: { start, end },
  payments,
}: MonthLineInput): MonthLineState {
  const { data: categories } = useCategories();
  const { data: accounts } = useAccounts();
  const { data: spending, error } = useQuery<DaySpending>(
    () => getDaySpendingQuery(start, end),
    [start, end],
  );
  if (error) return { kind: 'failed' };
  if (
    spending == null ||
    categories == null ||
    accounts == null ||
    payments.kind === 'loading'
  ) {
    return { kind: 'loading' };
  }
  const offBudget = new Set(
    accounts.filter(({ offbudget }) => offbudget).map(({ id }) => id),
  );
  const due =
    payments.kind === 'failed'
      ? []
      : buildCalendarMonth({ ...payments.source, month, today }).filter(
          ({ schedule, occurrences }) =>
            isSpendingDue(
              occurrences[0],
              schedule,
              payments.source.accounts,
              offBudget,
            ),
        );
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
    isWithoutBills: payments.kind === 'failed',
  };
}
