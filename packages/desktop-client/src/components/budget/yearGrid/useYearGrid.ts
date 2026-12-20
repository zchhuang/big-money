import type { BudgetType } from '@actual-app/core/shared/budget-over-time';
import {
  buildYearGrid,
  yearGridMonths,
} from '@actual-app/core/shared/budget-year-grid';
import type { YearGrid } from '@actual-app/core/shared/budget-year-grid';
import * as monthUtils from '@actual-app/core/shared/months';
import { useQuery } from '@tanstack/react-query';

import { useOutsideMonth } from '#components/budget/one-offs/useOutsideMonth';
import {
  readMonth,
  SHEETS,
} from '#components/budget/overTime/useBudgetOverTime';
import { useCategories } from '#hooks/useCategories';

export type YearGridState =
  | { kind: 'loading' }
  | { kind: 'failed'; retry: () => void }
  | { kind: 'ready'; grid: YearGrid };

/**
 * Each category over the `shown` months before `month`, and its year. The
 * sheets share Over time's key, so a change to the budget reads them again.
 */
export function useYearGrid({
  budgetType,
  month,
  bounds,
  shown,
}: {
  budgetType: BudgetType;
  month: string;
  bounds: { start: string; end: string };
  shown: number;
}): YearGridState {
  const current = monthUtils.currentMonth();
  const months = yearGridMonths(month, current, shown, bounds);
  const categories = useCategories();
  const sheets = useQuery({
    queryKey: [...SHEETS, budgetType, 'year', months[0], months.at(-1)],
    queryFn: () =>
      Promise.all(months.map(entry => readMonth(budgetType, entry))),
    // The last months stay until the next are read.
    placeholderData: previous => previous,
  });
  const outside = useOutsideMonth(
    monthUtils.firstDayOfMonth(months[0]),
    monthUtils.lastDayOfMonth(months.at(-1)!),
  );

  if (sheets.isError || categories.isError || outside.kind === 'failed') {
    return {
      kind: 'failed',
      retry: () => {
        void sheets.refetch();
        void categories.refetch();
      },
    };
  }
  if (!sheets.data || !categories.data || outside.kind === 'loading') {
    return { kind: 'loading' };
  }
  return {
    kind: 'ready',
    grid: buildYearGrid({
      groups: categories.data.grouped,
      sheets: sheets.data,
      selected: month,
      current,
      shown,
      payments: outside.outside.payments,
      outsideGroups: outside.outside.groups,
    }),
  };
}
