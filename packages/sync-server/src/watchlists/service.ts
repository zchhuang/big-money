import { randomUUID } from 'node:crypto';

import type { MarketAssetType, Watchlist } from '@actual-app/core/types/models';

import { MAX_ITEMS, MAX_WATCHLISTS } from './models';
import type { parseItemChange } from './models';
import type { WatchlistRepository } from './repository';

export type WatchlistServiceOptions = {
  now?: () => Date;
  newId?: () => string;
};

// Watchlists for one financial profile: lists and their items, validated by
// the router's parsers before they reach here. Whether a ticker is held, and
// its price, are not this module's: the app reads them on each visit from
// the holdings and market data, so nothing here goes stale.
export function createWatchlistService(
  repository: WatchlistRepository,
  { now = () => new Date(), newId = randomUUID }: WatchlistServiceOptions = {},
) {
  function requireList(id: string) {
    if (!repository.hasList(id)) throw new Error('watchlist-not-found');
  }

  return {
    /** Every list, oldest first, each with its items oldest first. */
    list(): Watchlist[] {
      const items = repository.items();
      return repository.lists().map(list => ({
        id: list.id,
        name: list.name,
        createdAt: list.createdAt,
        items: items
          .filter(item => item.watchlistId === list.id)
          .map(({ watchlistId: _watchlistId, ...item }) => item),
      }));
    },

    /** A new list (no id) or a new name for one. */
    saveList(id: string | null, name: string): string {
      return repository.atomic(() => {
        if (id !== null) {
          const found = repository.lists().find(list => list.id === id);
          if (!found) throw new Error('watchlist-not-found');
          repository.saveList(id, name, found.createdAt);
          return id;
        }
        if (repository.listCount() >= MAX_WATCHLISTS) {
          throw new Error('watchlist-limit');
        }
        const created = newId();
        repository.saveList(created, name, now().toISOString());
        return created;
      });
    },

    /** Removes a list and its items. Removing one already gone is fine. */
    removeList(id: string) {
      repository.deleteList(id);
    },

    /**
     * Adds a ticker to a list, or finds it there: a ticker is in a list once,
     * and adding it again changes nothing (its note and target stay).
     */
    addItem(
      watchlistId: string,
      symbol: string,
      assetType: MarketAssetType | null,
    ): string {
      return repository.atomic(() => {
        requireList(watchlistId);
        const items = repository.listItems(watchlistId);
        const existing = items.find(item => item.symbol === symbol);
        if (existing) return existing.id;
        if (items.length >= MAX_ITEMS) throw new Error('watchlist-item-limit');
        const id = newId();
        repository.saveItem(
          id,
          watchlistId,
          { symbol, assetType, note: null, target: null },
          now().toISOString(),
        );
        return id;
      });
    },

    /** Sets an item's note and target, both at once. */
    changeItem(id: string, change: ReturnType<typeof parseItemChange>) {
      repository.atomic(() => {
        const item = repository.item(id);
        if (!item) throw new Error('watchlist-item-not-found');
        repository.saveItem(
          id,
          item.watchlistId,
          {
            symbol: item.symbol,
            assetType: item.assetType,
            note: change.note,
            target: change.target,
          },
          item.addedAt,
        );
      });
    },

    /** Removing one already gone is fine. */
    removeItem(id: string) {
      repository.deleteItem(id);
    },
  };
}
export type WatchlistService = ReturnType<typeof createWatchlistService>;
