import type Database from 'better-sqlite3';

import {
  addActivityCoverage,
  addActivityMissing,
  addClosePrices,
  addPortfolioTables,
  addValuationRows,
} from './portfolio/schema';
import { addRefundTables } from './refunds/schema';
import { addTransferTables } from './transfers/schema';

export function createFinancialSchema(db: Database.Database) {
  db.exec(`
    CREATE TABLE financial_accounts (
      file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
      id TEXT NOT NULL,
      actual_account_id TEXT,
      payload TEXT NOT NULL,
      PRIMARY KEY(file_id, id),
      UNIQUE(file_id, actual_account_id)
    );
    CREATE TABLE financial_account_sources (
      file_id TEXT NOT NULL,
      provider TEXT NOT NULL,
      connection_id TEXT NOT NULL,
      external_id TEXT NOT NULL,
      account_id TEXT NOT NULL,
      PRIMARY KEY(file_id, provider, connection_id, external_id),
      FOREIGN KEY(file_id, account_id) REFERENCES financial_accounts(file_id, id) ON DELETE CASCADE
    );
    CREATE TABLE financial_transactions (
      file_id TEXT NOT NULL,
      id TEXT NOT NULL,
      account_id TEXT NOT NULL,
      actual_transaction_id TEXT,
      payload TEXT NOT NULL,
      PRIMARY KEY(file_id, id),
      UNIQUE(file_id, actual_transaction_id),
      FOREIGN KEY(file_id, account_id) REFERENCES financial_accounts(file_id, id) ON DELETE CASCADE
    );
    CREATE TABLE financial_transaction_sources (
      file_id TEXT NOT NULL,
      provider TEXT NOT NULL,
      connection_id TEXT NOT NULL,
      external_id TEXT NOT NULL,
      transaction_id TEXT NOT NULL,
      PRIMARY KEY(file_id, provider, connection_id, external_id),
      FOREIGN KEY(file_id, transaction_id) REFERENCES financial_transactions(file_id, id) ON DELETE CASCADE
    );
    CREATE TABLE financial_observations (
      file_id TEXT NOT NULL,
      provider TEXT NOT NULL,
      connection_id TEXT NOT NULL,
      external_id TEXT NOT NULL,
      version INTEGER NOT NULL,
      transaction_id TEXT NOT NULL,
      digest TEXT NOT NULL,
      payload TEXT NOT NULL,
      PRIMARY KEY(file_id, provider, connection_id, external_id, version),
      FOREIGN KEY(file_id, transaction_id) REFERENCES financial_transactions(file_id, id) ON DELETE CASCADE
    );
  `);
}
export function dropFinancialSchema(db: Database.Database) {
  db.exec(
    'DROP TABLE financial_observations; DROP TABLE financial_transaction_sources; DROP TABLE financial_transactions; DROP TABLE financial_account_sources; DROP TABLE financial_accounts;',
  );
}

