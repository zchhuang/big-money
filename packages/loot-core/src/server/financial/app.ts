import * as asyncStorage from '#platform/server/asyncStorage';
import { createApp } from '#server/app';
import * as db from '#server/db';
import { PostError } from '#server/errors';
import { post } from '#server/post';
import { getPrefs } from '#server/prefs';
import { getServer } from '#server/server-config';
import type { FinancialAccountEntity } from '#types/models';

export type FinancialHandlers = {
  'financial-accounts-get': typeof getFinancialAccounts;
  'financial-account-map': typeof mapFinancialAccount;
};

type FinancialResult<T> = { data: T } | { error: string };

// The sync server's financial module is scoped to one synced budget, so every
// request carries the user's session and this budget's cloud file ID.
async function request<T>(
  path: string,
  body: unknown,
): Promise<FinancialResult<T>> {
  const userToken = await asyncStorage.getItem('user-token');
  if (!userToken) return { error: 'unauthorized' };
  const fileId = getPrefs()?.cloudFileId;
  if (!fileId) return { error: 'budget-not-synced' };
  const serverConfig = getServer();
  if (!serverConfig) return { error: 'no-server' };
  try {
    const data: T = await post(serverConfig.FINANCIAL_SERVER + path, body, {
      'X-ACTUAL-TOKEN': userToken,
      'X-Actual-File-Id': fileId,
    });
    return { data };
  } catch (error) {
    if (error instanceof PostError) return { error: error.reason };
    throw error;
  }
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

export const app = createApp<FinancialHandlers>();
app.method('financial-accounts-get', getFinancialAccounts);
app.method('financial-account-map', mapFinancialAccount);
