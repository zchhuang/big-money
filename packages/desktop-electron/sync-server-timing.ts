// How long the desktop app waits for its sync server to say it has started.
//
// A new server first takes its data folder's lock, waiting up to
// SERVER_LOCK_WAIT_MS while the previous server (just stopped by a restart)
// finishes its jobs; see packages/sync-server/src/backups/server-lock.ts.
// Then it runs migrations and starts. The desktop app must outwait both, or
// it reports a failure for a server that is about to start.

/** Mirrors the sync server's own lock wait; a test keeps the two equal. */
export const SERVER_LOCK_WAIT_MS = 30_000;

/** Migrations and startup once the lock is taken. */
export const SERVER_STARTUP_MS = 30_000;

export const SYNC_SERVER_WAIT_TIMEOUT_MS =
  SERVER_LOCK_WAIT_MS + SERVER_STARTUP_MS;
