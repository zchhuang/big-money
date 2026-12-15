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
