import type Database from 'better-sqlite3';

// Public market data (W5.8, docs/big-money/MARKET_DATA.md, ledger L065). One
// copy for the whole server, not per profile: it is what anyone can read on a
// quote page, and nothing here says who asked for it. There is no lookup log.
// Prices are exact decimal strings, never REAL. Times are epoch milliseconds.
//
// - market_instruments: one row per ticker any request or refresh touched.
//   `bars_through` is the last day stored; `history_start` the first day the
//   provider has, set by the first backfill. `requested_at` is the last time a
//   provider was asked about it, which the monthly symbol limit counts.
// - market_quotes: the latest quote per ticker, kept for a few minutes.
// - market_daily_bars: one row per ticker, source and day. A provider's bars
//   are their own source, apart from the closes brokers report through Plaid
//   (portfolio_close_prices), which this never writes.
export function addMarketDataTables(db: Database.Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS market_instruments (
      symbol TEXT PRIMARY KEY,
      name TEXT,
      asset_type TEXT CHECK(asset_type IN ('stock','etf','mutual-fund')),
      exchange TEXT,
      is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0, 1)),
      history_start TEXT,
      bars_through TEXT,
      history_checked_at INTEGER,
      requested_at INTEGER,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS market_quotes (
      symbol TEXT PRIMARY KEY,
      source TEXT NOT NULL CHECK(source IN ('tiingo','alphavantage')),
      currency TEXT NOT NULL,
      price TEXT NOT NULL,
      previous_close TEXT,
      as_of TEXT NOT NULL,
      fetched_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS market_daily_bars (
      symbol TEXT NOT NULL REFERENCES market_instruments(symbol) ON DELETE CASCADE,
      source TEXT NOT NULL CHECK(source IN ('tiingo')),
      day TEXT NOT NULL,
      currency TEXT NOT NULL,
      open TEXT,
      high TEXT,
      low TEXT,
      close TEXT NOT NULL,
      adj_close TEXT NOT NULL,
      volume INTEGER,
      fetched_at INTEGER NOT NULL,
      PRIMARY KEY (symbol, source, day)
    ) WITHOUT ROWID;
  `);
}

export function dropMarketDataTables(db: Database.Database) {
  db.exec(`
    DROP TABLE IF EXISTS market_daily_bars;
    DROP TABLE IF EXISTS market_quotes;
    DROP TABLE IF EXISTS market_instruments;
  `);
}
