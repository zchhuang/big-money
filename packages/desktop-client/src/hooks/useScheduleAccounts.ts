import { q } from '@actual-app/core/shared/query';
import type { ScheduleAccounts } from '@actual-app/core/shared/schedule-kind';
import { useQuery } from '@tanstack/react-query';

import { aqlQuery } from '#queries/aqlQuery';
import { useSelector } from '#redux';

import { useAccounts } from './useAccounts';
import { usePayees } from './usePayees';

type AccountDay = { account: string; date: string; amount: number };

/**
 * What tells one kind of schedule from another: the accounts behind transfer
 * payees, and which of them look like loans. Read from the budget alone, so a
 * loan does not stop being one when the server is out of reach.
 *
 * Null until it is known; figures wait for it.
 */
export function useScheduleAccounts(): ScheduleAccounts | null {
  const { data: accounts } = useAccounts();
  const { data: payees } = usePayees();
  const prefs = useSelector(state => state.prefs.synced);
  const offBudget = (accounts ?? [])
    .filter(account => account.offbudget === 1)
    .map(account => account.id);
  const { data: owed } = useQuery({
    queryKey: ['schedules', 'owed-accounts', offBudget],
    queryFn: () => readOwedAccounts(offBudget),
    enabled: accounts != null,
    placeholderData: previous => previous,
  });

  if (accounts == null || payees == null || owed == null) {
    return null;
  }
  return {
    transferAccounts: new Map(
      payees.flatMap(payee =>
        payee.transfer_acct ? [[payee.id, payee.transfer_acct]] : [],
      ),
    ),
    // What the owner said on the Wealth page comes first.
    loanAccounts: new Set(
      accounts
        .filter(({ id }) => {
          const chosen = prefs[`wealth-class-${id}`];
          return chosen ? chosen === 'loan' : owed.includes(id);
        })
        .map(({ id }) => id),
    ),
  };
}

/** Off-budget accounts whose first balance was below zero, as a loan's is. */
async function readOwedAccounts(accountIds: string[]): Promise<string[]> {
  if (accountIds.length === 0) {
    return [];
  }
  const { data }: { data: AccountDay[] } = await aqlQuery(
    q('transactions')
      .filter({ account: { $oneof: accountIds } })
      .groupBy(['account', 'date'])
      .orderBy({ date: 'asc' })
      .select(['account', 'date', { amount: { $sum: '$amount' } }]),
  );
  return accountIds.filter(
    id =>
      (data.find(day => day.account === id && day.amount !== 0)?.amount ?? 0) <
      0,
  );
}
