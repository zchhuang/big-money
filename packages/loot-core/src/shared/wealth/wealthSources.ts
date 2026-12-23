import type { BankBalanceCheck } from '#server/financial-sync/models';
import { collectionThrough } from '#shared/account-collections';
import type {
  AccountEntity,
  BankConnectionEntity,
  BankConnectionFreshness,
  FinancialAccountListEntity,
  PortfolioOverview,
} from '#types/models';

import type { TransferLeg } from './wealthModel';

/** What the budget holds, as `readWealthLedger` reads it. */
export type WealthLedger = {
  /** Every row up to today, added up by account and day. */
  totals: Array<{
    account: AccountEntity['id'];
    date: string;
    amount: number;
  }>;
  /** Rows marked as a starting balance. */
  startingRows: Array<{
    account: AccountEntity['id'];
    date: string;
    amount: number;
  }>;
  transfers: TransferLeg[];
  /**
   * The rows the bank data wrote for an account as a whole. Their import ID
   * names the bank account, and outlives its mapping.
   */
  sourceRows: Array<{
    account: AccountEntity['id'];
    imported_id: string;
    /** As written: it can be tomorrow's, unlike in `totals`. */
    date: string;
    amount: number;
  }>;
  /** Each account's last comparison with its bank, where there is one. */
  checks: Record<
    AccountEntity['id'],
    Pick<
      BankBalanceCheck,
      | 'asOf'
      | 'bankBalance'
      | 'difference'
      | 'pending'
      | 'openingWaiting'
      | 'valuationWaiting'
    > | null
  >;
  today: string;
};

/** What has to be known of a connection to count its accounts. */
export type ConnectionReading = Pick<
  BankConnectionFreshness,
  'connectionId'
> & {
  health: Pick<BankConnectionFreshness['health'], 'state'>;
};

/** What the server knows about where the accounts come from. */
export type WealthSources<
  Connection extends ConnectionReading = BankConnectionEntity,
> = {
  /** Null when it could not be read: not the same as having none. */
  accounts: FinancialAccountListEntity[] | null;
  connections: Connection[] | null;
  portfolio: PortfolioOverview | null;
  /** What could not be read now, and why. */
  failures: Array<{
    part: 'accounts' | 'connections' | 'portfolio';
    reason: string;
  }>;
};

// No server behind this budget, or no bank connections on it, is not a
// failure: the figures come from the budget alone.
const NOT_SERVED = new Set([
  'budget-not-synced',
  'no-server',
  'financial-not-configured',
  'financial-invalid-configuration',
  'plaid-not-configured',
]);

/** Whether a refusal says there is nothing to read, not that it failed. */
export function isNotServed(reason: string) {
  return NOT_SERVED.has(reason);
}

/** The bank accounts that fill each budget account. */
export function linksByAccount({ accounts }: Pick<WealthSources, 'accounts'>) {
  const links = new Map<AccountEntity['id'], FinancialAccountListEntity[]>();
  for (const account of accounts ?? []) {
    const id = account.actualAccountId;
    if (id) links.set(id, [...(links.get(id) ?? []), account]);
  }
  return links;
}

/**
 * True while some connection still brings the bank account in. The server
 * lists Plaid's connections only, so one from elsewhere is never called gone,
 * and nor is any while that list could not be read.
 */
export function isConnected(
  account: FinancialAccountListEntity,
  connections: readonly ConnectionReading[] | null,
): boolean {
  return account.connections.some(
    ({ provider, connectionId }) =>
      provider !== 'plaid' ||
      connections === null ||
      connections.some(entry => entry.connectionId === connectionId),
  );
}

/**
 * True while a connection that works still reports the bank account. One that
 * waits for the person, has gone stale, or left the account out of its last
 * refresh does not, and nobody can say while the list could not be read.
 */
export function isReporting(
  account: FinancialAccountListEntity,
  connections: readonly ConnectionReading[] | null,
): boolean {
  return account.connections.some(({ provider, connectionId }) => {
    if (collectionThrough(account, provider, connectionId)?.missing) {
      return false;
    }
    // The server lists Plaid's connections only: elsewhere the reading's own
    // date has to do.
    if (provider !== 'plaid') return true;
    const state = connections?.find(
      entry => entry.connectionId === connectionId,
    )?.health.state;
    return (
      state !== undefined && state !== 'stale' && state !== 'action_needed'
    );
  });
}
