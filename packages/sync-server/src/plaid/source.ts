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
import type {
  SourceActivity,
  SourceHoldings,
  SourcePosition,
  SourceSecurity,
} from '#financial/portfolio/models';
import { isFinancialDataError } from '#financial/service';
import { createFinancialStore } from '#financial/store';
import { isCalendarDate } from '#financial/validation';
import { log, logIdOf, withLogContext } from '#logging/logger';

import { isActivityWindow } from './activity-window';
import {
  plaidAccount,
  plaidActivity,
  plaidBalance,
  plaidPosition,
  plaidSecurity,
  plaidSourceTransaction,
} from './normalize';
import type {
  PlaidAccountInput,
  PlaidActivityInput,
  PlaidBalanceInput,
  PlaidPositionInput,
  PlaidSecurityInput,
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
    isOptionalString(value.merchant_entity_id) &&
    isOptionalString(value.pending_transaction_id)
  );
}
function isNullableNumber(value: unknown): value is number | null {
  return value === null || typeof value === 'number';
}
function isStoredSecurity(value: unknown): value is PlaidSecurityInput {
  return (
    isRecord(value) &&
    typeof value.security_id === 'string' &&
    isNullableString(value.name) &&
    isNullableString(value.ticker_symbol) &&
    isOptionalString(value.figi) &&
    isNullableString(value.type) &&
    isOptionalString(value.subtype) &&
    (value.is_cash_equivalent === null ||
      typeof value.is_cash_equivalent === 'boolean') &&
    isNullableNumber(value.close_price) &&
    isNullableString(value.close_price_as_of) &&
    isNullableString(value.iso_currency_code) &&
    isNullableString(value.unofficial_currency_code)
  );
}
// Plaid's tax lots leave out what an institution does not report.
function isStoredTaxLot(value: unknown) {
  return (
    isRecord(value) &&
    isOptionalNumber(value.quantity) &&
    isOptionalNumber(value.cost_basis) &&
    isOptionalString(value.original_purchase_datetime) &&
    (value.position_type === undefined ||
      value.position_type === null ||
      value.position_type === 'LONG' ||
      value.position_type === 'SHORT')
  );
}
function isStoredHolding(value: unknown): value is PlaidPositionInput {
  return (
    isRecord(value) &&
    typeof value.account_id === 'string' &&
    typeof value.security_id === 'string' &&
    typeof value.quantity === 'number' &&
    typeof value.institution_price === 'number' &&
    isOptionalString(value.institution_price_as_of) &&
    typeof value.institution_value === 'number' &&
    isNullableNumber(value.cost_basis) &&
    isNullableString(value.iso_currency_code) &&
    isNullableString(value.unofficial_currency_code) &&
    (value.tax_lots === undefined ||
      value.tax_lots === null ||
      (Array.isArray(value.tax_lots) && value.tax_lots.every(isStoredTaxLot)))
  );
}
function isStoredActivity(value: unknown): value is PlaidActivityInput {
  return (
    isRecord(value) &&
    typeof value.investment_transaction_id === 'string' &&
    typeof value.account_id === 'string' &&
    isNullableString(value.security_id) &&
    typeof value.date === 'string' &&
    isCalendarDate(value.date) &&
    typeof value.name === 'string' &&
    typeof value.quantity === 'number' &&
    typeof value.amount === 'number' &&
    typeof value.price === 'number' &&
    isNullableNumber(value.fees) &&
    typeof value.type === 'string' &&
    typeof value.subtype === 'string' &&
    isNullableString(value.iso_currency_code) &&
    isNullableString(value.unofficial_currency_code)
  );
}
function reason(error: unknown) {
  if (error instanceof Error && error.message === 'unsupported-currency') {
    return error.message;
  }
  return isFinancialDataError(error) ? error.message : 'normalization-failed';
}

// The Item's institution, when Link reported it.
function institutionOf(metadata: unknown): string | null {
  return isRecord(metadata) && typeof metadata.institution_id === 'string'
    ? metadata.institution_id
    : null;
}
// What names the bank account across Items: an Item linked again gives its
// accounts new IDs, but the institution, type, subtype and mask stay. None
// without an institution or a mask, which alone cannot tell two accounts
// apart.
function fingerprint(
  institution: string | null,
  stored: Record<string, unknown>,
): { fingerprint?: string } {
  const { mask, type, subtype } = stored;
  if (institution === null || typeof mask !== 'string' || mask === '') {
    return {};
  }
  return {
    fingerprint: [
      'plaid',
      institution,
      String(type),
      typeof subtype === 'string' ? subtype : '',
      mask,
    ].join('|'),
  };
}

