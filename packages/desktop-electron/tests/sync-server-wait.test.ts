import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import {
  SERVER_BACKED_UP,
  SERVER_BACKING_UP,
  SERVER_STARTED,
  watchSyncServerStartup,
} from '../sync-server-wait';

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
    (error: Error) => error.message,
  );
  return { startup, log, outcome };
}

test('uses the same message names as the sync server', async () => {
  const server: { SERVER_BACKING_UP: string; SERVER_BACKED_UP: string } =
    await import(SERVER_MESSAGES);
  expect(SERVER_BACKING_UP).toBe(server.SERVER_BACKING_UP);
  expect(SERVER_BACKED_UP).toBe(server.SERVER_BACKED_UP);
});

test('gives up on a server that never starts', async () => {
  const { outcome, log } = watch();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(await outcome).toBe(
    'Sync-Server: Failed to start within 60 seconds. Something is wrong. Please raise a github issue.',
  );
  expect(log).toHaveBeenCalledWith('error', expect.stringContaining('60'));
});

test('waits as long as a backup before an upgrade takes, then for startup again', async () => {
  const { startup, outcome, log } = watch();
  await vi.advanceTimersByTimeAsync(50_000);
  startup.onMessage(SERVER_BACKING_UP);
  expect(log).toHaveBeenCalledWith(
    'info',
    'Sync-Server: Backing up before upgrade…',
  );
  // An hour of backing up is not a failure.
  await vi.advanceTimersByTimeAsync(60 * 60_000);
  startup.onMessage(SERVER_BACKED_UP);
  await vi.advanceTimersByTimeAsync(29_000);
  startup.onMessage(SERVER_STARTED);
  expect(await outcome).toBe('started');
});

test('gives up if the server does not start after its backup', async () => {
  const { startup, outcome } = watch();
  startup.onMessage(SERVER_BACKING_UP);
  startup.onMessage(SERVER_BACKED_UP);
  await vi.advanceTimersByTimeAsync(30_000);
  expect(await outcome).toBe(
    'Sync-Server: Failed to start within 30 seconds. Something is wrong. Please raise a github issue.',
  );
});
