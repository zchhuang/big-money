import type Database from 'better-sqlite3';

import { runSourceIngestion } from '#financial/ingestion';
import type {
  AccountBalance,
  Currency,
  SourceAdapter,
  SourceBatch,
  SourceIngestionResult,
  SourceRejection,
  SourceTransaction,
} from '#financial/models';
import { isFinancialDataError } from '#financial/service';
import { createFinancialStore } from '#financial/store';

import {
  plaidAccount,
  plaidBalance,
  plaidSourceTransaction,
} from './normalize';
import type {
  PlaidAccountInput,
  PlaidBalanceInput,
  PlaidTransactionInput,
} from './normalize';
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
function isOptionalNumber(value: unknown): value is number | null | undefined {
  return value === undefined || value === null || typeof value === 'number';
}
// Stored records were written from typed Plaid responses, but they come back
// from the vault as unknown JSON and are checked before use.
function isStoredAccount(
  value: unknown,
): value is PlaidAccountInput & PlaidBalanceInput & { account_id: string } {
  return (
    isRecord(value) &&
    typeof value.account_id === 'string' &&
    typeof value.name === 'string' &&
    typeof value.type === 'string' &&
    isRecord(value.balances) &&
    isNullableString(value.balances.iso_currency_code) &&
    isNullableString(value.balances.unofficial_currency_code) &&
    isOptionalNumber(value.balances.current) &&
    isOptionalString(value.balances.last_updated_datetime)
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
function reason(error: unknown) {
  return isFinancialDataError(error) ? error.message : 'normalization-failed';
}

function readItem(
  store: PlaidStore,
  profileId: string,
  itemId: string,
  observedAt: string,
  currencies: Readonly<Record<string, number>>,
): SourceBatch {
  const snapshot = store.sourceSnapshot(profileId, itemId);
  const rejected: SourceRejection[] = [];
  const accounts: SourceBatch['accounts'] = [];
  const currencyByAccount = new Map<string, Currency>();
  // A record that fails its check is reported under its stored ID, which is
  // the Plaid ID it was written with, so it is still held, never removed.
  for (const { id, value: stored, updatedAt } of snapshot.accounts) {
    if (!isStoredAccount(stored)) {
      rejected.push({
        kind: 'account',
        externalId: id,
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
    // A balance Plaid reports but that cannot be read exactly is reported
    // on its own, and a balance kept from earlier stays (a rejected record
    // never counts as gone); the account and its transactions still import.
    let balance: AccountBalance | null | undefined;
    try {
      balance = plaidBalance(stored, currency, updatedAt);
    } catch (error) {
      rejected.push({
        kind: 'balance',
        externalId: stored.account_id,
        reason: reason(error),
      });
      balance = undefined;
    }
    accounts.push({
      externalId: stored.account_id,
      definition: plaidAccount(stored, currency),
      balance,
    });
  }
  const transactions: SourceTransaction[] = [];
  for (const { id, value: stored } of snapshot.transactions) {
    if (!isStoredTransaction(stored)) {
      rejected.push({
        kind: 'transaction',
        externalId: id,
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
  profileId: string,
  itemIds: readonly string[],
): SourceAdapter {
  return {
    read() {
      const observedAt = new Date().toISOString();
      return itemIds.map(itemId =>
        readItem(store, profileId, itemId, observedAt, supportedCurrencies),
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
  return (profileId: string, itemId: string): SourceIngestionResult => {
    const [result] = runSourceIngestion(
      createFinancialStore(db, vault, profileId),
      createPlaidSource(store, profileId, [itemId]),
    );
    return result;
  };
}
export type PlaidIngestion = ReturnType<typeof createPlaidIngestion>;