function readItem(
  store: PlaidStore,
  profileId: string,
  itemId: string,
  observedAt: string,
  currencies: Readonly<Record<string, number>>,
): SourceBatch {
  const snapshot = store.sourceSnapshot(profileId, itemId);
  const institution = institutionOf(store.metadata(profileId, itemId));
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
      definition: {
        ...plaidAccount(stored, currency),
        ...fingerprint(institution, stored),
      },
      balance,
      // When /accounts/get last returned it: every batch re-sends the
      // stored accounts, whatever read started it.
      observedAt: updatedAt,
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
  const securities: SourceSecurity[] = [];
  for (const { id, value: stored } of snapshot.securities) {
    if (!isStoredSecurity(stored)) {
      rejected.push({
        kind: 'security',
        externalId: id,
        reason: 'malformed-record',
      });
      continue;
    }
    try {
      securities.push(plaidSecurity(stored));
    } catch (error) {
      rejected.push({
        kind: 'security',
        externalId: id,
        reason: reason(error),
      });
    }
  }
  // Holdings are sent only for investment accounts the last holdings read
  // covered, each as its full set or not at all.
  const byAccount = new Map<string, SourcePosition[]>();
  const failed = new Map<string, string>();
  for (const { value: stored } of snapshot.holdings) {
    const accountId = isRecord(stored) ? stored.account_id : undefined;
    if (typeof accountId !== 'string') continue; // No account to report under.
    if (!isStoredHolding(stored)) {
      failed.set(accountId, failed.get(accountId) ?? 'malformed-record');
      continue;
    }
    try {
      const positions = byAccount.get(accountId) ?? [];
      positions.push(plaidPosition(stored, currencies));
      byAccount.set(accountId, positions);
    } catch (error) {
      failed.set(accountId, failed.get(accountId) ?? reason(error));
    }
  }
  const investmentAccounts = new Set(
    accounts
      .filter(entry => entry.definition.type === 'investment')
      .map(entry => entry.externalId),
  );
  const holdings: SourceHoldings[] = [];
  for (const { id } of snapshot.investmentAccounts) {
    if (!investmentAccounts.has(id)) continue;
    const failure = failed.get(id);
    if (failure) {
      rejected.push({ kind: 'holding', externalId: id, reason: failure });
      continue;
    }
    holdings.push({ sourceAccountId: id, positions: byAccount.get(id) ?? [] });
  }
  // Activity is sent as the window the reads covered, with the stored rows
  // dated in it: within it, they are what Plaid last returned, so a record
  // the financial module holds and the window leaves out is missing. Rows
  // from before a window was recorded, or outside it, are not sent, and with
  // no window recorded there is no activity part at all.
  const [covered] = snapshot.activityWindow;
  const window =
    covered && isActivityWindow(covered.value) ? covered.value : null;
  const inWindow = window
    ? snapshot.activity.filter(({ value }) => {
        // A malformed row is sent (as rejected) unless its date shows it is
        // outside the window.
        const date = isRecord(value) ? value.date : undefined;
        return (
          !isCalendarDate(date) || (date >= window.from && date <= window.to)
        );
      })
    : [];
  const records: SourceActivity[] = [];
  for (const { id, value: stored } of inWindow) {
    if (!isStoredActivity(stored)) {
      rejected.push({
        kind: 'activity',
        externalId: id,
        reason: 'malformed-record',
        ...(isRecord(stored) && isCalendarDate(stored.date)
          ? { date: stored.date }
          : {}),
      });
      continue;
    }
    try {
      records.push(plaidActivity(stored, currencies));
    } catch (error) {
      rejected.push({
        kind: 'activity',
        externalId: id,
        reason: reason(error),
        date: stored.date,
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
    ...(securities.length ? { securities } : {}),
    ...(snapshot.investmentAccounts.length ? { holdings } : {}),
    ...(window
      ? {
          activity: {
            window: { from: window.from, to: window.to },
            // The daily read's own time: this batch may follow a holdings
            // read that asked Plaid for no activity.
            readAt: window.readAt,
            records,
          },
        }
      : {}),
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
    logIngestion(itemId, result);
    return result;
  };
}
function logIngestion(itemId: string, result: SourceIngestionResult) {
  withLogContext({ conn: logIdOf(itemId) }, () => {
    if (result.status === 'failed') {
      log.warn('bank.ingest', { outcome: 'failed', reason: result.reason });
      return;
    }
    const { accounts, created, updated, unchanged, removed, ignored } = result;
    const rejected = result.rejected.length;
    log[rejected > 0 ? 'warn' : 'info']('bank.ingest', {
      outcome: 'ok',
      accounts,
      created,
      updated,
      unchanged,
      removed,
      ignored,
      rejected,
    });
  });
}
export type PlaidIngestion = ReturnType<typeof createPlaidIngestion>;
