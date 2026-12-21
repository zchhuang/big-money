import { useEffect } from 'react';

import { listen, send } from '@actual-app/core/platform/client/connection';
import { toMonthCells } from '@actual-app/core/shared/budget-over-time';
import type { BudgetType } from '@actual-app/core/shared/budget-over-time';
import type { SuggestedBudget } from '@actual-app/core/shared/suggested-budget/models';
import { readSchedules } from '@actual-app/core/shared/suggested-budget/schedulePayments';
import { suggestBudget } from '@actual-app/core/shared/suggested-budget/suggestBudget';
import {
  useQuery as useBackendQuery,
  useQueryClient,
} from '@tanstack/react-query';

import { useOutsideMonthPrefs } from '#components/budget/one-offs/useOutsideMonth';
import { useExpectedPayments } from '#components/schedules/useExpectedPayments';
import { useAccounts } from '#hooks/useAccounts';
import { useCategories } from '#hooks/useCategories';
import { useFormat } from '#hooks/useFormat';
import { useSyncedPref } from '#hooks/useSyncedPref';

import { useSpendingHistory } from './useSpendingHistory';

const SHEET = ['suggested-budget', 'sheet'] as const;

export type SuggestedBudgetState =
  | { kind: 'loading' }
  | { kind: 'failed'; retry: () => void }
  | {
      kind: 'ready';
      bounds: { start: string; end: string };
      suggestion: SuggestedBudget;
      accountNames: ReadonlyMap<string, string>;
      /** The schedules could not be read, so no bill is counted. */
      isWithoutBills: boolean;
    };

/**
 * A budget for the `wanted` month from what was spent before it, without what
 * the person sorted out of the month or keeps outside it (L064).
 */
export function useSuggestedBudget(
  wanted: string,
  today: string,
): SuggestedBudgetState {
  const queryClient = useQueryClient();
  const format = useFormat();
  const [typePref] = useSyncedPref('budgetType');
  const budgetType: BudgetType =
    typePref === 'tracking' ? 'tracking' : 'envelope';
  const { data: categories, isPlaceholderData, ...groups } = useCategories();
  const { data: accounts } = useAccounts();
  const payments = useExpectedPayments(today);
  const outside = useOutsideMonthPrefs();
  const history = useSpendingHistory(today);

  // What the month has now. It is all on this device, so it works offline.
  const bounds = useBackendQuery({
    queryKey: ['suggested-budget', 'bounds'],
    queryFn: () => send('get-budget-bounds'),
    networkMode: 'always',
    staleTime: 0,
  });
  const month =
    bounds.data == null
      ? null
      : wanted < bounds.data.start
        ? bounds.data.start
        : wanted > bounds.data.end
          ? bounds.data.end
          : wanted;
  const sheet = useBackendQuery({
    queryKey: [...SHEET, budgetType, month],
    queryFn: async () =>
      toMonthCells(
        month!,
        await (budgetType === 'tracking'
          ? send('tracking-budget-month', { month: month! })
          : send('envelope-budget-month', { month: month! })),
      ),
    enabled: month != null,
    networkMode: 'always',
    staleTime: 0,
  });
  useEffect(
    () =>
      listen('cells-changed', () => {
        void queryClient.invalidateQueries({ queryKey: SHEET });
      }),
    [queryClient],
  );

  if (
    history.kind === 'failed' ||
    bounds.isError ||
    sheet.isError ||
    groups.isError
  ) {
    return {
      kind: 'failed',
      retry: () => {
        void bounds.refetch();
        void sheet.refetch();
        void groups.refetch();
      },
    };
  }
  if (
    history.kind === 'loading' ||
    bounds.data == null ||
    month == null ||
    sheet.data == null ||
    categories == null ||
    isPlaceholderData ||
    accounts == null ||
    payments.kind === 'loading'
  ) {
    return { kind: 'loading' };
  }

  const { cells } = sheet.data;
  const offBudget = new Set(
    accounts.filter(({ offbudget }) => offbudget).map(({ id }) => id),
  );
  const ids = categories.list.map(({ id }) => id);
  const { scheduled, bills } =
    payments.kind === 'failed'
      ? { scheduled: [], bills: [] }
      : readSchedules({
          schedules: payments.source.schedules,
          linked: payments.source.transactions,
          accounts: payments.source.accounts,
          payeeNames: payments.source.payeeNames,
          offBudget,
          transactions: history.transactions,
          known: new Set(ids),
          month,
          today,
        });
  return {
    kind: 'ready',
    bounds: bounds.data,
    accountNames: new Map(accounts.map(({ id, name }) => [id, name])),
    isWithoutBills: payments.kind === 'failed',
    suggestion: suggestBudget({
      groups: categories.grouped,
      month,
      today,
      unit: 10 ** format.currency.decimalPlaces,
      transactions: history.transactions,
      olderAccounts: history.olderAccounts,
      scheduled,
      bills,
      budgeted: Object.fromEntries(
        ids.map(id => [id, cells[`budget-${id}`] ?? 0]),
      ),
      // What is left, without this month's own budget and spending.
      saved: Object.fromEntries(
        ids.map(id => [
          id,
          (cells[`leftover-${id}`] ?? 0) -
            (cells[`budget-${id}`] ?? 0) -
            (cells[`sum-amount-${id}`] ?? 0),
        ]),
      ),
      sorted: outside.sorted,
      outsideGroups: outside.groups,
    }),
  };
}
