// Watchlists (W5): calls to the sync server's /watchlists routes. The lists
// belong to the signed-in person's financial profile, not to a budget, so
// only the session token is sent.
import * as asyncStorage from '#platform/server/asyncStorage';
import { createApp } from '#server/app';
import { PostError } from '#server/errors';
import { post } from '#server/post';
import { getServer } from '#server/server-config';
import type {
  MarketAssetType,
  Watchlist,
  WatchlistItemChange,
} from '#types/models';

type Result<T> = { data: T } | { error: string };

async function call<T>(path: string, body: object = {}): Promise<Result<T>> {
  const token = await asyncStorage.getItem('user-token');
  if (!token) return { error: 'unauthorized' };
  const server = getServer();
  if (!server) return { error: 'no-server' };
  try {
    const data: T = await post(
      `${server.BASE_SERVER}/watchlists${path}`,
      body,
      {
        'X-ACTUAL-TOKEN': token,
      },
    );
    return { data };
  } catch (error) {
    if (error instanceof PostError) return { error: error.reason };
    throw error;
  }
}

/** Every list, oldest first, with its items. */
async function getWatchlists() {
  return call<Watchlist[]>('/list');
}

/** Makes a list (no id) or renames one. */
async function saveWatchlist({ id, name }: { id?: string; name: string }) {
  return call<{ id: string }>('/save', { id: id ?? null, name });
}

async function removeWatchlist({ id }: { id: string }) {
  return call<null>('/remove', { id });
}

/** Adds a ticker to a list; one already there is found, unchanged. */
async function addWatchlistItem(item: {
  watchlistId: string;
  symbol: string;
  assetType: MarketAssetType | null;
}) {
  return call<{ id: string }>('/items/add', item);
}

/** Sets an item's note and target price. */
async function changeWatchlistItem({
  id,
  change,
}: {
  id: string;
  change: WatchlistItemChange;
}) {
  return call<null>('/items/change', { id, change });
}

async function removeWatchlistItem({ id }: { id: string }) {
  return call<null>('/items/remove', { id });
}

export type WatchlistHandlers = {
  'watchlists-get': typeof getWatchlists;
  'watchlist-save': typeof saveWatchlist;
  'watchlist-remove': typeof removeWatchlist;
  'watchlist-item-add': typeof addWatchlistItem;
  'watchlist-item-change': typeof changeWatchlistItem;
  'watchlist-item-remove': typeof removeWatchlistItem;
};

export const app = createApp<WatchlistHandlers>();
app.method('watchlists-get', getWatchlists);
app.method('watchlist-save', saveWatchlist);
app.method('watchlist-remove', removeWatchlist);
app.method('watchlist-item-add', addWatchlistItem);
app.method('watchlist-item-change', changeWatchlistItem);
app.method('watchlist-item-remove', removeWatchlistItem);
