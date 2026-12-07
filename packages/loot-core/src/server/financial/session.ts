import * as asyncStorage from '#platform/server/asyncStorage';
import { PostError } from '#server/errors';
import { getPrefs } from '#server/prefs';
import { getServer } from '#server/server-config';

export type FinancialResult<T> = { data: T } | { error: string };

export type ServerConfig = NonNullable<ReturnType<typeof getServer>>;
export type Session = {
  server: ServerConfig;
  headers: { 'X-ACTUAL-TOKEN': string; 'X-Actual-File-Id': string };
};

// The sync server's financial and Plaid modules are scoped to one synced
// budget, so every request carries the user's session and this budget's
// cloud file ID.
export async function session(): Promise<Session | { error: string }> {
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

export async function settle<T>(
  send: () => Promise<T>,
): Promise<FinancialResult<T>> {
  try {
    return { data: await send() };
  } catch (error) {
    if (error instanceof PostError) return { error: error.reason };
    throw error;
  }
}