// Version 2: the first ledger date the user chose for each mapped account.
// Version 1 above stays as shipped, because its migration already ran.
export function addImportStartDate(db: Database.Database) {
  db.exec('ALTER TABLE financial_accounts ADD COLUMN import_start_date TEXT;');
}
export function dropImportStartDate(db: Database.Database) {
  db.exec('ALTER TABLE financial_accounts DROP COLUMN import_start_date;');
}
// Version 3: the app has deleted (or found no) budget row for a transaction
// the source removed, so the ledger plan stops listing the removal.
export function addRemovalAcknowledged(db: Database.Database) {
  db.exec(
    'ALTER TABLE financial_transactions ADD COLUMN removal_acknowledged INTEGER NOT NULL DEFAULT 0;',
  );
}
export function dropRemovalAcknowledged(db: Database.Database) {
  db.exec(
    'ALTER TABLE financial_transactions DROP COLUMN removal_acknowledged;',
  );
}
// Version 4: records belong to a user rather than a budget, and an account
// is mapped to one Actual account in one of the user's budgets
// (docs/big-money/USER_ACCOUNTS.md). The migration that moves version 3 data
// here is plaid/user-ownership-migration.ts, because it re-seals ciphertexts.
export const USER_FINANCIAL_TABLES = `
    CREATE TABLE financial_accounts (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      id TEXT NOT NULL,
      actual_file_id TEXT,
      actual_account_id TEXT,
      import_start_date TEXT,
      payload TEXT NOT NULL,
      PRIMARY KEY(user_id, id),
      UNIQUE(user_id, actual_file_id, actual_account_id)
    );
    CREATE TABLE financial_account_sources (
      user_id TEXT NOT NULL,
      provider TEXT NOT NULL,
      connection_id TEXT NOT NULL,
      external_id TEXT NOT NULL,
      account_id TEXT NOT NULL,
      PRIMARY KEY(user_id, provider, connection_id, external_id),
      FOREIGN KEY(user_id, account_id) REFERENCES financial_accounts(user_id, id) ON DELETE CASCADE
    );
    CREATE TABLE financial_transactions (
      user_id TEXT NOT NULL,
      id TEXT NOT NULL,
      account_id TEXT NOT NULL,
      actual_transaction_id TEXT,
      removal_acknowledged INTEGER NOT NULL DEFAULT 0,
      payload TEXT NOT NULL,
      PRIMARY KEY(user_id, id),
      UNIQUE(user_id, actual_transaction_id),
      FOREIGN KEY(user_id, account_id) REFERENCES financial_accounts(user_id, id) ON DELETE CASCADE
    );
    CREATE TABLE financial_transaction_sources (
      user_id TEXT NOT NULL,
      provider TEXT NOT NULL,
      connection_id TEXT NOT NULL,
      external_id TEXT NOT NULL,
      transaction_id TEXT NOT NULL,
      PRIMARY KEY(user_id, provider, connection_id, external_id),
      FOREIGN KEY(user_id, transaction_id) REFERENCES financial_transactions(user_id, id) ON DELETE CASCADE
    );
    CREATE TABLE financial_observations (
      user_id TEXT NOT NULL,
      provider TEXT NOT NULL,
      connection_id TEXT NOT NULL,
      external_id TEXT NOT NULL,
      version INTEGER NOT NULL,
      transaction_id TEXT NOT NULL,
      digest TEXT NOT NULL,
      payload TEXT NOT NULL,
      PRIMARY KEY(user_id, provider, connection_id, external_id, version),
      FOREIGN KEY(user_id, transaction_id) REFERENCES financial_transactions(user_id, id) ON DELETE CASCADE
    );
`;

// Version 5: records belong to a financial profile, and each budget keeps its
// own links to them, so one account can fill an Actual account in several
// budgets (docs/big-money/PROFILES.md). A budget holds at most one link per
// record and per Actual account or row. profiles/ownership-migration.ts moves
// version 4 data here.
export const PROFILE_FINANCIAL_TABLES = `
    CREATE TABLE financial_accounts (
      profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      id TEXT NOT NULL,
      payload TEXT NOT NULL,
      PRIMARY KEY(profile_id, id)
    );
    CREATE TABLE financial_account_sources (
      profile_id TEXT NOT NULL,
      provider TEXT NOT NULL,
      connection_id TEXT NOT NULL,
      external_id TEXT NOT NULL,
      account_id TEXT NOT NULL,
      PRIMARY KEY(profile_id, provider, connection_id, external_id),
      FOREIGN KEY(profile_id, account_id) REFERENCES financial_accounts(profile_id, id) ON DELETE CASCADE
    );
    CREATE TABLE financial_transactions (
      profile_id TEXT NOT NULL,
      id TEXT NOT NULL,
      account_id TEXT NOT NULL,
      payload TEXT NOT NULL,
      PRIMARY KEY(profile_id, id),
      FOREIGN KEY(profile_id, account_id) REFERENCES financial_accounts(profile_id, id) ON DELETE CASCADE
    );
    CREATE TABLE financial_transaction_sources (
      profile_id TEXT NOT NULL,
      provider TEXT NOT NULL,
      connection_id TEXT NOT NULL,
      external_id TEXT NOT NULL,
      transaction_id TEXT NOT NULL,
      PRIMARY KEY(profile_id, provider, connection_id, external_id),
      FOREIGN KEY(profile_id, transaction_id) REFERENCES financial_transactions(profile_id, id) ON DELETE CASCADE
    );
    CREATE TABLE financial_observations (
      profile_id TEXT NOT NULL,
      provider TEXT NOT NULL,
      connection_id TEXT NOT NULL,
      external_id TEXT NOT NULL,
      version INTEGER NOT NULL,
      transaction_id TEXT NOT NULL,
      digest TEXT NOT NULL,
      payload TEXT NOT NULL,
      PRIMARY KEY(profile_id, provider, connection_id, external_id, version),
      FOREIGN KEY(profile_id, transaction_id) REFERENCES financial_transactions(profile_id, id) ON DELETE CASCADE
    );
    CREATE TABLE financial_account_links (
      file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
      profile_id TEXT NOT NULL,
      account_id TEXT NOT NULL,
      actual_account_id TEXT NOT NULL,
      import_start_date TEXT,
      PRIMARY KEY(file_id, profile_id, account_id),
      FOREIGN KEY(profile_id, account_id) REFERENCES financial_accounts(profile_id, id) ON DELETE CASCADE
    );
    CREATE TABLE financial_transaction_links (
      file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
      profile_id TEXT NOT NULL,
      transaction_id TEXT NOT NULL,
      actual_transaction_id TEXT,
      removal_acknowledged INTEGER NOT NULL DEFAULT 0,
      removal_excluded INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY(file_id, profile_id, transaction_id),
      UNIQUE(file_id, actual_transaction_id),
      FOREIGN KEY(profile_id, transaction_id) REFERENCES financial_transactions(profile_id, id) ON DELETE CASCADE
    );
    CREATE INDEX financial_transaction_links_transaction ON financial_transaction_links(profile_id, transaction_id);
`;

