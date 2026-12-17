import { isSpendingDue } from '@actual-app/core/shared/budget-month-line';
import * as monthUtils from '@actual-app/core/shared/months';
import { getScheduleCategory } from '@actual-app/core/shared/schedule-category';

import { buildCalendarMonth } from '#components/schedules/expectedRows';
import type { ExpectedRow } from '#components/schedules/expectedRows';
import { useExpectedPayments } from '#components/schedules/useExpectedPayments';
import { useAccounts } from '#hooks/useAccounts';
import { useCategories } from '#hooks/useCategories';

export type MonthBill = ExpectedRow & {
  /** Null when neither its rule nor its last payment says. */
  category: { id: string; name: string } | null;
};

export type MonthBills =
  | { kind: 'loading' }
  /** The schedules could not be read. */
  | { kind: 'failed' }
  | { kind: 'ready'; bills: MonthBill[] };

/** The bills a month still has to pay, in date order, with their category. */
export function useMonthBills(month: string, today: string): MonthBills {
  const payments = useExpectedPayments(today);
  const { data: accounts } = useAccounts();
  const { data: categories } = useCategories();

  if (payments.kind === 'failed') return { kind: 'failed' };
  if (payments.kind === 'loading' || accounts == null || categories == null) {
    return { kind: 'loading' };
  }
  // A month that is over has none: what was not paid is owed now.
  if (month < monthUtils.monthFromDate(today)) {
    return { kind: 'ready', bills: [] };
  }
  const { source } = payments;
  const offBudget = new Set(
    accounts.filter(({ offbudget }) => offbudget).map(({ id }) => id),
  );
  const byId = new Map(
    categories.list
      .filter(category => !category.is_income)
      .map(({ id, name }) => [id, { id, name }]),
  );
  const known = new Set(byId.keys());
  return {
    kind: 'ready',
    bills: buildCalendarMonth({ ...source, month, today })
      .filter(({ schedule, occurrences }) =>
        isSpendingDue(occurrences[0], schedule, source.accounts, offBudget),
      )
      .map(row => {
        const id = getScheduleCategory(
          row.schedule,
          source.transactions,
          known,
        );
        return { ...row, category: (id && byId.get(id)) || null };
      }),
  };
}
