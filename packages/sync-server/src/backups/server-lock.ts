import { join } from 'node:path';

import Database from 'better-sqlite3';

// One process at a time may own a data folder: the running server, or a
// restore replacing it. Ownership is an exclusive SQLite lock on
// `<dataDir>/.server.lock.sqlite`, held by an open connection for as long as
// the owner runs. The operating system drops the lock however the process
// ends (exit, a signal, a crash, power loss), so there is no stale lock to
// clean up and no process id to trust. SQLite locks are not reliable on
// network file systems, so the data folder must be on a local disk.
//
// No relative imports: tests run this file directly in child processes.

export const SERVER_LOCK_FILE = '.server.lock.sqlite';

const CONTENTION_WAIT_MS = 250;

export type ServerLock = {
  /** Gives the folder up. Also happens when the process ends in any way. */
  release(): void;
};

function isBusy(error: unknown): boolean {
  return (
    error instanceof Error &&
    'code' in error &&
    typeof error.code === 'string' &&
    error.code.startsWith('SQLITE_BUSY')
  );
}

/** Takes the lock now, or returns null when another process holds it. */
export function tryAcquireServerLock(dataDir: string): ServerLock | null {
  // A short busy wait rides out another process that is only trying to
  // take the lock at the same moment; a holder keeps it far longer.
  const db = new Database(join(dataDir, SERVER_LOCK_FILE), {
    timeout: CONTENTION_WAIT_MS,
  });
  try {
    // In exclusive locking mode a connection keeps the exclusive lock its
    // first write takes, until it closes.
    db.pragma('locking_mode = EXCLUSIVE');
    db.exec(
      'BEGIN EXCLUSIVE; CREATE TABLE IF NOT EXISTS holder (pid INTEGER); DELETE FROM holder; COMMIT;',
    );
    db.prepare('INSERT INTO holder (pid) VALUES (?)').run(process.pid);
  } catch (error) {
    db.close();
    if (isBusy(error)) return null;
    throw error;
  }
  return {
    release() {
      if (db.open) db.close();
    },
  };
}

/**
 * Takes the lock, retrying for up to `waitMs` while another process holds
 * it: the desktop app starts a new server as soon as it stops the old one,
 * which may take a few seconds to hand its jobs back.
 */
export async function acquireServerLock(
  dataDir: string,
  { waitMs = 30_000, retryMs = 200 } = {},
): Promise<ServerLock> {
  const deadline = Date.now() + waitMs;
  for (;;) {
    const lock = tryAcquireServerLock(dataDir);
    if (lock) return lock;
    if (Date.now() >= deadline) {
      throw new Error(
        `Another Big Money server, or a restore, is using the data folder ${dataDir}. Stop it first.`,
      );
    }
    await new Promise(resolve => setTimeout(resolve, retryMs));
  }
}
