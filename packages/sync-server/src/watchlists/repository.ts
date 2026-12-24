import type {
  MarketAssetType,
  WatchlistTarget,
} from '@actual-app/core/types/models';
import type Database from 'better-sqlite3';

import type { Vault } from '#financial/models';

/** What is sealed for a list. */
type ListPayload = { name: string };
/** What is sealed for an item: everything the person chose. */
export type ItemPayload = {
  symbol: string;
  assetType: MarketAssetType | null;
  note: string | null;
  target: WatchlistTarget | null;
};

export type StoredList = { id: string; createdAt: string; name: string };
export type StoredItem = ItemPayload & {
  id: string;
  watchlistId: string;
  addedAt: string;
};

type ItemRow = {
  id: string;
  watchlist_id: string;
  added_at: string;
  payload: string;
};

// SQL and encryption for watchlists, scoped to one financial profile. The
// AAD names the profile, the record kind and its ID, so a sealed value moved
// to another row or profile does not open. The service owns every decision
// and runs these inside `atomic`.
export function createWatchlistRepository(
  db: Database.Database,
  vault: Vault,
  profileId: string,
) {
  const context = (...parts: string[]) =>
    JSON.stringify(['watchlists-profile-v1', profileId, ...parts]);
  function open<T>(ciphertext: string, ...parts: string[]): T {
    // Only this repository writes these authenticated, encrypted records.
    return vault.open(ciphertext, context(...parts)) as T;
  }
  function itemOf(row: ItemRow): StoredItem {
    return {
      ...open<ItemPayload>(row.payload, 'item', row.id),
      id: row.id,
      watchlistId: row.watchlist_id,
      addedAt: row.added_at,
    };
  }

  return {
    atomic<T>(work: () => T): T {
      return db.transaction(work)();
    },
    /** Oldest first. */
    lists(): StoredList[] {
      return db
        .prepare<[string], { id: string; created_at: string; payload: string }>(
          'SELECT id,created_at,payload FROM watchlists WHERE profile_id=? ORDER BY created_at,rowid',
        )
        .all(profileId)
        .map(row => ({
          id: row.id,
          createdAt: row.created_at,
          name: open<ListPayload>(row.payload, 'list', row.id).name,
        }));
    },
    hasList(id: string): boolean {
      return (
        db
          .prepare<[string, string], { found: number }>(
            'SELECT 1 AS found FROM watchlists WHERE profile_id=? AND id=?',
          )
          .get(profileId, id) !== undefined
      );
    },
    listCount(): number {
      return (
        db
          .prepare<[string], { count: number }>(
            'SELECT COUNT(*) AS count FROM watchlists WHERE profile_id=?',
          )
          .get(profileId)?.count ?? 0
      );
    },
    saveList(id: string, name: string, createdAt: string) {
      db.prepare(
        `INSERT INTO watchlists(profile_id,id,created_at,payload) VALUES (?,?,?,?)
         ON CONFLICT(profile_id,id) DO UPDATE SET payload=excluded.payload`,
      ).run(
        profileId,
        id,
        createdAt,
        vault.seal({ name } satisfies ListPayload, context('list', id)),
      );
    },
    /** Its items go with it (ON DELETE CASCADE). */
    deleteList(id: string): boolean {
      return (
        db
          .prepare('DELETE FROM watchlists WHERE profile_id=? AND id=?')
          .run(profileId, id).changes > 0
      );
    },
    /** Every item of every list, oldest first. */
    items(): StoredItem[] {
      return db
        .prepare<[string], ItemRow>(
          'SELECT id,watchlist_id,added_at,payload FROM watchlist_items WHERE profile_id=? ORDER BY added_at,rowid',
        )
        .all(profileId)
        .map(itemOf);
    },
    listItems(watchlistId: string): StoredItem[] {
      return db
        .prepare<[string, string], ItemRow>(
          'SELECT id,watchlist_id,added_at,payload FROM watchlist_items WHERE profile_id=? AND watchlist_id=? ORDER BY added_at,rowid',
        )
        .all(profileId, watchlistId)
        .map(itemOf);
    },
    item(id: string): StoredItem | null {
      const row = db
        .prepare<[string, string], ItemRow>(
          'SELECT id,watchlist_id,added_at,payload FROM watchlist_items WHERE profile_id=? AND id=?',
        )
        .get(profileId, id);
      return row ? itemOf(row) : null;
    },
    saveItem(
      id: string,
      watchlistId: string,
      payload: ItemPayload,
      addedAt: string,
    ) {
      db.prepare(
        `INSERT INTO watchlist_items(profile_id,id,watchlist_id,added_at,payload) VALUES (?,?,?,?,?)
         ON CONFLICT(profile_id,id) DO UPDATE SET payload=excluded.payload`,
      ).run(
        profileId,
        id,
        watchlistId,
        addedAt,
        vault.seal(payload, context('item', id)),
      );
    },
    deleteItem(id: string): boolean {
      return (
        db
          .prepare('DELETE FROM watchlist_items WHERE profile_id=? AND id=?')
          .run(profileId, id).changes > 0
      );
    },
  };
}
export type WatchlistRepository = ReturnType<typeof createWatchlistRepository>;
