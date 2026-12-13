import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { expect, test } from 'vitest';

import {
  SERVER_LOCK_WAIT_MS,
  SYNC_SERVER_WAIT_TIMEOUT_MS,
} from '../sync-server-timing';

// Loaded by URL so this package's TypeScript project does not compile the
// sync server's source.
const SERVER_LOCK_MODULE = pathToFileURL(
  join(__dirname, '../../sync-server/src/backups/server-lock.ts'),
).href;

test('the desktop app outwaits the sync server waiting for its lock', async () => {
  const server: { SERVER_LOCK_WAIT_MS: number } = await import(
    SERVER_LOCK_MODULE
  );
  expect(SERVER_LOCK_WAIT_MS).toBe(server.SERVER_LOCK_WAIT_MS);
  expect(SYNC_SERVER_WAIT_TIMEOUT_MS).toBeGreaterThan(
    server.SERVER_LOCK_WAIT_MS,
  );
});
