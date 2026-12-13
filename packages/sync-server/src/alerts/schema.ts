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

// For event types (W10 M4.1): when a source first saw each subject (a
// connection) ready, so only what arrives after that can raise. A new or
// re-linked connection's initial import never alerts. Identifiers only.
export const ALERT_MARK_TABLES = `
    CREATE TABLE IF NOT EXISTS alert_subject_marks (
      profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      subject TEXT NOT NULL,
      marked_at INTEGER NOT NULL,
      PRIMARY KEY(profile_id, type, subject)
    );
`;

// Alert settings (W10 M4.2, plans/alerts.md decision 6). What is raised
// belongs to the profile: one row per switchable type, written only once it
// is changed, its parameters (amounts, account ids) sealed. How alerts reach
// a person is theirs: a timezone and the daily summary's time.
export const ALERT_SETTING_TABLES = `
    CREATE TABLE IF NOT EXISTS alert_profile_settings (
      profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      enabled INTEGER NOT NULL CHECK(enabled IN (0, 1)),
      params TEXT,
      enabled_at INTEGER,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY(profile_id, type)
    );
    CREATE TABLE IF NOT EXISTS alert_person_settings (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      timezone TEXT,
      summary_time TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
`;

/** The current alert schema, for tests and fresh databases. */
export function addAlertTables(db: Database.Database) {
  db.exec(ALERT_TABLES);
  addAlertMarks(db);
  addAlertSettings(db);
}

export function addAlertSettings(db: Database.Database) {
  db.exec(ALERT_SETTING_TABLES);
}

export function dropAlertSettings(db: Database.Database) {
  db.exec(`
    DROP TABLE IF EXISTS alert_person_settings;
    DROP TABLE IF EXISTS alert_profile_settings;
  `);
}

export function addAlertMarks(db: Database.Database) {
  db.exec(ALERT_MARK_TABLES);
}

export function dropAlertMarks(db: Database.Database) {
  db.exec('DROP TABLE IF EXISTS alert_subject_marks;');
}

export function dropAlertTables(db: Database.Database) {
  dropAlertSettings(db);
  dropAlertMarks(db);
  db.exec(`
    DROP TABLE IF EXISTS alert_evaluations;
    DROP TABLE IF EXISTS alert_user_state;
    DROP INDEX IF EXISTS alerts_by_state;
    DROP TABLE IF EXISTS alerts;
  `);
}
