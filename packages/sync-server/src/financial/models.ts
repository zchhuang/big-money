import type { FinancialAccountEntity } from '@actual-app/core/types/models';

import type {
  PortfolioSummary,
  SourceActivityWindow,
  SourceHoldings,
  SourceSecurity,
} from './portfolio/models';

export type Json =
  | null
  | boolean
  | number
  | string
  | Json[]
  | { [key: string]: Json };
export type Source = { provider: string; connectionId: string };
export type Currency = { code: string; scale: number };
// Signed integer minor units serialized as text: inflows positive, outflows negative.
export type Money = Currency & { minor: string };
// The account shape is the wire contract of the /financial API, so it is
// defined once, in loot-core, where the client reads it.
export type FinancialAccount = FinancialAccountEntity;
export type AccountDefinition = Pick<
  FinancialAccountEntity,
  'name' | 'type' | 'currency'
> & {
  /**
   * What identifies the bank account across connections, when the source
   * can say: Plaid's institution, account type, subtype and mask. Two
   * accounts with the same one are the same bank account linked twice.
   * Stored sealed with the account and never sent to the app.
   */
  fingerprint?: string;
};
/**
 * An account's definition as stored, sealed: what the source reports, and
 * what the owner decided about it. Never sent to the app.
 */
export type StoredAccountDefinition = AccountDefinition & {
  /**
   * Accounts the owner said are a different bank account despite the same
   * fingerprint ("This is a different account"); never asked again.
   */
  distinctFrom?: string[];
  /**
   * Per budget (its file ID): the account this one replaced there, the
   * start date that one had and, since W2.3 slice 4 M2, its whole mapping
   * there, so undoing the replacement puts it back exactly.
   */
  replaced?: Record<
    string,
    {
      account: string;
      importStartDate: string | null;
      mapping?: MappingSnapshot;
    }
  >;
};
/**
 * One account's mapping in one budget as stored: its budget account, start
 * date and opening row, and each of its transactions' links there.
 */
export type MappingSnapshot = {
  actualAccountId: string;
  importStartDate: string | null;
  openingTransactionId: string | null;
  transactions: {
    transactionId: string;
    actualTransactionId: string | null;
    removalAcknowledged: number;
    removalExcluded: number;
  }[];
};
/** A budget row a replacement pairs with one of the new account's rows. */
export type AdoptedRow = { canonicalId: string; actualTransactionId: string };
/** An account with its stored definition, read with one unseal. */
export type AccountEntry = {
  account: FinancialAccountEntity;
  definition: StoredAccountDefinition;
};
// What a source reports an account holds, as of when the source last
// updated it. Signed like transactions: an asset is positive, a debt
// (a card or loan balance owed) negative.
export type AccountBalance = { current: Money; asOf: string };
// What an account held on one day (YYYY-MM-DD, UTC day of `asOf`).
export type DailyBalance = AccountBalance & { accountId: string; day: string };
export type StoredAccountBalance = AccountBalance & {
  accountId: string;
  source: Source;
  /** The batch of that source that last read it. */
  version: number;
};
/**
 * Who the money went to or came from, as the source names them. Used to
 * match a refund or repayment to the purchase it pays back.
 */
export type Counterparty = {
  name: string;
  kind: 'merchant' | 'person';
  /** The source's stable ID for the counterparty, when it has one. */
  entityId?: string;
};
export type Observation = {
  externalId: string;
  accountId: string; // Canonical account ID, resolved before ingestion.
  sourceAccountId: string;
  version: number; // Monotonic source batch sequence, stable across retries.
  observedAt: string;
  date: string; // Calendar date supplied by source; never inferred from server timezone.
  bookedAt?: string;
  amount: Money;
  description: string;
  status: 'pending' | 'posted' | 'removed';
  verification: 'verified' | 'unverified';
  // The source categorized it as a transfer between accounts or a card
  // payment. Left out when the source has no such category.
  transferHint?: boolean;
  // Left out when the source names nobody, or the money moved between the
  // user's own accounts.
  counterparty?: Counterparty;
  // The source calls it a refund: a Plaid name saying "refund" or "return",
  // or a Venmo refund. Left out when it says nothing.
  refundHint?: boolean;
  replacesExternalId?: string;
  raw: Json;
};
export type FinancialTransaction = Omit<
  Observation,
  'raw' | 'replacesExternalId'
