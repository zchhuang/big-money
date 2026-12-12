import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';

import { SERVER_LOCK } from './models';
import { acquireServerLock, serverMayBeRunning } from './server-lock';

let dataDir: string;
let release: (() => void) | undefined;

function lockFile() {
  return join(dataDir, SERVER_LOCK);
}

function writeLock(pid: number, host = hostname()) {
  writeFileSync(lockFile(), JSON.stringify({ pid, host, startedAt: '' }));
}

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'bm-lock-'));
  release = undefined;
});

afterEach(() => {
  release?.();
  rmSync(dataDir, { recursive: true, force: true });
});

describe('the server lock', () => {
  it('is taken at startup, seen by restore, and removed on release', async () => {
    expect(serverMayBeRunning(dataDir)).toBe(false);
    release = await acquireServerLock(dataDir);
    expect(JSON.parse(readFileSync(lockFile(), 'utf8'))).toMatchObject({
      pid: process.pid,
      host: hostname(),
    });
    // This process holds it; another process (a restore) sees a server.
    writeLock(process.ppid);
    expect(serverMayBeRunning(dataDir)).toBe(true);
    writeLock(process.pid);
    release();
    expect(existsSync(lockFile())).toBe(false);
  });

  it('refuses a second server while the first one is alive', async () => {
    writeLock(process.ppid);
    await expect(acquireServerLock(dataDir, { waitMs: 0 })).rejects.toThrow(
      `Another server (process ${process.ppid}) is running`,
    );
    expect(JSON.parse(readFileSync(lockFile(), 'utf8')).pid).toBe(process.ppid);
  });

  it.each<[string, () => void]>([
    [
      'a process that has exited',
      () => writeLock(spawnSync(process.execPath, ['-e', '']).pid),
    ],
    ['another machine (a recreated container)', () => writeLock(1, 'old-host')],
  ])('takes over a lock left by %s', async (_holder, leaveLock) => {
    leaveLock();
    release = await acquireServerLock(dataDir, { waitMs: 0 });
    expect(JSON.parse(readFileSync(lockFile(), 'utf8')).pid).toBe(process.pid);
  });

  it('waits for a server that is stopping', async () => {
    const stopping = spawnSync(process.execPath, ['-e', '']).pid;
    writeLock(process.ppid);
    // The holder "exits" while the new server waits.
    setTimeout(() => writeLock(stopping), 100);
    release = await acquireServerLock(dataDir, { waitMs: 2000 });
    expect(JSON.parse(readFileSync(lockFile(), 'utf8')).pid).toBe(process.pid);
  });
});
