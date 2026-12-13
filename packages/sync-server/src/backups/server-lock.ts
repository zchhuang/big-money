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

/**
 * How long a starting server waits for the lock. The desktop app mirrors it
 * (desktop-electron/sync-server-timing.ts) and waits longer.
 */
export const SERVER_LOCK_WAIT_MS = 30_000;

export type ServerLock = {
  /** Gives the folder up. Also happens when the process ends in any way. */
  release(): void;
};

// Each held lock's connection, referenced here so that nothing but release()
// or the end of the process can close it.
const held = new Set<Database.Database>();

// SQLite's code, or better-sqlite3's own message (a missing folder has no
// code). Neither carries more than the path.
function errorDetail(error: unknown): string {
  if (!(error instanceof Error)) return 'unknown error';
  return 'code' in error ? String(error.code) : error.message;
}

// Says what to check: a server in a restart loop (Docker) logs only this.
function lockFileError(path: string, dataDir: string, error: unknown) {
  return new Error(
    `Can't create or lock ${path} (${errorDetail(error)}). Is the data folder ${dataDir} writable, and on a local disk?`,
  );
}

function isBusy(error: unknown): boolean {
  return (
    error instanceof Error &&
    'code' in error &&
    typeof error.code === 'string' &&
    error.code.startsWith('SQLITE_BUSY')
  );
}

/**
 * Takes the lock now, or returns null when another process holds it.
 * `contentionWaitMs` is how long to ride out another process that is only
 * trying to take it at the same moment; a holder keeps it far longer.
 */
export function tryAcquireServerLock(
  dataDir: string,
  { contentionWaitMs = CONTENTION_WAIT_MS } = {},
): ServerLock | null {
  const path = join(dataDir, SERVER_LOCK_FILE);
  let db: Database.Database;
  try {
    db = new Database(path, { timeout: contentionWaitMs });
  } catch (error) {
    throw lockFileError(path, dataDir, error);
  }
  try {
    // Take the exclusive lock in normal locking mode first. There, a
    // contender that loses gives up all its locks before retrying. In
    // exclusive mode it would keep the SHARED lock it took on the way, while
    // the winner waits for that SHARED lock to go: each waits for the other
    // and both give up busy, so no one gets the folder.
    db.exec('BEGIN EXCLUSIVE');
    // Only now, while holding it: in exclusive locking mode the connection
    // keeps its lock after the commit, until it closes.
    db.pragma('locking_mode = EXCLUSIVE');
    db.exec(
      'CREATE TABLE IF NOT EXISTS holder (pid INTEGER); DELETE FROM holder;',
    );
    db.prepare('INSERT INTO holder (pid) VALUES (?)').run(process.pid);
    db.exec('COMMIT');
  } catch (error) {
    db.close();
    if (isBusy(error)) return null;
    throw lockFileError(path, dataDir, error);
  }
  held.add(db);
  return {
    release() {
      held.delete(db);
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
  {
    waitMs = SERVER_LOCK_WAIT_MS,
    retryMs = 200,
    log = (message: string) => console.log(message),
  } = {},
): Promise<ServerLock> {
  const deadline = Date.now() + waitMs;
  let waiting = false;
  for (;;) {
    const lock = tryAcquireServerLock(dataDir);
    if (lock) return lock;
    if (!waiting) {
      waiting = true;
      log(
        `Waiting for another Big Money server, or a restore, to stop using ${dataDir}…`,
      );
    }
    if (Date.now() >= deadline) {
      throw new Error(
        `Another Big Money server, or a restore, is using the data folder ${dataDir}. Stop it first.`,
      );
    }
    await new Promise(resolve => setTimeout(resolve, retryMs));
  }
}
