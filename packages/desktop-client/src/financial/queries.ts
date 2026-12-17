import { send } from '@actual-app/core/platform/client/connection';
import type {
  AccountEntity,
  FinancialAccountEntity,
  FinancialAccountListEntity,
} from '@actual-app/core/types/models';
import { queryOptions } from '@tanstack/react-query';

export const financialQueries = {
  all: () => ['financial'],
  accounts: () =>
    queryOptions<FinancialAccountListEntity[]>({
      queryKey: [...financialQueries.all(), 'accounts'],
      queryFn: async () => {
        const result = await send('financial-accounts-get');
        // Signed out, no server, a budget that is not synced, or a server
        // without Plaid: there is nothing mapped to sync.
        return 'data' in result ? result.data : [];
      },
      placeholderData: [],
      // Short, so a brief outage or a new mapping shows up on the next sync.
      staleTime: 30 * 1000,
    }),
};

/** Budget accounts that a bank account is mapped to. */
export function mappedAccountIds(
  financialAccounts: FinancialAccountEntity[],
): Array<AccountEntity['id']> {
  return financialAccounts.flatMap(account =>
    account.actualAccountId ? [account.actualAccountId] : [],
  );
}

/**
 * The mapped accounts a Bank Sync of `id` (an account, a group, or all)
 * covers. Mirrors the scope rules of useSyncAccountsMutation; change both
 * together.
 */
export function mappedAccountsInScope(
  id: AccountEntity['id'] | undefined,
  accounts: Array<
    Pick<AccountEntity, 'id' | 'closed' | 'tombstone' | 'offbudget'>
  >,
  mappedIds: Array<AccountEntity['id']>,
): Array<AccountEntity['id']> {
  const open = accounts.filter(
    account =>
      mappedIds.includes(account.id) && !account.closed && !account.tombstone,
  );
  if (id === 'uncategorized') return [];
  if (id === 'onbudget' || id === 'offbudget') {
    const offbudget = id === 'offbudget' ? 1 : 0;
    return open
      .filter(account => account.offbudget === offbudget)
      .map(account => account.id);
  }
  if (id) return open.some(account => account.id === id) ? [id] : [];
  return open.map(account => account.id);
}
