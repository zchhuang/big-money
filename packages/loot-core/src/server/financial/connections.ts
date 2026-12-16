// The Connections screen's calls to the sync server's /plaid routes. Bank
// connections belong to the signed-in person's financial profile, not to
// this budget; the session still names the budget so the server can check it.
import { getCurrentAccountUserId } from '#server/budgetfiles/ownership';
import { del, getJSON, post } from '#server/post';
import type {
  BankConnectionEntity,
  BankConnectionFreshness,
  BankConnectionLink,
} from '#types/models';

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

/**
 * Names whose sign-in this is: the server, the signed-in account and the
 * budget. The screen keeps a pending Hosted Link wait under it, so another
 * person on the same browser never sees or finishes it. The account id is
 * cleared on sign-out.
 */
export async function getBankConnectionLinkScope(): Promise<
  FinancialResult<string>
> {
  const current = await session();
  if ('error' in current) return current;
  const userId = await getCurrentAccountUserId();
  if (!userId) return { error: 'unauthorized' };
  return {
    data: [
      current.server.BASE_SERVER,
      userId,
      current.headers['X-Actual-File-Id'],
    ].join('|'),
  };
}

export async function getBankConnections() {
  return plaid<BankConnectionEntity[]>((url, headers) =>
    getJSON(url + '/connections', headers),
  );
}

/** How fresh each connection is: all that a read-only key may ask. */
export async function getBankFreshness() {
  return plaid<BankConnectionFreshness[]>((url, headers) =>
    getJSON(url + '/freshness', headers),
  );
}

/**
 * Starts Hosted Link. With `connectionId` it opens update mode, where the
 * person signs in again to repair that connection. Without it Link adds a
 * new connection. `plaid-item-needs-new-link` means update mode cannot work
 * (Plaid no longer has the Item): start a new connection instead.
 */
export async function startBankConnectionLink({
  connectionId,
  product,
}: { connectionId?: string; product?: 'investments' } = {}): Promise<
  FinancialResult<BankConnectionLink>
> {
  const result = await plaid<BankConnectionLink>((url, headers) =>
    post(
      url + '/link',
      {
        ...(connectionId ? { itemId: connectionId } : {}),
        ...(product ? { product } : {}),
      },
      headers,
    ),
  );
  if ('error' in result) return result;
  // The link token stays on the server side of this call.
  const { sessionId, url, expiration } = result.data;
  return { data: { sessionId, url, expiration } };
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

/**
 * "Load history": the server reads the connection's investment activity
 * back two years in the background. The list shows its progress.
 */
export async function loadBankConnectionHistory({
  connectionId,
}: {
  connectionId: string;
}) {
  return plaid<{ jobId: string; joined: boolean }>((url, headers) =>
    post(`${url}${item(connectionId)}/history`, {}, headers),
  );
}

/**
 * "Add investments" to a connection linked without them.
 * `plaid-consent-required`: the person must allow it first, through update
 * mode with `product: 'investments'`; then call this again.
 */
export async function addBankConnectionInvestments({
  connectionId,
}: {
  connectionId: string;
}) {
  return plaid<{ status: 'added'; holdings: 'stored' | 'pending' }>(
    (url, headers) =>
      post(`${url}${item(connectionId)}/investments`, {}, headers),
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
