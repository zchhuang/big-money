import {
  SERVER_STARTUP_MS,
  SYNC_SERVER_WAIT_TIMEOUT_MS,
} from './sync-server-timing';

// What the sync server tells the desktop app while it starts. It mirrors the
// server's own names (packages/sync-server/app.ts); a test keeps them equal.
export const SERVER_STARTED = 'server-started';
/** Backing up before an upgrade's migrations: as long as it takes. */
export const SERVER_BACKING_UP = 'server-backing-up';
export const SERVER_BACKED_UP = 'server-backed-up';

type WatchOptions = {
  log: (level: 'info' | 'error', message: string) => void;
  timeoutMs?: number;
  afterBackupMs?: number;
};

/**
 * Waits for the sync server to start. The usual wait has a limit, but a
 * backup before an upgrade has none: a large server takes a while, and
 * giving up would report a failure for a server that is about to start.
 * Once the backup is done, the wait for migrations and startup begins again.
 */
export function watchSyncServerStartup({
  log,
  timeoutMs = SYNC_SERVER_WAIT_TIMEOUT_MS,
  afterBackupMs = SERVER_STARTUP_MS,
}: WatchOptions) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let settle: { resolve: () => void; reject: (error: Error) => void };
  const started = new Promise<void>((resolve, reject) => {
    settle = { resolve, reject };
  });

  function wait(ms: number) {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const message = `Sync-Server: Failed to start within ${ms / 1000} seconds. Something is wrong. Please raise a github issue.`;
      log('error', message);
      settle.reject(new Error(message));
    }, ms);
  }
  wait(timeoutMs);

  return {
    started,
    onMessage(type: string) {
      switch (type) {
        case SERVER_STARTED:
          clearTimeout(timer);
          log('info', 'Sync-Server: Know Thy Wealth Sync Server has started!');
          settle.resolve();
          break;
        case SERVER_BACKING_UP:
          clearTimeout(timer);
          log('info', 'Sync-Server: Backing up before upgrade…');
          break;
        case SERVER_BACKED_UP:
          log('info', 'Sync-Server: Backed up before upgrade.');
          wait(afterBackupMs);
          break;
        default:
          log('info', `Sync-Server: Unknown server message: ${type}`);
      }
    },
  };
}
