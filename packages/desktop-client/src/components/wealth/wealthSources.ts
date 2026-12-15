import type { BankBalanceCheck } from '@actual-app/core/server/financial-sync/models';
import type {
  AccountEntity,
  BankConnectionEntity,
  FinancialAccountListEntity,
  PortfolioOverview,
} from '@actual-app/core/types/models';

import type { TransferLeg } from './wealthModel';

/** What the budget holds, as `wealthQueries.ledger` reads it. */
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
  sourceRows: Array<{ account: AccountEntity['id']; imported_id: string }>;
  /** Each account's last comparison with its bank, where there is one. */
  checks: Record<
    AccountEntity['id'],
    Pick<
      BankBalanceCheck,
      | 'bankBalance'
      | 'difference'
      | 'pending'
      | 'openingWaiting'
      | 'valuationWaiting'
    > | null
  >;
  today: string;
};

/** What the server knows about where the accounts come from. */
export type WealthSources = {
  /** Null when it could not be read: not the same as having none. */
  accounts: FinancialAccountListEntity[] | null;
  connections: BankConnectionEntity[] | null;
  portfolio: PortfolioOverview | null;
  /** What could not be read now, and why. */
  failures: Array<{
    part: 'accounts' | 'connections' | 'portfolio';
    reason: string;
  }>;
};

/** The bank accounts that fill each budget account. */
export function linksByAccount(sources: WealthSources) {
  const links = new Map<AccountEntity['id'], FinancialAccountListEntity[]>();
  for (const account of sources.accounts ?? []) {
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
  connections: readonly BankConnectionEntity[] | null,
): boolean {
  return account.connections.some(
    ({ provider, connectionId }) =>
      provider !== 'plaid' ||
      connections === null ||
      connections.some(entry => entry.connectionId === connectionId),
  );
}
