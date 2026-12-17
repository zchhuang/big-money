import { collectionThrough } from '@actual-app/core/shared/account-collections';
import type {
  AccountEntity,
  FinancialAccountListEntity,
} from '@actual-app/core/types/models';

/**
 * A connection's bank accounts that "Add to budget" adds: those going
 * nowhere in this budget. Left out are a bank account linked again
 * (`looksLike`), whose note under Accounts asks about it, and one the last
 * refresh left out, which would bring nothing new, and one the person keeps
 * out of this budget.
 */
export function accountsToAdd(
  accounts: readonly FinancialAccountListEntity[],
  provider: string,
  connectionId: string,
): FinancialAccountListEntity[] {
  return accounts.filter(
    account =>
      account.actualAccountId === null &&
      !account.looksLike &&
      !account.leftOut &&
      !collectionThrough(account, provider, connectionId)?.missing,
  );
}

/**
 * The open budget accounts that may already be one of these bank accounts,
 * so the person is asked before a second one is made: those no bank account
 * fills, and those filled by a bank account one of these may be linked
 * again from.
 */
export function possibleMatches(
  adding: readonly FinancialAccountListEntity[],
  allAccounts: readonly FinancialAccountListEntity[],
  budgetAccounts: readonly AccountEntity[],
): AccountEntity[] {
  const filled = new Set(allAccounts.map(account => account.actualAccountId));
  const alike = new Set(adding.flatMap(account => account.maybeSameAs ?? []));
  const filledByAlike = new Set(
    allAccounts
      .filter(account => alike.has(account.id))
      .map(account => account.actualAccountId),
  );
  // An investment account can only go to an off-budget account.
  const onlyOffBudget = adding.every(account => account.type === 'investment');
  return budgetAccounts.filter(
    account =>
      !account.closed &&
      (filledByAlike.has(account.id) ||
        (!filled.has(account.id) &&
          (!onlyOffBudget || Boolean(account.offbudget)))),
  );
}

/**
 * The accounts the app adds without being asked, by the connection that
 * brings them: nobody decided about them, in any budget (the server's
 * answer), and they are not a bank account linked again.
 */
export function undecidedAccounts(
  accounts: readonly FinancialAccountListEntity[],
): Map<string, FinancialAccountListEntity[]> {
  const byConnection = new Map<string, FinancialAccountListEntity[]>();
  for (const account of accounts) {
    if (!account.undecided) continue;
    const connection = account.connections.find(
      ({ provider, connectionId }) =>
        provider === 'plaid' &&
        accountsToAdd([account], provider, connectionId).length > 0,
    );
    if (!connection) continue;
    const list = byConnection.get(connection.connectionId) ?? [];
    byConnection.set(connection.connectionId, [...list, account]);
  }
  return byConnection;
}
