import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';

import { listen, send } from '@actual-app/core/platform/client/connection';
import { toMonthCells } from '@actual-app/core/shared/budget-over-time';
import type { BudgetType } from '@actual-app/core/shared/budget-over-time';
import * as monthUtils from '@actual-app/core/shared/months';
import {
  OUTSIDE_MONTH_GROUPS_PREF,
  parseOutsideMonthGroups,
} from '@actual-app/core/shared/outside-month';
import { findSortItems } from '@actual-app/core/shared/suggested-budget/classify';
import { getCoverage } from '@actual-app/core/shared/suggested-budget/coverage';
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
import { useLocale } from '#hooks/useLocale';
import { usePayees } from '#hooks/usePayees';
import { useQuery } from '#hooks/useQuery';
import { useSyncedPref } from '#hooks/useSyncedPref';

import {
  getSorted,
  hasEnoughHistory,
  LOOK_BACK_MONTHS,
  toSetupGroups,
} from './setupModel';
import type { Choices, SetupGroup } from './setupModel';

const SHEET = ['budget-setup', 'sheet'] as const;

export type BudgetSetupData = {
  month: string;
  bounds: { start: string; end: string };
  /** The calculation on the sorted history. */
  suggestion: SuggestedBudget;
  groups: SetupGroup[];
  /** What to sort, over the look back. None with under 3 full months. */
  items: SortItem[];
  /** How many full months there are to look back over, at most 12. */
  fullMonths: number;
  transactions: readonly HistoryTransaction[];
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
  window: number,
): BudgetSetupState {
  const { t } = useTranslation();
  const locale = useLocale();
  const queryClient = useQueryClient();
  const [outsidePref] = useSyncedPref(OUTSIDE_MONTH_GROUPS_PREF);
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
  // A transfer's payee is the account, and has no name of its own.
  const accountNames = new Map(accounts.map(({ id, name }) => [id, name]));
  const transferNames = new Map(
    payees.data
      .filter(({ transfer_acct }) => transfer_acct != null)
      .map(({ id, transfer_acct }) => [id, accountNames.get(transfer_acct!)]),
  );
  const outsideGroups = parseOutsideMonthGroups(outsidePref);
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
    window,
    lookBack: LOOK_BACK_MONTHS,
    outsideGroups,
  };

  const fullMonths = getCoverage({
    transactions: history.data,
    olderAccounts: input.olderAccounts,
    month,
    today,
  }).full.length;
  const payeeOf = new Map(history.data.map(({ id, payee }) => [id, payee]));
  const categoryNames = new Map(
    categories.list.map(({ id, name }) => [id, name]),
  );
  // Too little history tells nothing apart, so nothing is asked (D3).
  const items = hasEnoughHistory(fullMonths)
    ? findSortItems(input).map(item => ({
        ...item,
        payeeName:
          item.reason.type === 'seasonalMonth'
            ? t('{{category}} in {{month}}', {
                category: categoryNames.get(item.category ?? '') ?? '',
                month: monthUtils.format(item.month, 'MMMM', locale),
              })
            : item.payeeName ||
              transferNames.get(payeeOf.get(item.transactionId) ?? '') ||
              null,
      }))
    : [];
  const suggestion = suggestBudget({
    ...input,
    sorted: getSorted(items, choices),
  });

  return {
    kind: 'ready',
    month,
    bounds: bounds.data,
    suggestion,
    groups: toSetupGroups({ suggestion, items, choices, unit }),
    items,
    fullMonths,
    transactions: history.data,
    unit,
  };
}
