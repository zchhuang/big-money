import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import {
  BACKUP_FAILED_MESSAGE,
  BACKUP_STALLED_MESSAGE,
  SERVER_BACKED_UP,
  SERVER_BACKING_UP,
  SERVER_BACKUP_PROGRESS,
  SERVER_STARTED,
  watchSyncServerStartup,
} from '../sync-server-wait';
import type { SyncServerStartupFailure } from '../sync-server-wait';

// Loaded by URL so this package's TypeScript project does not compile the
// sync server's source.
const SERVER_MESSAGES = pathToFileURL(
  join(__dirname, '../../sync-server/src/backups/startup-messages.ts'),
).href;

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function watch() {
  const log = vi.fn();
  const startup = watchSyncServerStartup({
    log,
    timeoutMs: 60_000,
    afterBackupMs: 30_000,
  });
  const outcome = startup.started.then(
    () => 'started',
    (failure: SyncServerStartupFailure) =>
      `${failure.duringBackup ? 'backup: ' : ''}${failure.message}`,
  );
  return { startup, log, outcome };
}

test('uses the same message names as the sync server', async () => {
  const server: {
    SERVER_BACKING_UP: string;
    SERVER_BACKUP_PROGRESS: string;
    SERVER_BACKED_UP: string;
  } = await import(SERVER_MESSAGES);
  expect(SERVER_BACKING_UP).toBe(server.SERVER_BACKING_UP);
  expect(SERVER_BACKUP_PROGRESS).toBe(server.SERVER_BACKUP_PROGRESS);
  expect(SERVER_BACKED_UP).toBe(server.SERVER_BACKED_UP);
});

test('gives up on a server that never starts', async () => {
  const { outcome, log } = watch();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(await outcome).toBe(
    'Failed to start within 60 seconds. Something is wrong. Please raise a github issue.',
  );
  expect(log).toHaveBeenCalledWith('error', expect.stringContaining('60'));
});

test('waits as long as a backup before an upgrade takes, then for startup again', async () => {
  const { startup, outcome, log } = watch();
  await vi.advanceTimersByTimeAsync(50_000);
  startup.onMessage({ type: SERVER_BACKING_UP });
  expect(log).toHaveBeenCalledWith(
    'info',
    'Sync-Server: Backing up before upgrade…',
  );
  // An hour of backing up is not a failure while it makes progress.
  for (let minute = 1; minute <= 60; minute++) {
    await vi.advanceTimersByTimeAsync(60_000);
    startup.onMessage({ type: SERVER_BACKUP_PROGRESS, bytes: minute * 1e6 });
  }
  startup.onMessage({ type: SERVER_BACKED_UP });
  await vi.advanceTimersByTimeAsync(29_000);
  startup.onMessage({ type: SERVER_STARTED });
  expect(await outcome).toBe('started');
});

test('gives up if the server does not start after its backup', async () => {
  const { startup, outcome } = watch();
  startup.onMessage({ type: SERVER_BACKING_UP });
  startup.onMessage({ type: SERVER_BACKED_UP });
  await vi.advanceTimersByTimeAsync(30_000);
  expect(await outcome).toBe(
    'Failed to start within 30 seconds. Something is wrong. Please raise a github issue.',
  );
});

test('fails at once when the server exits while backing up', async () => {
  const { startup, outcome } = watch();
  startup.onMessage({ type: SERVER_BACKING_UP });
  startup.onMessage({ type: SERVER_BACKUP_PROGRESS, bytes: 1000 });
  startup.onExit(1);
  expect(await outcome).toBe(`backup: ${BACKUP_FAILED_MESSAGE}`);
});

test('fails when the backup stops making progress for 5 minutes', async () => {
  const { startup, outcome } = watch();
  startup.onMessage({ type: SERVER_BACKING_UP });
  await vi.advanceTimersByTimeAsync(4 * 60_000);
  startup.onMessage({ type: SERVER_BACKUP_PROGRESS, bytes: 1000 });
  // The heartbeats stop: 5 minutes after the last one, it gives up.
  await vi.advanceTimersByTimeAsync(5 * 60_000 - 1);
  startup.onMessage({ type: 'something-else' });
  await vi.advanceTimersByTimeAsync(1);
  expect(await outcome).toBe(`backup: ${BACKUP_STALLED_MESSAGE}`);
});

test('fails at once when the server exits before it has started', async () => {
  const { startup, outcome } = watch();
  startup.onExit(1);
  expect(await outcome).toBe(
    'Stopped before it started (exit 1); see the server log.',
  );
});

test('ignores an exit after the server has started', async () => {
  const { startup, outcome, log } = watch();
  startup.onMessage({ type: SERVER_STARTED });
  startup.onExit(0);
  expect(await outcome).toBe('started');
  expect(log).not.toHaveBeenCalledWith('error', expect.anything());
});

test('fails when a backup never reports progress', async () => {
  const { startup, outcome } = watch();
  startup.onMessage({ type: SERVER_BACKING_UP });
  await vi.advanceTimersByTimeAsync(5 * 60_000);
  expect(await outcome).toBe(`backup: ${BACKUP_STALLED_MESSAGE}`);
});
