import type Database from 'better-sqlite3';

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

// The current schema, for tests and fresh databases built outside migrations.
export function applyFinancialSchema(db: Database.Database) {
  db.exec(USER_FINANCIAL_TABLES);
}
