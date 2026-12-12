import type Database from 'better-sqlite3';

// Alerts of a financial profile (docs/big-money/ALERTS.md). One row per
// profile, type and dedupe key, reopened in place, so raising is an upsert
// and two overlapping evaluations cannot raise twice. The payload is sealed;
// type, key, severity, variant and times are not. `alert_user_state` keeps
// what each member did with it. `alert_evaluations` keeps when each type was
// last evaluated, so an older evaluation cannot undo a newer one. Times are
// epoch milliseconds.
export const ALERT_TABLES = `
    CREATE TABLE IF NOT EXISTS alerts (
      profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      id TEXT NOT NULL,
      type TEXT NOT NULL,
      dedupe_key TEXT NOT NULL,
      severity TEXT NOT NULL CHECK(severity IN ('info','warning','action')),
      state TEXT NOT NULL CHECK(state IN ('open','resolved')),
      variant TEXT NOT NULL,
      payload TEXT NOT NULL,
      opened_at INTEGER NOT NULL,
      last_seen_at INTEGER NOT NULL,
      changed_at INTEGER NOT NULL,
      resolved_at INTEGER,
      PRIMARY KEY(profile_id, id),
      UNIQUE(profile_id, type, dedupe_key)
    );
    CREATE INDEX IF NOT EXISTS alerts_by_state
      ON alerts(profile_id, state, changed_at);
    CREATE TABLE IF NOT EXISTS alert_user_state (
      profile_id TEXT NOT NULL,
      alert_id TEXT NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      read_at INTEGER,
      dismissed_at INTEGER,
      PRIMARY KEY(profile_id, alert_id, user_id),
      FOREIGN KEY(profile_id, alert_id) REFERENCES alerts(profile_id, id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS alert_evaluations (
      profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      evaluated_at INTEGER NOT NULL,
      PRIMARY KEY(profile_id, type)
    );
`;

export function addAlertTables(db: Database.Database) {
  db.exec(ALERT_TABLES);
}

export function dropAlertTables(db: Database.Database) {
  db.exec(`
    DROP TABLE IF EXISTS alert_evaluations;
    DROP TABLE IF EXISTS alert_user_state;
    DROP INDEX IF EXISTS alerts_by_state;
    DROP TABLE IF EXISTS alerts;
  `);
}
