import type Database from 'better-sqlite3';

import { GEMINI_KEY_SECRET } from './repository';

// The model layer (W11, docs/big-money/INFERENCE.md). Settings are one row
// per profile, written once something is changed; the Gemini key is not here
// but sealed in `profile_secrets`. Usage is one row per call, reserved before
// the request leaves so that the daily cap holds between calls running at
// once. It never holds a prompt or an answer. `day` is Pacific time, when
// Google resets its own daily limits. Times are epoch milliseconds.
export function addInferenceTables(db: Database.Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS inference_settings (
      profile_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
      enabled INTEGER NOT NULL CHECK(enabled IN (0, 1)),
      provider TEXT NOT NULL CHECK(provider IN ('gemini','local')),
      gemini_tier TEXT NOT NULL CHECK(gemini_tier IN ('free','paid')),
      gemini_model TEXT NOT NULL,
      local_address TEXT,
      local_model TEXT,
      daily_cap INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS inference_usage (
      id INTEGER PRIMARY KEY,
      profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      at INTEGER NOT NULL,
      day TEXT NOT NULL,
      task TEXT NOT NULL,
      task_version INTEGER NOT NULL,
      provider TEXT NOT NULL,
      model TEXT NOT NULL,
      items INTEGER NOT NULL,
      input_tokens INTEGER NOT NULL DEFAULT 0,
      output_tokens INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS inference_usage_by_day
      ON inference_usage(profile_id, day);
  `);
}

// Category suggestions (W11 M2). `inference_pauses` is when a provider that
// failed may be asked again, so that every device and a restart wait alike.
// `inference_answers` remembers an answer under a keyed digest of what was
// asked; the answer itself is sealed. AI goes off for everyone: whoever turned
// it on before agreed to a connection test, not to sending business names.
export function addInferenceSuggestions(db: Database.Database) {
  const columns = db
    .prepare<[], { name: string }>('PRAGMA table_info(inference_settings)')
    .all();
  if (!columns.some(column => column.name === 'free_merchant_consent')) {
    db.exec(`
      ALTER TABLE inference_settings
        ADD COLUMN free_merchant_consent INTEGER NOT NULL DEFAULT 0
        CHECK(free_merchant_consent IN (0, 1));
      UPDATE inference_settings SET enabled = 0;
    `);
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS inference_pauses (
      profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      provider TEXT NOT NULL,
      model TEXT NOT NULL,
      until INTEGER NOT NULL,
      failures INTEGER NOT NULL,
      reason TEXT NOT NULL,
      problem TEXT,
      PRIMARY KEY (profile_id, provider, model)
    );
    CREATE TABLE IF NOT EXISTS inference_answers (
      profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      digest TEXT NOT NULL,
      answer TEXT NOT NULL,
      at INTEGER NOT NULL,
      PRIMARY KEY (profile_id, digest)
    );
  `);
}

// Whether every bank transaction's name may be sent, also one that can be a
// person's. No one has been asked yet, so it starts as no.
export function addInferenceNames(db: Database.Database) {
  const columns = db
    .prepare<[], { name: string }>('PRAGMA table_info(inference_settings)')
    .all();
  if (!columns.some(column => column.name === 'send_all_names')) {
    db.exec(`
      ALTER TABLE inference_settings
        ADD COLUMN send_all_names INTEGER NOT NULL DEFAULT 0
        CHECK(send_all_names IN (0, 1));
    `);
  }
}

export function dropInferenceNames(db: Database.Database) {
  db.exec('ALTER TABLE inference_settings DROP COLUMN send_all_names');
}

export function dropInferenceSuggestions(db: Database.Database) {
  db.exec(`
    DROP TABLE IF EXISTS inference_answers;
    DROP TABLE IF EXISTS inference_pauses;
    ALTER TABLE inference_settings DROP COLUMN free_merchant_consent;
  `);
}

export function dropInferenceTables(db: Database.Database) {
  db.exec(`
    DROP TABLE IF EXISTS inference_usage;
    DROP TABLE IF EXISTS inference_settings;
  `);
  // Without the layer nothing could show or remove the key.
  db.prepare('DELETE FROM profile_secrets WHERE name = ?').run(
    GEMINI_KEY_SECRET,
  );
}
