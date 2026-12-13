import {
  SERVER_STARTUP_MS,
  SYNC_SERVER_WAIT_TIMEOUT_MS,
} from './sync-server-timing';

// What the sync server tells the desktop app while it starts. It mirrors the
// server's own names (packages/sync-server/src/backups/startup-messages.ts);
// a test keeps them equal.
export const SERVER_STARTED = 'server-started';
/** Backing up before an upgrade's migrations. */
export const SERVER_BACKING_UP = 'server-backing-up';
/** The backup advanced: `{ type, bytes }`, at most every 10 seconds. */
export const SERVER_BACKUP_PROGRESS = 'server-backup-progress';
export const SERVER_BACKED_UP = 'server-backed-up';

/** How long a backup before an upgrade may go without progress. */
export const BACKUP_NO_PROGRESS_MS = 5 * 60_000;

export const BACKUP_FAILED_MESSAGE =
  'The backup before upgrading failed; see the server log.';
export const BACKUP_STALLED_MESSAGE =
  'The backup before upgrading made no progress for 5 minutes; see the server log. Check that the backup folder is reachable.';

/** Why the sync server did not start. */
export type SyncServerStartupFailure = {
  message: string;
  /** It failed while backing up before an upgrade. */
  duringBackup: boolean;
};

type WatchOptions = {
  log: (level: 'info' | 'error', message: string) => void;
  timeoutMs?: number;
  afterBackupMs?: number;
  noProgressMs?: number;
};

/**
 * Waits for the sync server to start. The usual wait has a limit. A backup
 * before an upgrade instead has a limit on silence: each progress message
 * from the server restarts it, so a large backup takes as long as it needs
 * and a stalled one (a network or synced folder that stopped) still ends.
 * Once the backup is done, the wait for migrations and startup begins again.
 * The server exiting before it has started ends the wait at once, whatever
 * it was doing.
 */
export function watchSyncServerStartup({
  log,
  timeoutMs = SYNC_SERVER_WAIT_TIMEOUT_MS,
  afterBackupMs = SERVER_STARTUP_MS,
  noProgressMs = BACKUP_NO_PROGRESS_MS,
}: WatchOptions) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let backingUp = false;
  let settled = false;
  let settle: {
    resolve: () => void;
    reject: (failure: SyncServerStartupFailure) => void;
  };
  const started = new Promise<void>((resolve, reject) => {
    settle = { resolve, reject };
  });

  function fail(failure: SyncServerStartupFailure) {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    log('error', `Sync-Server: ${failure.message}`);
    settle.reject(failure);
  }

  function wait(ms: number, failure: () => SyncServerStartupFailure) {
    clearTimeout(timer);
    timer = setTimeout(() => fail(failure()), ms);
  }

  function waitForStartup(ms: number) {
    wait(ms, () => ({
      message: `Failed to start within ${ms / 1000} seconds. Something is wrong. Please raise a github issue.`,
      duringBackup: false,
    }));
  }

  function waitForBackupProgress() {
    wait(noProgressMs, () => ({
      message: BACKUP_STALLED_MESSAGE,
      duringBackup: true,
    }));
  }

  waitForStartup(timeoutMs);

  return {
    started,
    onMessage(message: { type: string; bytes?: unknown }) {
      if (settled) return;
      switch (message.type) {
        case SERVER_STARTED:
          settled = true;
          clearTimeout(timer);
          log('info', 'Sync-Server: Know Thy Wealth Sync Server has started!');
          settle.resolve();
          break;
        case SERVER_BACKING_UP:
          backingUp = true;
          log('info', 'Sync-Server: Backing up before upgrade…');
          waitForBackupProgress();
          break;
        case SERVER_BACKUP_PROGRESS:
          if (backingUp) waitForBackupProgress();
          break;
        case SERVER_BACKED_UP:
          backingUp = false;
          log('info', 'Sync-Server: Backed up before upgrade.');
          waitForStartup(afterBackupMs);
          break;
        default:
          log('info', `Sync-Server: Unknown server message: ${message.type}`);
      }
    },
    /** The server process ended, or could not run. */
    onExit(code: number | string) {
      fail(
        backingUp
          ? { message: BACKUP_FAILED_MESSAGE, duringBackup: true }
          : {
              message: `Stopped before it started (exit ${code}); see the server log.`,
              duringBackup: false,
            },
      );
    },
  };
}
