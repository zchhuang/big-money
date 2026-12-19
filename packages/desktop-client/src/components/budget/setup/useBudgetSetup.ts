import { useEffect } from 'react';

import { listen, send } from '@actual-app/core/platform/client/connection';
import { toMonthCells } from '@actual-app/core/shared/budget-over-time';
import type { BudgetType } from '@actual-app/core/shared/budget-over-time';
import type {
  HistoryTransaction,
  SortItem,
  SuggestedBudget,
} from '@actual-app/core/shared/suggested-budget/models';
import {
  getHistoryQuery,
  getOlderAccountsQuery,
} from '@actual-app/core/shared/suggested-budget/queries';
import { readSchedules } from '@actual-app/core/shared/suggested-budget/schedulePayments';
import {
  getHistoryRange,
  suggestBudget,
} from '@actual-app/core/shared/suggested-budget/suggestBudget';
import type { SuggestBudgetInput } from '@actual-app/core/shared/suggested-budget/suggestBudget';
import {
  useQuery as useBackendQuery,
  useQueryClient,
} from '@tanstack/react-query';

import { useExpectedPayments } from '#components/schedules/useExpectedPayments';
import { useAccounts } from '#hooks/useAccounts';
import { useCategories } from '#hooks/useCategories';
import { useFormat } from '#hooks/useFormat';
import { usePayees } from '#hooks/usePayees';
import { useQuery } from '#hooks/useQuery';
import { useSyncedPref } from '#hooks/useSyncedPref';

import {
  applyChoices,
  findSortItemsInterim,
  getLookBackMonths,
  getSpendingIds,
  toSetupGroups,
} from './analysis';
import type { Choices, SetupGroup } from './analysis';

const SHEET = ['budget-setup', 'sheet'] as const;

export type BudgetSetupData = {
  month: string;
  bounds: { start: string; end: string };
  /** The calculation on the sorted history. */
  suggestion: SuggestedBudget;
  groups: SetupGroup[];
  /** What to sort, over the look back. Fixed while the page is open. */
  items: SortItem[];
  /** The full months looked back over, oldest first. */
  months: string[];
  /** The month history starts in, when not from its first day. */
  partial: string | null;
  transactions: readonly HistoryTransaction[];
  spendingIds: ReadonlySet<string>;
  unit: number;
};

export type BudgetSetupState =
  | { kind: 'loading' }
  | { kind: 'failed'; retry: () => void }
  | ({ kind: 'ready' } & BudgetSetupData);

/**
 * Budget setup for the `wanted` month: a year of spending, what to sort in
 * it, and the amounts once it is sorted as `choices` say.
 */
export function useBudgetSetup(
  wanted: string,
  today: string,
  choices: Choices,
): BudgetSetupState {
  const queryClient = useQueryClient();
  const format = useFormat();
  const [typePref] = useSyncedPref('budgetType');
  const budgetType: BudgetType =
    typePref === 'tracking' ? 'tracking' : 'envelope';
  const { data: categories, isPlaceholderData, ...groups } = useCategories();
  const { data: accounts } = useAccounts();
  const payees = usePayees();
  const payments = useExpectedPayments(today);
  const { start, end } = getHistoryRange(today);
  const history = useQuery<HistoryTransaction>(
    () => getHistoryQuery(start, end),
    [start, end],
  );
  const older = useQuery<{ account: string }>(
    () => getOlderAccountsQuery(start),
    [start],
  );
  const bounds = useBackendQuery({
    queryKey: ['budget-setup', 'bounds'],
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
    history.error ||
    older.error ||
    bounds.isError ||
    sheet.isError ||
    groups.isError ||
    payees.isError
  ) {
    return {
      kind: 'failed',
      retry: () => {
        void bounds.refetch();
        void sheet.refetch();
        void groups.refetch();
        void payees.refetch();
      },
    };
  }
  if (
    history.data == null ||
    older.data == null ||
    bounds.data == null ||
    month == null ||
    sheet.data == null ||
    categories == null ||
    isPlaceholderData ||
    accounts == null ||
    payees.data == null ||
    payments.kind === 'loading'
  ) {
    return { kind: 'loading' };
  }

  const { cells } = sheet.data;
  const unit = 10 ** format.currency.decimalPlaces;
  const offBudget = new Set(
    accounts.filter(({ offbudget }) => offbudget).map(({ id }) => id),
  );
  const accountNames = new Map(accounts.map(({ id, name }) => [id, name]));
  const offBudgetPayees = new Map(
    payees.data
      .filter(
        ({ transfer_acct }) =>
          transfer_acct != null && offBudget.has(transfer_acct),
      )
      .map(({ id, transfer_acct }) => [
        id,
        accountNames.get(transfer_acct!) ?? '',
      ]),
  );
  const ids = categories.list.map(({ id }) => id);
  const budgeted = Object.fromEntries(
    ids.map(id => [id, cells[`budget-${id}`] ?? 0]),
  );
  const { scheduled, bills } =
    payments.kind === 'failed'
      ? { scheduled: [], bills: [] }
      : readSchedules({
          schedules: payments.source.schedules,
          linked: payments.source.transactions,
          accounts: payments.source.accounts,
          payeeNames: payments.source.payeeNames,
          offBudget,
          transactions: history.data,
          known: new Set(ids),
          month,
          today,
        });
  const input: SuggestBudgetInput = {
    groups: categories.grouped,
    month,
    today,
    unit,
    transactions: history.data,
    olderAccounts: new Set(older.data.map(({ account }) => account)),
    scheduled,
    bills,
    budgeted,
    // What is left, without this month's own budget and spending.
    saved: Object.fromEntries(
      ids.map(id => [
        id,
        (cells[`leftover-${id}`] ?? 0) -
          (cells[`budget-${id}`] ?? 0) -
          (cells[`sum-amount-${id}`] ?? 0),
      ]),
    ),
    countedOneOffs: new Set(),
  };

  // As it was, to find what to ask about; then as sorted, for the amounts.
  const unsorted = suggestBudget(input);
  const spendingIds = getSpendingIds(categories.grouped);
  const months = getLookBackMonths({
    firstFull: unsorted.coverage.firstFull,
    month,
    today,
  });
  const items = findSortItemsInterim({
    transactions: history.data,
    months,
    spendingIds,
    offBudgetPayees,
    suggestion: unsorted,
    unit,
  });
  const suggestion = suggestBudget({
    ...input,
    ...applyChoices({ transactions: history.data, items, choices }),
  });

  return {
    kind: 'ready',
    month,
    bounds: bounds.data,
    suggestion,
    groups: toSetupGroups({
      groups: categories.grouped,
      suggestion,
      items,
      choices,
      budgeted,
      unit,
    }),
    items,
    months,
    partial: unsorted.coverage.partial?.month ?? null,
    transactions: history.data,
    spendingIds,
    unit,
  };
}
