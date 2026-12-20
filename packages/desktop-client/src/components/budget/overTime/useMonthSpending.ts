import type { BudgetOverTime } from '@actual-app/core/shared/budget-over-time';
import * as monthUtils from '@actual-app/core/shared/months';
import { leaveOutOfMonths } from '@actual-app/core/shared/one-offs';

import {
  useOutsideMonth,
  useOutsideMonthPrefs,
} from '#components/budget/one-offs/useOutsideMonth';
import { useCategories } from '#hooks/useCategories';

/**
 * The budget's months without what is kept outside the month (L064): the
 * header, the line, the months and Cover leave it out.
 */
export function useMonthSpending(budget: BudgetOverTime): BudgetOverTime {
  const prefs = useOutsideMonthPrefs();
  const outside = useOutsideMonth(
    monthUtils.firstDayOfMonth(budget.months[0].month),
    monthUtils.lastDayOfMonth(budget.months.at(-1)!.month),
  );
  const { data: categories } = useCategories();
  return leaveOutOfMonths(
    budget,
    outside.kind === 'ready'
      ? outside.outside
      : { groups: prefs.groups, payments: [] },
    new Map(
      (categories?.list ?? []).map(({ id, group }) => [id, group] as const),
    ),
  );
}
