import { readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { join } from 'node:path';

import { isMissing } from './local-target';
import { SERVER_LOCK } from './models';

// A running server holds `<dataDir>/.server.lock` (its pid and machine), so
// a restore can refuse to replace a data folder a server is writing to.

type Lock = { pid: number; host: string; startedAt: string };

function readLock(path: string): Lock | null {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
  try {
    const lock: unknown = JSON.parse(text);
    if (
      typeof lock === 'object' &&
      lock !== null &&
      'pid' in lock &&
      typeof lock.pid === 'number' &&
      'host' in lock &&
      typeof lock.host === 'string'
    ) {
      return {
        pid: lock.pid,
        host: lock.host,
        startedAt:
          'startedAt' in lock && typeof lock.startedAt === 'string'
            ? lock.startedAt
            : '',
      };
    }
  } catch {
    // An unreadable lock is treated as held by an unknown process.
  }
  return { pid: -1, host: '', startedAt: '' };
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM: the process exists but belongs to someone else.
    return error instanceof Error && 'code' in error && error.code === 'EPERM';
  }
}

/**
 * Whether a server may be running on `dataDir`. A lock from another machine
 * (another container) cannot be checked, so it counts as running.
 */
export function serverMayBeRunning(dataDir: string): boolean {
  const lock = readLock(join(dataDir, SERVER_LOCK));
  if (!lock) return false;
  if (lock.host !== hostname()) return true;
  return lock.pid !== process.pid && isAlive(lock.pid);
}

/**
 * Takes the lock for this process. A live process on this machine holding it
 * is given `waitMs` to exit (the desktop app restarts its server by stopping
 * it and starting another), then refused. A lock left by a dead process, or
 * by another machine (a recreated container), is taken over. Returns a
 * release function, which also runs when the process exits normally.
 */
export async function acquireServerLock(
  dataDir: string,
  { waitMs = 5000 } = {},
): Promise<() => void> {
  const path = join(dataDir, SERVER_LOCK);
  const deadline = Date.now() + waitMs;
  for (;;) {
    const held = readLock(path);
    const heldByOther =
      held !== null &&
      held.host === hostname() &&
      held.pid !== process.pid &&
      isAlive(held.pid);
    if (!heldByOther) break;
    if (Date.now() >= deadline) {
      throw new Error(
        `Another server (process ${held.pid}) is running on this data folder.`,
      );
    }
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  writeFileSync(
    path,
    JSON.stringify({
      pid: process.pid,
      host: hostname(),
      startedAt: new Date().toISOString(),
    }),
    { mode: 0o600 },
  );
  const release = () => {
    process.removeListener('exit', release);
    const current = readLock(path);
    if (current?.pid === process.pid && current.host === hostname()) {
      try {
        unlinkSync(path);
      } catch {
        // Already gone.
      }
    }
  };
  process.on('exit', release);
  return release;
}