// The current schema, for tests and fresh databases built outside migrations.
// Needs the profiles tables (createProfileSchema) first.
export function applyFinancialSchema(db: Database.Database) {
  db.exec(PROFILE_FINANCIAL_TABLES);
  addAccountBalances(db);
  addOpeningRows(db);
  addPortfolioTables(db);
  addActivityMissing(db);
  addTransferTables(db);
  addAccountSeen(db);
  addRefundTables(db);
  addValuationRows(db);
  addClosePrices(db);
  addActivityCoverage(db);
  addFirstSeen(db);
  addBalanceHistory(db);
  addLeftOut(db);
}

// A removal recorded before the account was mapped in this budget (while it
// was unmapped, say) does not apply there: its rows stay as the user left them
// (docs/big-money/FINANCIAL_DATA.md, Mapping again). The profiles migration
// builds this table from PROFILE_FINANCIAL_TABLES, which already has the
// column, so adding it checks first.
function hasRemovalExcluded(db: Database.Database) {
  return db
    .prepare<[], { name: string }>(
      "SELECT name FROM pragma_table_info('financial_transaction_links')",
    )
    .all()
    .some(column => column.name === 'removal_excluded');
}
export function addRemovalExcluded(db: Database.Database) {
  if (hasRemovalExcluded(db)) return;
  db.exec(
    'ALTER TABLE financial_transaction_links ADD COLUMN removal_excluded INTEGER NOT NULL DEFAULT 0;',
  );
}
export function dropRemovalExcluded(db: Database.Database) {
  if (!hasRemovalExcluded(db)) return;
  db.exec(
    'ALTER TABLE financial_transaction_links DROP COLUMN removal_excluded;',
  );
}

