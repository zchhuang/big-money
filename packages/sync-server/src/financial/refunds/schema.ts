import type Database from 'better-sqlite3';

// Refund matches of a financial profile (docs/big-money/FINANCIAL_DATA.md,
// Refunds and repayments). The evidence is sealed; IDs, kind, status and
// revision are not. An inflow is in at most one live (proposed or linked)
// match; a purchase may be paid back by several. A pair has one row whatever
// its status, so a rejected pair is never matched again.
// `financial_refund_applied` is what each budget last reported doing with a
// match. IF NOT EXISTS: fresh databases get these tables both from
// applyFinancialSchema and from the migration.
export const REFUND_TABLES = `
    CREATE TABLE IF NOT EXISTS financial_refund_matches (
      profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      id TEXT NOT NULL,
      kind TEXT NOT NULL CHECK(kind IN ('refund','reimbursement')),
      purchase_transaction_id TEXT NOT NULL,
      inflow_transaction_id TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('proposed','linked','rejected','dissolved')),
      decided_by TEXT NOT NULL CHECK(decided_by IN ('automatic','user','source-changed')),
      revision INTEGER NOT NULL,
      payload TEXT NOT NULL,
      PRIMARY KEY(profile_id, id),
      UNIQUE(profile_id, purchase_transaction_id, inflow_transaction_id),
      FOREIGN KEY(profile_id, purchase_transaction_id) REFERENCES financial_transactions(profile_id, id) ON DELETE CASCADE,
      FOREIGN KEY(profile_id, inflow_transaction_id) REFERENCES financial_transactions(profile_id, id) ON DELETE CASCADE
    );
    CREATE UNIQUE INDEX IF NOT EXISTS financial_refund_matches_live_inflow
      ON financial_refund_matches(profile_id, inflow_transaction_id)
      WHERE status IN ('proposed','linked');
    CREATE TABLE IF NOT EXISTS financial_refund_applied (
      file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
      profile_id TEXT NOT NULL,
      match_id TEXT NOT NULL,
      state TEXT NOT NULL CHECK(state IN ('applied','unapplied')),
      revision INTEGER NOT NULL,
      reported_at TEXT NOT NULL,
      PRIMARY KEY(file_id, profile_id, match_id),
      FOREIGN KEY(profile_id, match_id) REFERENCES financial_refund_matches(profile_id, id) ON DELETE CASCADE
    );
`;
export function addRefundTables(db: Database.Database) {
  db.exec(REFUND_TABLES);
}
export function dropRefundTables(db: Database.Database) {
  db.exec(`
    DROP TABLE IF EXISTS financial_refund_applied;
    DROP INDEX IF EXISTS financial_refund_matches_live_inflow;
    DROP TABLE IF EXISTS financial_refund_matches;
  `);
}