> & {
  id: string;
  source: Source;
  settlement: 'pending' | 'posted';
};
export type StoredFinancialTransaction = {
  value: FinancialTransaction;
  actualTransactionId: string | null;
  // The app reported that the removed transaction has no row in the budget.
  removalAcknowledged: boolean;
  // The source removed it before its account was mapped in this budget, so
  // the removal does not apply to this budget's rows.
  removalExcluded: boolean;
};
export type IngestionResult = {
  externalId: string;
  id: string;
  outcome: 'created' | 'updated' | 'unchanged' | 'stale' | 'superseded';
};
// What a source knows about a transaction before the financial module has
// resolved its account or assigned the batch version.
export type SourceTransaction = Omit<
  Observation,
  'accountId' | 'version' | 'observedAt'
>;
export type SourceRejection = {
  kind:
    | 'account'
    | 'transaction'
    | 'balance'
    | 'security'
    | 'holding'
    | 'activity';
  externalId: string;
  reason: string;
  // An activity record's own date, when it can be read: only that day's
  // figures are unknown without it.
  date?: string;
};
// One read of one connection. `version` only ever increases for a connection
// and is the same when the same source state is read again.
export type SourceBatch = {
  source: Source;
  version: number;
  observedAt: string;
  // `balance`: what the source says the account holds. `null` when the source
  // reports none now (a balance kept from earlier is forgotten); left out by
  // a source that does not report balances (a kept one stays).
  // `observedAt`: when the source itself last fetched the account, if it
  // differs from the batch's (Plaid re-sends stored accounts with each
  // batch); defaults to the batch's.
  accounts: {
    externalId: string;
    definition: AccountDefinition;
    balance?: AccountBalance | null;
    observedAt?: string;
  }[];
  // Whether `accounts` (with rejected accounts) is every account the
  // connection still has. Default true: an account a complete batch leaves
  // out is shown as no longer returned (FINANCIAL_DATA.md, When each account
  // was last collected). A source that reads only some accounts at a time,
  // such as a file import, sets false, so the accounts it does not list are
  // not flagged.
  accountsComplete?: boolean;
  transactions: SourceTransaction[];
  // `full`: transactions plus rejected transactions are everything the
  // connection currently holds, so any other known transaction was removed.
  // `partial`: only the listed transactions changed; removals are explicit.
  coverage: { kind: 'full' } | { kind: 'partial'; removed: string[] };
  // Records the adapter could not normalize. Reported, never ingested, and
  // never treated as removed.
  rejected: SourceRejection[];
  // Investment data (financial/portfolio). Never becomes budget rows.
  // Securities the holdings or activity mention, unless already known.
  securities?: SourceSecurity[];
  // One full position set per listed account; unlisted accounts unchanged.
  holdings?: SourceHoldings[];
  // A partial read of investment activity for one date window.
  activity?: SourceActivityWindow;
};
// Every source (Plaid, a wallet export, a file import) implements this and
// nothing else. Adapters normalize; they never write the ledger.
export type SourceAdapter = { read(): SourceBatch[] };
export type SourceIngestionSummary = {
  source: Source;
  version: number;
  accounts: number;
  created: number;
  updated: number;
  unchanged: number;
  removed: number;
  ignored: number; // Stale or superseded observations the store kept on record.
  rejected: SourceRejection[];
  // Present when the batch had investment data.
  portfolio?: PortfolioSummary;
};
export type SourceIngestionResult =
  | ({ status: 'ok' } & SourceIngestionSummary)
  | { status: 'failed'; source: Source | null; reason: string };
export type Vault = {
  seal(value: unknown, context: string): string;
  open(value: string, context: string): unknown;
};
