import type Database from 'better-sqlite3';

// Equity entered by hand (docs/big-money/FINANCIAL_DATA.md, Equity entered by
// hand). Owned by the financial profile and deleted with it. Every payload,
// a document's name and contents included, is sealed with the vault key; IDs,
// revisions and sizes are not. IF NOT EXISTS: fresh databases get these
// tables from both applyEquitySchema and the migration.
const EQUITY_TABLES = `
  CREATE TABLE IF NOT EXISTS equity_companies (
    profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    -- Bumped by every change to the company or its grants.
    revision INTEGER NOT NULL,
    -- The batch version last sent to the financial module; 0 before any.
    ingested_version INTEGER NOT NULL DEFAULT 0,
    -- Removed by the owner: kept so its last batch says it holds nothing.
    closed INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    payload TEXT NOT NULL,
    PRIMARY KEY(profile_id, id)
  );
  CREATE TABLE IF NOT EXISTS equity_grants (
    profile_id TEXT NOT NULL,
    id TEXT NOT NULL,
    company_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    payload TEXT NOT NULL,
    PRIMARY KEY(profile_id, id),
    FOREIGN KEY(profile_id, company_id) REFERENCES equity_companies(profile_id, id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS equity_grants_company
    ON equity_grants(profile_id, company_id);
  CREATE TABLE IF NOT EXISTS equity_documents (
    profile_id TEXT NOT NULL,
    id TEXT NOT NULL,
    grant_id TEXT NOT NULL,
    size INTEGER NOT NULL,
    added_at TEXT NOT NULL,
    info TEXT NOT NULL,
    content TEXT NOT NULL,
    PRIMARY KEY(profile_id, id),
    FOREIGN KEY(profile_id, grant_id) REFERENCES equity_grants(profile_id, id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS equity_documents_grant
    ON equity_documents(profile_id, grant_id);
`;

export function applyEquitySchema(db: Database.Database) {
  db.exec(EQUITY_TABLES);
}
export function dropEquitySchema(db: Database.Database) {
  db.exec(`
    DROP TABLE IF EXISTS equity_documents;
    DROP TABLE IF EXISTS equity_grants;
    DROP TABLE IF EXISTS equity_companies;
  `);
}
