import type Database from 'better-sqlite3';

// Investment data of a financial profile (docs/big-money/FINANCIAL_DATA.md,
// Portfolio). Payloads are sealed; IDs, versions and receipt times are not.
// Every row hangs off the profile, directly or through its account, so it is
// deleted with it. IF NOT EXISTS: fresh databases get these tables both from
// applyFinancialSchema and from the migration.
export const PORTFOLIO_TABLES = `
    CREATE TABLE IF NOT EXISTS portfolio_securities (
      profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      id TEXT NOT NULL,
      payload TEXT NOT NULL,
      PRIMARY KEY(profile_id, id)
    );
    CREATE TABLE IF NOT EXISTS portfolio_security_sources (
      profile_id TEXT NOT NULL,
      provider TEXT NOT NULL,
      connection_id TEXT NOT NULL,
      external_id TEXT NOT NULL,
      security_id TEXT NOT NULL,
      version INTEGER NOT NULL,
      digest TEXT NOT NULL,
      PRIMARY KEY(profile_id, provider, connection_id, external_id),
      FOREIGN KEY(profile_id, security_id) REFERENCES portfolio_securities(profile_id, id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS portfolio_holding_snapshots (
      profile_id TEXT NOT NULL,
      id TEXT NOT NULL,
      account_id TEXT NOT NULL,
      provider TEXT NOT NULL,
      connection_id TEXT NOT NULL,
      version INTEGER NOT NULL,
      -- The latest batch that read these same positions again.
      confirmed_version INTEGER NOT NULL,
      observed_at TEXT NOT NULL,
      confirmed_at TEXT NOT NULL,
      digest TEXT NOT NULL,
      payload TEXT NOT NULL,
      PRIMARY KEY(profile_id, id),
      FOREIGN KEY(profile_id, account_id) REFERENCES financial_accounts(profile_id, id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS portfolio_holding_snapshots_account
      ON portfolio_holding_snapshots(profile_id, account_id, provider, connection_id, confirmed_version);
    CREATE TABLE IF NOT EXISTS portfolio_activity (
      profile_id TEXT NOT NULL,
      id TEXT NOT NULL,
      account_id TEXT NOT NULL,
      date TEXT NOT NULL,
      payload TEXT NOT NULL,
      PRIMARY KEY(profile_id, id),
      FOREIGN KEY(profile_id, account_id) REFERENCES financial_accounts(profile_id, id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS portfolio_activity_account
      ON portfolio_activity(profile_id, account_id, date);
    CREATE TABLE IF NOT EXISTS portfolio_activity_sources (
      profile_id TEXT NOT NULL,
      provider TEXT NOT NULL,
      connection_id TEXT NOT NULL,
      external_id TEXT NOT NULL,
      activity_id TEXT NOT NULL,
      version INTEGER NOT NULL,
      digest TEXT NOT NULL,
      missing_version INTEGER,
      missing_at TEXT,
      PRIMARY KEY(profile_id, provider, connection_id, external_id),
      FOREIGN KEY(profile_id, activity_id) REFERENCES portfolio_activity(profile_id, id) ON DELETE CASCADE
    );
`;
export function addPortfolioTables(db: Database.Database) {
  db.exec(PORTFOLIO_TABLES);
}
export function dropPortfolioTables(db: Database.Database) {
  db.exec(`
    DROP TABLE IF EXISTS portfolio_activity_sources;
    DROP TABLE IF EXISTS portfolio_activity;
    DROP TABLE IF EXISTS portfolio_holding_snapshots;
    DROP TABLE IF EXISTS portfolio_security_sources;
    DROP TABLE IF EXISTS portfolio_securities;
  `);
}

// When a later read of its window left an activity record out
// (FINANCIAL_DATA.md, Portfolio). PORTFOLIO_TABLES already has the columns,
// and the portfolio migration builds the tables from it, so adding them
// checks first.
function activitySourceColumns(db: Database.Database) {
  return new Set(
    db
      .prepare<[], { name: string }>(
        "SELECT name FROM pragma_table_info('portfolio_activity_sources')",
      )
      .all()
      .map(column => column.name),
  );
}
export function addActivityMissing(db: Database.Database) {
  const columns = activitySourceColumns(db);
  if (!columns.has('missing_version')) {
    db.exec(
      'ALTER TABLE portfolio_activity_sources ADD COLUMN missing_version INTEGER',
    );
  }
  if (!columns.has('missing_at')) {
    db.exec(
      'ALTER TABLE portfolio_activity_sources ADD COLUMN missing_at TEXT',
    );
  }
}
export function dropActivityMissing(db: Database.Database) {
  const columns = activitySourceColumns(db);
  if (columns.has('missing_at')) {
    db.exec('ALTER TABLE portfolio_activity_sources DROP COLUMN missing_at');
  }
  if (columns.has('missing_version')) {
    db.exec(
      'ALTER TABLE portfolio_activity_sources DROP COLUMN missing_version',
    );
  }
}

// The budget row holding each month's valuation row of an investment
// account's tracking account, per budget (W5.1 M2; FINANCIAL_DATA.md,
// Tracking accounts). Deleted with the account, and with the budget.
export function addValuationRows(db: Database.Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS portfolio_valuation_rows (
      file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
      profile_id TEXT NOT NULL,
      account_id TEXT NOT NULL,
      month TEXT NOT NULL,
      actual_transaction_id TEXT NOT NULL,
      PRIMARY KEY(file_id, profile_id, account_id, month),
      UNIQUE(file_id, actual_transaction_id),
      FOREIGN KEY(profile_id, account_id) REFERENCES financial_accounts(profile_id, id) ON DELETE CASCADE
    );
  `);
}
export function dropValuationRows(db: Database.Database) {
  db.exec('DROP TABLE IF EXISTS portfolio_valuation_rows');
}

// Each security's closing price on each day one was dated (W5.1). The
// security itself keeps only the latest close, and an earlier one cannot be
// read again later (FINANCIAL_DATA.md, Daily closing prices).
export function addClosePrices(db: Database.Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS portfolio_close_prices (
      profile_id TEXT NOT NULL,
      security_id TEXT NOT NULL,
      day TEXT NOT NULL,
      version INTEGER NOT NULL,
      payload TEXT NOT NULL,
      PRIMARY KEY(profile_id, security_id, day),
      FOREIGN KEY(profile_id, security_id) REFERENCES portfolio_securities(profile_id, id) ON DELETE CASCADE
    );
  `);
}
export function dropClosePrices(db: Database.Database) {
  db.exec('DROP TABLE IF EXISTS portfolio_close_prices');
}

// The dates each connection's investment activity reads cover
// (FINANCIAL_DATA.md, Money added). Without it, a day with no activity cannot
// be told from a day never read.
export function addActivityCoverage(db: Database.Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS portfolio_activity_coverage (
      profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      provider TEXT NOT NULL,
      connection_id TEXT NOT NULL,
      version INTEGER NOT NULL,
      from_date TEXT NOT NULL,
      to_date TEXT NOT NULL,
      read_at TEXT NOT NULL,
      rejected INTEGER NOT NULL,
      PRIMARY KEY(profile_id, provider, connection_id)
    );
  `);
}
export function dropActivityCoverage(db: Database.Database) {
  db.exec('DROP TABLE IF EXISTS portfolio_activity_coverage');
}
