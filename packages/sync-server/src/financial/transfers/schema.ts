import type Database from 'better-sqlite3';

// Transfer matches of a financial profile (docs/big-money/FINANCIAL_DATA.md,
// Transfers). The evidence is sealed; IDs, status and revision are not. A
// transaction is in at most one live (proposed or linked) match, and a pair
// has one row whatever its status, so a rejected pair is never matched
// again. `financial_transfer_applied` is what each budget last reported doing
// with a match. IF NOT EXISTS: fresh databases get these tables both from
// applyFinancialSchema and from the migration.
export const TRANSFER_TABLES = `
    CREATE TABLE IF NOT EXISTS financial_transfer_matches (
      profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      id TEXT NOT NULL,
      out_transaction_id TEXT NOT NULL,
      in_transaction_id TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('proposed','linked','rejected','dissolved')),
      decided_by TEXT NOT NULL CHECK(decided_by IN ('automatic','user','source-changed')),
      revision INTEGER NOT NULL,
      payload TEXT NOT NULL,
      PRIMARY KEY(profile_id, id),
      UNIQUE(profile_id, out_transaction_id, in_transaction_id),
      FOREIGN KEY(profile_id, out_transaction_id) REFERENCES financial_transactions(profile_id, id) ON DELETE CASCADE,
      FOREIGN KEY(profile_id, in_transaction_id) REFERENCES financial_transactions(profile_id, id) ON DELETE CASCADE
    );
    CREATE UNIQUE INDEX IF NOT EXISTS financial_transfer_matches_live_out
      ON financial_transfer_matches(profile_id, out_transaction_id)
      WHERE status IN ('proposed','linked');
    CREATE UNIQUE INDEX IF NOT EXISTS financial_transfer_matches_live_in
      ON financial_transfer_matches(profile_id, in_transaction_id)
      WHERE status IN ('proposed','linked');
    CREATE TABLE IF NOT EXISTS financial_transfer_applied (
      file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
      profile_id TEXT NOT NULL,
      match_id TEXT NOT NULL,
      state TEXT NOT NULL CHECK(state IN ('linked','unlinked')),
      revision INTEGER NOT NULL,
      reported_at TEXT NOT NULL,
      PRIMARY KEY(file_id, profile_id, match_id),
      FOREIGN KEY(profile_id, match_id) REFERENCES financial_transfer_matches(profile_id, id) ON DELETE CASCADE
    );
`;
export function addTransferTables(db: Database.Database) {
  db.exec(TRANSFER_TABLES);
}
export function dropTransferTables(db: Database.Database) {
  db.exec(`
    DROP TABLE IF EXISTS financial_transfer_applied;
    DROP INDEX IF EXISTS financial_transfer_matches_live_in;
    DROP INDEX IF EXISTS financial_transfer_matches_live_out;
    DROP TABLE IF EXISTS financial_transfer_matches;
  `);
}
