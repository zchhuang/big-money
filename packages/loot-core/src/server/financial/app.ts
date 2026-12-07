import * as asyncStorage from '#platform/server/asyncStorage';
import * as connection from '#platform/server/connection';
import { createApp } from '#server/app';
import * as db from '#server/db';
import { PostError } from '#server/errors';
import { applyLedgerPlan } from '#server/financial-sync/coordinator';
import type { LedgerSyncResult } from '#server/financial-sync/coordinator';
import { getJSON, post } from '#server/post';
import { getPrefs } from '#server/prefs';
import { getServer } from '#server/server-config';
import type {
  FinancialAccountEntity,
  LedgerAcknowledgement,
  LedgerPlan,
} from '#types/models';

export type FinancialHandlers = {
  'financial-accounts-get': typeof getFinancialAccounts;
  'financial-account-map': typeof mapFinancialAccount;
  'financial-sync': typeof syncFinancialLedger;
};

type FinancialResult<T> = { data: T } | { error: string };

type ServerConfig = NonNullable<ReturnType<typeof getServer>>;
type Session = {
  server: ServerConfig;
  headers: { 'X-ACTUAL-TOKEN': string; 'X-Actual-File-Id': string };
};

// The sync server's financial and Plaid modules are scoped to one synced
// budget, so every request carries the user's session and this budget's
// cloud file ID.
async function session(): Promise<Session | { error: string }> {
  const userToken = await asyncStorage.getItem('user-token');
  if (!userToken) return { error: 'unauthorized' };
  const fileId = getPrefs()?.cloudFileId;
  if (!fileId) return { error: 'budget-not-synced' };
  const server = getServer();
  if (!server) return { error: 'no-server' };
  return {
    server,
    headers: { 'X-ACTUAL-TOKEN': userToken, 'X-Actual-File-Id': fileId },
  };
}

async function settle<T>(send: () => Promise<T>): Promise<FinancialResult<T>> {
  try {
    return { data: await send() };
  } catch (error) {
    if (error instanceof PostError) return { error: error.reason };
    throw error;
  }
}

async function request<T>(
  path: string,
  body: unknown,
): Promise<FinancialResult<T>> {
  const current = await session();
  if ('error' in current) return current;
  return settle<T>(() =>
    post(current.server.FINANCIAL_SERVER + path, body, current.headers),
  );
}

async function getFinancialAccounts() {
  return request<FinancialAccountEntity[]>('/accounts', {});
}

async function mapFinancialAccount({
  id,
  actualAccountId,
  importStartDate,
}: {
  id: FinancialAccountEntity['id'];
  actualAccountId: string;
  importStartDate: string | null;
}): Promise<FinancialResult<FinancialAccountEntity>> {
  // The server cannot see the budget, so the local account is checked here.
  const account = await db.getAccount(actualAccountId);
  if (!account || account.tombstone) return { error: 'account-not-found' };
  if (account.closed) return { error: 'account-closed' };
  return request<FinancialAccountEntity>(
    `/accounts/${encodeURIComponent(id)}/map`,
    { actualAccountId, importStartDate },
  );
}

export type BankRefresh = {
  /** False when the server has no Plaid configured; nothing was refreshed. */
  configured: boolean;
  refreshed: number;
  /** itemId is null when the connections could not be listed at all. */
  failed: Array<{ itemId: string | null; error: string }>;
};

export type FinancialSyncResult = {
  refresh: BankRefresh;
  ledger: LedgerSyncResult;
};

/**
 * Pulls fresh activity from every bank connection, then brings the budget to
 * the server's ledger plan. A failed refresh does not stop the budget update:
 * the plan reflects whatever the server already stored.
 */
async function refreshBanks(current: Session): Promise<BankRefresh> {
  const plaid = current.server.PLAID_SERVER;
  const items = await settle<Array<{ id: string }>>(() =>
    getJSON(plaid + '/items', current.headers),
  );
  if ('error' in items) {
    return {
      configured: items.error !== 'plaid-not-configured',
      refreshed: 0,
      failed:
        items.error === 'plaid-not-configured'
          ? []
          : [{ itemId: null, error: items.error }],
    };
  }
  const refresh: BankRefresh = { configured: true, refreshed: 0, failed: [] };
  // One at a time: each refresh holds the server's lock for its connection
  // and makes provider requests, so there is nothing to gain from overlap.
  for (const { id } of items.data) {
    const result = await settle(() =>
      post(
        `${plaid}/items/${encodeURIComponent(id)}/transactions`,
        {},
        current.headers,
      ),
    );
    if ('error' in result) {
      refresh.failed.push({ itemId: id, error: result.error });
    } else {
      refresh.refreshed++;
    }
  }
  return refresh;
}

async function runSync(): Promise<FinancialResult<FinancialSyncResult>> {
  const current = await session();
  if ('error' in current) return current;
  const refresh = await refreshBanks(current);

  // Amounts are planned in the budget's currency; Big Money budgets are USD
  // until a currency setting exists.
  const plan = await request<LedgerPlan>('/plan', { budgetCurrency: 'USD' });
  if ('error' in plan) return plan;

  // Open transaction lists and balances refresh on this event, as they do
  // after Actual's own bank sync.
  function announceChanges() {
    connection.send('sync-event', {
      type: 'success',
      tables: ['transactions', 'accounts'],
    });
  }

  try {
    const ledger = await applyLedgerPlan(
      plan.data,
      async (acknowledgement: LedgerAcknowledgement) => {
        // Throwing here leaves the written rows unacknowledged; the next sync
        // finds them by import ID and acknowledges them without rewriting.
        await post(
          current.server.FINANCIAL_SERVER + '/acknowledge',
          acknowledgement,
          current.headers,
        );
      },
    );
    return { data: { refresh, ledger } };
  } catch (error) {
    // Only the acknowledgement makes a request here, after the budget writes:
    // the budget is consistent and the next sync finishes the job.
    if (error instanceof PostError) {
      return { error: 'financial-sync-incomplete' };
    }
    throw error;
  } finally {
    // Rows may have been written even when the run stopped partway.
    announceChanges();
  }
}

let running: Promise<unknown> | null = null;

// One sync at a time on this device: two overlapping runs would both see a
// planned row as missing and both add it.
async function syncFinancialLedger(): Promise<
  FinancialResult<FinancialSyncResult>
> {
  if (running) return { error: 'financial-sync-in-progress' };
  const run = runSync();
  running = run;
  try {
    return await run;
  } finally {
    running = null;
  }
}

export const app = createApp<FinancialHandlers>();
app.method('financial-accounts-get', getFinancialAccounts);
app.method('financial-account-map', mapFinancialAccount);
app.method('financial-sync', syncFinancialLedger);
