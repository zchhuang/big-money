import { getJSON, post } from '#server/post';

import { settle } from './session';
import type { Session } from './session';

export type BankRefresh = {
  /** False when the server has no Plaid configured; nothing was refreshed. */
  configured: boolean;
  refreshed: number;
  /** itemId is null when the connections could not be listed at all. */
  failed: Array<{ itemId: string | null; error: string }>;
};

/**
 * Pulls fresh activity from every bank connection on the sync server. The
 * first step of a financial sync; a failure is reported, not thrown, so the
 * budget update still runs on whatever the server already stored.
 */
export async function refreshBanks(current: Session): Promise<BankRefresh> {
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
