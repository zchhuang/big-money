import type { HistoryTransaction } from '@actual-app/core/shared/suggested-budget/models';
import {
  getHistoryQuery,
  getOlderAccountsQuery,
} from '@actual-app/core/shared/suggested-budget/queries';
import { getHistoryRange } from '@actual-app/core/shared/suggested-budget/suggestBudget';

import { useQuery } from '#hooks/useQuery';

export type SpendingHistory =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | {
      kind: 'ready';
      transactions: readonly HistoryTransaction[];
      /** Accounts in use before the history begins. */
      olderAccounts: ReadonlySet<string>;
    };

/** The year of transactions a usual month is worked out from. */
export function useSpendingHistory(today: string): SpendingHistory {
  const { start, end } = getHistoryRange(today);
  const history = useQuery<HistoryTransaction>(
    () => getHistoryQuery(start, end),
    [start, end],
  );
  const older = useQuery<{ account: string }>(
    () => getOlderAccountsQuery(start),
    [start],
  );
  if (history.error || older.error) return { kind: 'failed' };
  if (history.data == null || older.data == null) return { kind: 'loading' };
  return {
    kind: 'ready',
    transactions: history.data,
    olderAccounts: new Set(older.data.map(({ account }) => account)),
  };
}
