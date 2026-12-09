// The Connections screen's calls to the sync server's /plaid routes. Bank
// connections belong to the signed-in person's financial profile, not to
// this budget; the session still names the budget so the server can check it.
import { del, getJSON, post } from '#server/post';
import type { BankConnectionEntity, BankConnectionLink } from '#types/models';

import { session, settle } from './session';
import type { FinancialResult } from './session';

async function plaid<T>(
  send: (url: string, headers: Record<string, string>) => Promise<T>,
): Promise<FinancialResult<T>> {
  const current = await session();
  if ('error' in current) return current;
  return settle<T>(() => send(current.server.PLAID_SERVER, current.headers));
}

function item(id: string) {
  return `/items/${encodeURIComponent(id)}`;
}

export async function getBankConnections() {
  return plaid<BankConnectionEntity[]>((url, headers) =>
    getJSON(url + '/connections', headers),
  );
}

/**
 * Starts Hosted Link. With `connectionId` it opens update mode, where the
 * person signs in again to repair that connection.
 */
export async function startBankConnectionLink({
  connectionId,
}: { connectionId?: string } = {}): Promise<
  FinancialResult<BankConnectionLink>
> {
  const result = await plaid<{ sessionId: string; url: string }>(
    (url, headers) =>
      post(
        url + '/link',
        connectionId ? { itemId: connectionId } : {},
        headers,
      ),
  );
  if ('error' in result) return result;
  // The link token stays on the server side of this call.
  return { data: { sessionId: result.data.sessionId, url: result.data.url } };
}

/**
 * Finishes a Hosted Link session. `plaid-link-pending` means the person has
 * not finished in the other tab yet; the screen asks again.
 */
export async function completeBankConnectionLink({
  sessionId,
}: {
  sessionId: string;
}): Promise<FinancialResult<{ connectionId: string }>> {
  const result = await plaid<{ itemId: string }>((url, headers) =>
    post(
      `${url}/sessions/${encodeURIComponent(sessionId)}/complete`,
      {},
      headers,
    ),
  );
  if ('error' in result) return result;
  return { data: { connectionId: result.data.itemId } };
}

export async function refreshBankConnection({
  connectionId,
}: {
  connectionId: string;
}) {
  return plaid<{ jobId: string; joined: boolean }>((url, headers) =>
    post(`${url}${item(connectionId)}/refresh`, {}, headers),
  );
}

export async function removeBankConnection({
  connectionId,
}: {
  connectionId: string;
}) {
  return plaid<null>((url, headers) =>
    del(`${url}${item(connectionId)}`, {}, headers),
  );
}
