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
  addAlertDelivery(db);
}

/**
 * Phone delivery (W10 M3): each person's channels (a Bark phone; its
 * server, device key and AES key sealed together) and one row per push of
 * an alert occurrence to a channel. A person's quiet hours and lock-screen
 * choice join their settings; NULL there is the default.
 */
export const ALERT_DELIVERY_TABLES = `
    CREATE TABLE IF NOT EXISTS alert_channels (
      id TEXT PRIMARY KEY,
      profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK(kind IN ('bark')),
      label TEXT NOT NULL,
      config TEXT NOT NULL,
      state TEXT NOT NULL CHECK(state IN ('pending','active','gone')),
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      last_success_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS alert_channels_person
      ON alert_channels(profile_id, user_id);
    CREATE TABLE IF NOT EXISTS alert_deliveries (
      id TEXT PRIMARY KEY,
      profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      channel_id TEXT NOT NULL REFERENCES alert_channels(id) ON DELETE CASCADE,
      alert_id TEXT,
      occurrence TEXT NOT NULL,
      kind TEXT NOT NULL CHECK(kind IN ('alert','test')),
      state TEXT NOT NULL
        CHECK(state IN
          ('queued','sending','sent','failed','gone','suppressed','expired')),
      push_id TEXT,
      claim_id TEXT,
      claimed_at INTEGER,
      attempts INTEGER NOT NULL DEFAULT 0,
      error_code TEXT,
      due_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      sent_at INTEGER,
      UNIQUE(channel_id, occurrence)
    );
    CREATE INDEX IF NOT EXISTS alert_deliveries_due
      ON alert_deliveries(channel_id, state, due_at);
`;

const PERSON_COLUMNS = ['quiet_hours', 'lock_screen'] as const;

export function addAlertDelivery(db: Database.Database) {
  db.exec(ALERT_DELIVERY_TABLES);
  const existing = new Set(
    db
      .prepare<[], { name: string }>(`PRAGMA table_info(alert_person_settings)`)
      .all()
      .map(column => column.name),
  );
  for (const column of PERSON_COLUMNS) {
    if (!existing.has(column)) {
      db.exec(`ALTER TABLE alert_person_settings ADD COLUMN ${column} TEXT`);
    }
  }
}

export function dropAlertDelivery(db: Database.Database) {
  db.exec(`
    DROP TABLE IF EXISTS alert_deliveries;
    DROP TABLE IF EXISTS alert_channels;
  `);
  for (const column of PERSON_COLUMNS) {
    db.exec(`ALTER TABLE alert_person_settings DROP COLUMN ${column}`);
  }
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
  db.exec(`
    DROP TABLE IF EXISTS alert_deliveries;
    DROP TABLE IF EXISTS alert_channels;
  `);
  dropAlertSettings(db);
  dropAlertMarks(db);
  db.exec(`
    DROP TABLE IF EXISTS alert_evaluations;
    DROP TABLE IF EXISTS alert_user_state;
    DROP INDEX IF EXISTS alerts_by_state;
    DROP TABLE IF EXISTS alerts;
  `);
}
