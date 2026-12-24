import type Database from 'better-sqlite3';

// The trade log (FINANCIAL_DATA.md#trade-log), owned by the financial
// profile and deleted with it. Each order, everything the person entered
// (account, ticker, size, prices, status, the broker's order number, the
// rationale and notes), is sealed with the vault key: what a person trades
// and why is theirs. IDs and the time it was logged are not sealed.
// IF NOT EXISTS: fresh databases get this table from both
// applyTradeOrderSchema and the migration.
const TRADE_ORDER_TABLES = `
  CREATE TABLE IF NOT EXISTS trade_orders (
    profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    payload TEXT NOT NULL,
    PRIMARY KEY(profile_id, id)
  );
`;

export function applyTradeOrderSchema(db: Database.Database) {
  db.exec(TRADE_ORDER_TABLES);
}
export function dropTradeOrderSchema(db: Database.Database) {
  db.exec('DROP TABLE IF EXISTS trade_orders;');
}
