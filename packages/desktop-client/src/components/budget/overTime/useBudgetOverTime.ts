import { useEffect, useState } from 'react';

import { listen, send } from '@actual-app/core/platform/client/connection';
import * as monthUtils from '@actual-app/core/shared/months';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { useCategories } from '#hooks/useCategories';
import { useSyncedPref } from '#hooks/useSyncedPref';

import { buildOverTime, monthWindow } from './overTimeModel';
import type { BudgetOverTime, BudgetType, MonthCells } from './overTimeModel';

const SHEETS = ['budget-over-time', 'sheets'] as const;

function clampMonth(month: string, start: string, end: string) {
  return month < start ? start : month > end ? end : month;
}

async function readMonth(
  budgetType: BudgetType,
  month: string,
): Promise<MonthCells> {
  const cells = await (budgetType === 'tracking'
    ? send('tracking-budget-month', { month })
    : send('envelope-budget-month', { month }));
  return {
    month,
    cells: Object.fromEntries(
      cells.map(({ name, value }) => [
        name.slice(name.indexOf('!') + 1),
        Number(value) || 0,
      ]),
    ),
  };
}

export type OverTimeState =
  | { kind: 'loading' }
  | { kind: 'failed'; retry: () => void }
  | {
      kind: 'ready';
      budgetType: BudgetType;
      /** The month shown: the wanted one, within the budget. */
      month: string;
      /** The wanted one while it is read: until then the last one stays. */
      loadingMonth: string | null;
      bounds: { start: string; end: string };
      budget: BudgetOverTime;
    };

/** The months around the `wanted` one, kept current while the budget changes. */
export function useBudgetOverTime(wanted: string): OverTimeState {
  const queryClient = useQueryClient();
  const [typePref] = useSyncedPref('budgetType');
  const budgetType: BudgetType =
    typePref === 'tracking' ? 'tracking' : 'envelope';
  const current = monthUtils.currentMonth();
  const categories = useCategories();

  // Asking for the bounds also makes the sheets of new months.
  const bounds = useQuery({
    queryKey: ['budget-over-time', 'bounds'],
    queryFn: () => send('get-budget-bounds'),
    staleTime: 0,
  });
  // A remembered month can lie outside a budget opened since.
  const month = bounds.data
    ? clampMonth(wanted, bounds.data.start, bounds.data.end)
    : wanted;
  const window = bounds.data ? monthWindow(month, current, bounds.data) : [];
  const sheets = useQuery({
    queryKey: [...SHEETS, budgetType, window.at(0), window.at(-1)],
    queryFn: () =>
      Promise.all(window.map(entry => readMonth(budgetType, entry))),
    enabled: window.length > 0,
    // The last months stay until the next are read.
    placeholderData: (previous, query) =>
      query?.queryKey[SHEETS.length] === budgetType ? previous : undefined,
  });
  const has = (entry: string) =>
    sheets.data?.some(sheet => sheet.month === entry) ?? false;
  const isRead = has(month);
  const [lastRead, setLastRead] = useState(month);
  if (isRead && lastRead !== month) setLastRead(month);
  const shown = isRead ? month : lastRead;

  useEffect(
    () =>
      listen('cells-changed', () => {
        void queryClient.invalidateQueries({ queryKey: SHEETS });
      }),
    [queryClient],
  );

  if (bounds.isError || sheets.isError || categories.isError) {
    return {
      kind: 'failed',
      retry: () => {
        void bounds.refetch();
        void sheets.refetch();
        void categories.refetch();
      },
    };
  }
  if (
    !bounds.data ||
    !sheets.data ||
    !has(shown) ||
    !categories.data ||
    categories.isPlaceholderData
  ) {
    return { kind: 'loading' };
  }
  return {
    kind: 'ready',
    budgetType,
    month: shown,
    loadingMonth: isRead ? null : month,
    bounds: bounds.data,
    budget: buildOverTime({
      budgetType,
      groups: categories.data.grouped,
      sheets: sheets.data,
      selected: shown,
      current,
    }),
  };
}
