import type { ImportTransactionEntity } from '@actual-app/core/types/models';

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
export type AccountDefinition = {
  name: string;
  type: 'bank' | 'credit_card' | 'wallet' | 'loan' | 'investment' | 'other';
  currency: Currency;
};
export type FinancialAccount = AccountDefinition & {
  id: string;
  actualAccountId: string | null;
  // Transactions dated before this calendar day stay out of the ledger.
  importStartDate: string | null;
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
};
export type IngestionResult = {
  externalId: string;
  id: string;
  outcome: 'created' | 'updated' | 'unchanged' | 'stale' | 'superseded';
};
export type LedgerProjection = {
  upserts: {
    canonicalId: string;
    actualTransactionId: string | null;
    transaction: ImportTransactionEntity;
  }[];
  deletions: { canonicalId: string; actualTransactionId: string }[];
  excluded: {
    canonicalId: string;
    reason:
      | 'pending'
      | 'unverified'
      | 'unmapped-account'
      | 'before-import-start'
      | 'currency-mismatch'
      | 'amount-not-representable';
  }[];
};
// What a source knows about a transaction before the financial module has
// resolved its account or assigned the batch version.
export type SourceTransaction = Omit<
  Observation,
  'accountId' | 'version' | 'observedAt'
>;
export type SourceRejection = {
  kind: 'account' | 'transaction';
  externalId: string;
  reason: string;
};
// One read of one connection. `version` only ever increases for a connection
// and is the same when the same source state is read again.
export type SourceBatch = {
  source: Source;
  version: number;
  observedAt: string;
  accounts: { externalId: string; definition: AccountDefinition }[];
  transactions: SourceTransaction[];
  // `full`: transactions plus rejected transactions are everything the
  // connection currently holds, so any other known transaction was removed.
  // `partial`: only the listed transactions changed; removals are explicit.
  coverage: { kind: 'full' } | { kind: 'partial'; removed: string[] };
  // Records the adapter could not normalize. Reported, never ingested, and
  // never treated as removed.
  rejected: SourceRejection[];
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
};
export type SourceIngestionResult =
  | ({ status: 'ok' } & SourceIngestionSummary)
  | { status: 'failed'; source: Source | null; reason: string };
export type Vault = {
  seal(value: unknown, context: string): string;
  open(value: string, context: string): unknown;
};