// The latest balance each source reported for each account. One row per
// account and source; an older source version never replaces a newer one.
// The amount is sealed; the version and as-of time are indexed metadata.
export function addAccountBalances(db: Database.Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS financial_account_balances (
      profile_id TEXT NOT NULL,
      account_id TEXT NOT NULL,
      provider TEXT NOT NULL,
      connection_id TEXT NOT NULL,
      version INTEGER NOT NULL,
      as_of TEXT NOT NULL,
      payload TEXT NOT NULL,
      PRIMARY KEY(profile_id, account_id, provider, connection_id),
      FOREIGN KEY(profile_id, account_id) REFERENCES financial_accounts(profile_id, id) ON DELETE CASCADE
    );
  `);
}
export function dropAccountBalances(db: Database.Database) {
  db.exec('DROP TABLE IF EXISTS financial_account_balances;');
}
// What each source said an account held on each day it dated a balance. The
// latest balance above is overwritten on every refresh; a loan or card has no
// other record of its past, and it cannot be fetched later
// (docs/big-money/FINANCIAL_DATA.md, Balance history).
export function addBalanceHistory(db: Database.Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS financial_balance_history (
      profile_id TEXT NOT NULL,
      account_id TEXT NOT NULL,
      provider TEXT NOT NULL,
      connection_id TEXT NOT NULL,
      day TEXT NOT NULL,
      version INTEGER NOT NULL,
      as_of TEXT NOT NULL,
      payload TEXT NOT NULL,
      PRIMARY KEY(profile_id, account_id, provider, connection_id, day),
      FOREIGN KEY(profile_id, account_id) REFERENCES financial_accounts(profile_id, id) ON DELETE CASCADE
    );
  `);
}
export function dropBalanceHistory(db: Database.Database) {
  db.exec('DROP TABLE IF EXISTS financial_balance_history;');
}
// The accounts a person keeps out of a budget: unmapped there, or "Don't
// import" chosen (docs/big-money/FINANCIAL_DATA.md, Adding an account by
// itself). Starts empty: choices from before it were not recorded.
export function addLeftOut(db: Database.Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS financial_accounts_left_out (
      file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
      profile_id TEXT NOT NULL,
      account_id TEXT NOT NULL,
      PRIMARY KEY(file_id, profile_id, account_id),
      FOREIGN KEY(profile_id, account_id) REFERENCES financial_accounts(profile_id, id) ON DELETE CASCADE
    );
  `);
}
export function dropLeftOut(db: Database.Database) {
  db.exec('DROP TABLE IF EXISTS financial_accounts_left_out;');
}
// The budget row holding each mapped account's opening (Starting Balance),
// acknowledged like a transaction's, so a device that has not received it
// does not write a second. Unmapping deletes the link and with it this row ID.
function hasOpeningRows(db: Database.Database) {
  return db
    .prepare<[], { name: string }>(
      "SELECT name FROM pragma_table_info('financial_account_links')",
    )
    .all()
    .some(column => column.name === 'opening_transaction_id');
}
export function addOpeningRows(db: Database.Database) {
  if (!hasOpeningRows(db)) {
    db.exec(
      'ALTER TABLE financial_account_links ADD COLUMN opening_transaction_id TEXT;',
    );
  }
  db.exec(
    'CREATE UNIQUE INDEX IF NOT EXISTS financial_account_links_opening ON financial_account_links(file_id, opening_transaction_id);',
  );
}
export function dropOpeningRows(db: Database.Database) {
  db.exec('DROP INDEX IF EXISTS financial_account_links_opening;');
  if (hasOpeningRows(db)) {
    db.exec(
      'ALTER TABLE financial_account_links DROP COLUMN opening_transaction_id;',
    );
  }
}

// When a source last reported each of its accounts: the batch version and
// when the source fetched it, beside each connection's newest batch version
// (docs/big-money/FINANCIAL_DATA.md, When each account was last collected).
// Null for rows from before it was recorded.
function columnsOf(db: Database.Database, table: string) {
  return db
    .prepare<[string], { name: string }>(
      'SELECT name FROM pragma_table_info(?)',
    )
    .all(table)
    .map(column => column.name);
}
export function addAccountSeen(db: Database.Database) {
  db.transaction(() => {
    const columns = columnsOf(db, 'financial_account_sources');
    if (!columns.includes('seen_version')) {
      db.exec(
        'ALTER TABLE financial_account_sources ADD COLUMN seen_version INTEGER;',
      );
    }
    if (!columns.includes('seen_at')) {
      db.exec('ALTER TABLE financial_account_sources ADD COLUMN seen_at TEXT;');
    }
    db.exec(`
      CREATE TABLE IF NOT EXISTS financial_source_versions (
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        provider TEXT NOT NULL,
        connection_id TEXT NOT NULL,
        version INTEGER NOT NULL,
        PRIMARY KEY(profile_id, provider, connection_id)
      );
    `);
  })();
}
export function dropAccountSeen(db: Database.Database) {
  db.transaction(() => {
    db.exec('DROP TABLE IF EXISTS financial_source_versions;');
    const columns = columnsOf(db, 'financial_account_sources');
    if (columns.includes('seen_at')) {
      db.exec('ALTER TABLE financial_account_sources DROP COLUMN seen_at;');
    }
    if (columns.includes('seen_version')) {
      db.exec(
        'ALTER TABLE financial_account_sources DROP COLUMN seen_version;',
      );
    }
  })();
}

// When each canonical transaction first arrived, so alerts can find what is
// new without opening every payload (docs/big-money/FINANCIAL_DATA.md, When
// a transaction first arrived). Set once, on insert. Rows already stored get
// the time this runs: they are history, never new.
export function addFirstSeen(db: Database.Database) {
  db.transaction(() => {
    if (!columnsOf(db, 'financial_transactions').includes('first_seen_at')) {
      db.exec(
        'ALTER TABLE financial_transactions ADD COLUMN first_seen_at TEXT;',
      );
    }
    db.prepare(
      'UPDATE financial_transactions SET first_seen_at=? WHERE first_seen_at IS NULL',
    ).run(new Date().toISOString());
    db.exec(
      'CREATE INDEX IF NOT EXISTS financial_transactions_first_seen ON financial_transactions(profile_id, first_seen_at);',
    );
  })();
}
export function dropFirstSeen(db: Database.Database) {
  db.transaction(() => {
    db.exec('DROP INDEX IF EXISTS financial_transactions_first_seen;');
    if (columnsOf(db, 'financial_transactions').includes('first_seen_at')) {
      db.exec('ALTER TABLE financial_transactions DROP COLUMN first_seen_at;');
    }
  })();
}
