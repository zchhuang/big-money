import type Database from 'better-sqlite3';

// Times are epoch milliseconds. `owner_id` is '' for system jobs, so the live
// key index treats every system job of a type and key as one.
export function applyJobsSchema(db: Database.Database) {
  db.exec(`
    CREATE TABLE jobs (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      owner_kind TEXT NOT NULL CHECK (owner_kind IN ('system', 'profile', 'file', 'user')),
      owner_id TEXT NOT NULL,
      job_key TEXT NOT NULL,
      payload TEXT NOT NULL,
      state TEXT NOT NULL CHECK (
        state IN ('queued', 'running', 'succeeded', 'failed', 'dead', 'cancelled')
      ),
      attempts INTEGER NOT NULL DEFAULT 0,
      max_attempts INTEGER NOT NULL,
      run_at INTEGER NOT NULL,
      lease_owner TEXT,
      lease_expires_at INTEGER,
      run_id INTEGER,
      cancel_requested INTEGER NOT NULL DEFAULT 0,
      rerun_requested INTEGER NOT NULL DEFAULT 0,
      error_code TEXT,
      error_action TEXT,
      error_message TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      finished_at INTEGER
    );
    CREATE UNIQUE INDEX jobs_live_key ON jobs (type, owner_kind, owner_id, job_key)
      WHERE state IN ('queued', 'running');
    CREATE INDEX jobs_due ON jobs (state, run_at);
    CREATE INDEX jobs_owner ON jobs (owner_kind, owner_id, type, job_key, created_at);
    -- Keeps the unauthenticated /health count to live and recent rows.
    CREATE INDEX jobs_finished ON jobs (state, finished_at);
    CREATE TABLE job_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
      attempt INTEGER NOT NULL,
      worker_id TEXT NOT NULL,
      started_at INTEGER NOT NULL,
      finished_at INTEGER,
      outcome TEXT CHECK (
        outcome IN ('succeeded', 'error', 'timed_out', 'cancelled', 'lost', 'interrupted')
      ),
      error_code TEXT,
      error_action TEXT,
      error_message TEXT
    );
    CREATE INDEX job_runs_job ON job_runs (job_id, id);
    CREATE TABLE job_schedules (
      owner_kind TEXT NOT NULL CHECK (owner_kind IN ('system', 'profile', 'file', 'user')),
      owner_id TEXT NOT NULL,
      id TEXT NOT NULL,
      type TEXT NOT NULL,
      job_key TEXT NOT NULL,
      payload TEXT NOT NULL,
      every_ms INTEGER,
      cron TEXT,
      timezone TEXT,
      next_run_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (owner_kind, owner_id, id),
      CHECK ((every_ms > 0 AND cron IS NULL AND timezone IS NULL)
        OR (every_ms IS NULL AND cron IS NOT NULL))
    );
    CREATE INDEX job_schedules_due ON job_schedules (next_run_at);
  `);
}

export function dropJobsSchema(db: Database.Database) {
  db.exec('DROP TABLE job_schedules; DROP TABLE job_runs; DROP TABLE jobs;');
}
