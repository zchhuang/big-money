import type Database from 'better-sqlite3';

// Watchlists (FINANCIAL_DATA.md#watchlists), owned by the financial profile
// and deleted with it. A list's name and each item, ticker and all, are
// sealed with the vault key: what a person watches is theirs, unlike the
// public prices in market_* (L065), which say nothing of who asked. IDs and
// times are not sealed. IF NOT EXISTS: fresh databases get these tables from
// both applyWatchlistSchema and the migration.
const WATCHLIST_TABLES = `
  CREATE TABLE IF NOT EXISTS watchlists (
    profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    payload TEXT NOT NULL,
    PRIMARY KEY(profile_id, id)
  );
  CREATE TABLE IF NOT EXISTS watchlist_items (
    profile_id TEXT NOT NULL,
    id TEXT NOT NULL,
    watchlist_id TEXT NOT NULL,
    added_at TEXT NOT NULL,
    payload TEXT NOT NULL,
    PRIMARY KEY(profile_id, id),
    FOREIGN KEY(profile_id, watchlist_id) REFERENCES watchlists(profile_id, id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS watchlist_items_list
    ON watchlist_items(profile_id, watchlist_id);
`;

export function applyWatchlistSchema(db: Database.Database) {
  db.exec(WATCHLIST_TABLES);
}
export function dropWatchlistSchema(db: Database.Database) {
  db.exec(`
    DROP TABLE IF EXISTS watchlist_items;
    DROP TABLE IF EXISTS watchlists;
  `);
}
