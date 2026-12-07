import type Database from 'better-sqlite3';

import { runSourceIngestion } from '#financial/ingestion';
import type {
  AccountDefinition,
  Currency,
  SourceAdapter,
  SourceBatch,
  SourceIngestionResult,
  SourceRejection,
  SourceTransaction,
} from '#financial/models';
import { createFinancialStore } from '#financial/store';

import { plaidAccount, plaidSourceTransaction } from './normalize';
import type { PlaidAccountInput, PlaidTransactionInput } from './normalize';
import type { PlaidStore } from './store';
import { createVault } from './vault';

// Minor-unit precision is never inferred from a currency code. A currency
// missing from this table is reported and left out until it is added here.
const supportedCurrencies: Readonly<Record<string, number>> = { USD: 2 };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function isOptionalString(value: unknown): value is string | null | undefined {
  return value === undefined || value === null || typeof value === 'string';
}
function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}
// Stored records were written from typed Plaid responses, but they come back
// from the vault as unknown JSON and are checked before use.
function isStoredAccount(
  value: unknown,
): value is PlaidAccountInput & { account_id: string } {
  return (
    isRecord(value) &&
    typeof value.account_id === 'string' &&
    typeof value.name === 'string' &&
    typeof value.type === 'string' &&
    isRecord(value.balances) &&
    isNullableString(value.balances.iso_currency_code) &&
    isNullableString(value.balances.unofficial_currency_code)
  );
}
function isStoredTransaction(value: unknown): value is PlaidTransactionInput {
  return (
    isRecord(value) &&
    typeof value.transaction_id === 'string' &&
    typeof value.account_id === 'string' &&
    typeof value.date === 'string' &&
    typeof value.amount === 'number' &&
    typeof value.name === 'string' &&
    typeof value.pending === 'boolean' &&
    isNullableString(value.iso_currency_code) &&
    isNullableString(value.unofficial_currency_code) &&
    isOptionalString(value.datetime) &&
    isOptionalString(value.merchant_name) &&
    isOptionalString(value.pending_transaction_id)
  );
}
function identity(value: unknown, key: string) {
  const id = isRecord(value) ? value[key] : undefined;
  return typeof id === 'string' ? id : 'unknown';
}
function reason(error: unknown) {
  return error instanceof Error && error.message.startsWith('financial-')
    ? error.message
    : 'normalization-failed';
}

function readItem(
  store: PlaidStore,
  fileId: string,
  itemId: string,
  observedAt: string,
  currencies: Readonly<Record<string, number>>,
): SourceBatch {
  const snapshot = store.sourceSnapshot(fileId, itemId);
  const rejected: SourceRejection[] = [];
  const accounts: { externalId: string; definition: AccountDefinition }[] = [];
  const currencyByAccount = new Map<string, Currency>();
  for (const stored of snapshot.accounts) {
    if (!isStoredAccount(stored)) {
      rejected.push({
        kind: 'account',
        externalId: identity(stored, 'account_id'),
        reason: 'malformed-record',
      });
      continue;
    }
    const code =
      stored.balances.iso_currency_code ??
      stored.balances.unofficial_currency_code;
    const scale = code === null ? undefined : currencies[code];
    if (code === null || scale === undefined) {
      rejected.push({
        kind: 'account',
        externalId: stored.account_id,
        reason: 'unsupported-currency',
      });
      continue;
    }
    const currency = { code, scale };
    currencyByAccount.set(stored.account_id, currency);
    accounts.push({
      externalId: stored.account_id,
      definition: plaidAccount(stored, currency),
    });
  }
  const transactions: SourceTransaction[] = [];
  for (const stored of snapshot.transactions) {
    if (!isStoredTransaction(stored)) {
      rejected.push({
        kind: 'transaction',
        externalId: identity(stored, 'transaction_id'),
        reason: 'malformed-record',
      });
      continue;
    }
    const currency = currencyByAccount.get(stored.account_id);
    if (!currency) {
      rejected.push({
        kind: 'transaction',
        externalId: stored.transaction_id,
        reason: 'account-unavailable',
      });
      continue;
    }
    try {
      transactions.push(plaidSourceTransaction(stored, currency));
    } catch (error) {
      rejected.push({
        kind: 'transaction',
        externalId: stored.transaction_id,
        reason: reason(error),
      });
    }
  }
  return {
    source: { provider: 'plaid', connectionId: itemId },
    version: snapshot.revision,
    observedAt,
    accounts,
    transactions,
    // The Plaid store applies each sync's additions, changes, and removals, so
    // its transaction records are the Item's full current set.
    coverage: { kind: 'full' },
    rejected,
  };
}

// Plaid's adapter for the financial module: one batch per requested Item,
// read from the records the Plaid module already stored. No provider request.
export function createPlaidSource(
  store: PlaidStore,
  fileId: string,
  itemIds: readonly string[],
  currencies: Readonly<Record<string, number>> = supportedCurrencies,
): SourceAdapter {
  return {
    read() {
      const observedAt = new Date().toISOString();
      return itemIds.map(itemId =>
        readItem(store, fileId, itemId, observedAt, currencies),
      );
    },
  };
}

// Feeds one Item's stored records into the financial module for an
// already-authorized budget. Repeatable; never throws for bad data.
export function createPlaidIngestion(
  db: Database.Database,
  encryptionKey: Buffer,
  store: PlaidStore,
) {
  const vault = createVault(encryptionKey);
  return (fileId: string, itemId: string): SourceIngestionResult => {
    const [result] = runSourceIngestion(
      createFinancialStore(db, vault, fileId),
      createPlaidSource(store, fileId, [itemId]),
    );
    return result;
  };
}
export type PlaidIngestion = ReturnType<typeof createPlaidIngestion>;
