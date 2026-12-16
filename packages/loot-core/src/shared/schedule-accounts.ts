import { q } from '#shared/query';
import type { Query } from '#shared/query';
import type { AccountEntity, PayeeEntity } from '#types/models';

import type { ScheduleAccounts } from './schedule-kind';

type AccountDay = { account: string; date: string; amount: number };

/** Off-budget accounts whose first balance was below zero, as a loan's is. */
export async function readOwedAccounts(
  query: (query: Query) => Promise<{ data: unknown }>,
  accountIds: readonly string[],
): Promise<string[]> {
  if (accountIds.length === 0) {
    return [];
  }
  const data = (
    await query(
      q('transactions')
        .filter({ account: { $oneof: [...accountIds] } })
        .groupBy(['account', 'date'])
        .orderBy({ date: 'asc' })
        .select(['account', 'date', { amount: { $sum: '$amount' } }]),
    )
  ).data as AccountDay[];
  return accountIds.filter(
    id =>
      (data.find(day => day.account === id && day.amount !== 0)?.amount ?? 0) <
      0,
  );
}

/** What tells one kind of schedule from another, as the figures need it. */
export function toScheduleAccounts({
  accounts,
  payees,
  owed,
  choiceOf,
}: {
  accounts: readonly Pick<AccountEntity, 'id'>[];
  payees: readonly Pick<PayeeEntity, 'id' | 'transfer_acct'>[];
  /** As `readOwedAccounts` finds them. */
  owed: readonly string[];
  /** What the owner said on the Wealth page, which comes first. */
  choiceOf: (id: AccountEntity['id']) => unknown;
}): ScheduleAccounts {
  return {
    transferAccounts: new Map(
      payees.flatMap(({ id, transfer_acct }) =>
        transfer_acct ? [[id, transfer_acct]] : [],
      ),
    ),
    loanAccounts: new Set(
      accounts
        .filter(({ id }) => {
          const chosen = choiceOf(id);
          return chosen ? chosen === 'loan' : owed.includes(id);
        })
        .map(({ id }) => id),
    ),
  };
}
