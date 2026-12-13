import { existsSync } from 'node:fs';
import { join } from 'node:path';

import Database from 'better-sqlite3';

import type { BackupConfig } from './config';
import { createLocalTarget } from './local-target';
import { BackupError } from './models';
import type { BackupResult, ServerLayout } from './models';
import { createBackup } from './service';
import { readStoredBackupSettings, resolveBackupSetup } from './settings';
import type { BackupSetup } from './settings';
import { appliedMigrations } from './snapshot';
import {
  BACKUP_STAGING_DIR,
  BACKUP_STAGING_PREFIX,
  removeStaleStaging,
  RESTORE_STAGING_PREFIX,
} from './staging';

// What startup does for backups, after taking the data folder's lock and
// before migrations (app.ts).

/** Removes plaintext staging a crashed backup or restore left behind. */
export async function removeStaleStagingAtStart(dataDir: string, now?: number) {
  await removeStaleStaging(
    join(dataDir, BACKUP_STAGING_DIR),
    BACKUP_STAGING_PREFIX,
    now,
  );
  await removeStaleStaging(dataDir, RESTORE_STAGING_PREFIX, now);
}

export type BackupBeforeMigrationsOptions = {
  config: BackupConfig;
  layout: ServerLayout;
  /** Every migration this server version has. */
  knownMigrations: readonly string[];
  appVersion: string;
  now?: Date;
  /** Called once a backup is about to be made, and only then. */
  onBackingUp?: () => void;
  /**
   * Called with the bytes handled so far, at most every
   * PROGRESS_INTERVAL_MS and only when the total has grown: silence means
   * the backup is stuck (a stalled network or synced folder).
   */
  onProgress?: (bytes: number) => void;
  /** The clock for throttling progress; tests move it. */
  clock?: () => number;
  /** Says why the backup was skipped (M2.1). */
  log?: (message: string) => void;
};

export const PROGRESS_INTERVAL_MS = 10_000;

/** Passes on a growing total at most once per interval. */
export function throttleProgress(
  report: (bytes: number) => void,
  clock: () => number = Date.now,
  intervalMs = PROGRESS_INTERVAL_MS,
) {
  let lastAt = -Infinity;
  let lastBytes = 0;
  return (bytes: number) => {
    const at = clock();
    if (bytes <= lastBytes || at - lastAt < intervalMs) return;
    lastAt = at;
    lastBytes = bytes;
    report(bytes);
  };
}

/** The newest migration's id (its numeric prefix), or 0 with none. */
function schemaLevel(titles: readonly string[]): string {
  const ids = titles
    .map(title => /^(\d{1,16})-/.exec(title)?.[1])
    .filter((id): id is string => id !== undefined)
    .sort((a, b) => Number(a) - Number(b));
  return ids.at(-1) ?? '0';
}

/**
 * Backs up the server before startup applies pending migrations, so every
 * upgrade has a way back. Returns null, doing nothing, when backups are not
 * configured or turned off for upgrades, on a new server, or when no
 * migration is pending. Throws when the backup fails: the server must not
 * upgrade without it.
 */
export async function backupBeforeMigrations({
  config,
  layout,
  knownMigrations,
  appVersion,
  now,
  onBackingUp,
  onProgress,
  clock,
  log = message => console.log(message),
}: BackupBeforeMigrationsOptions): Promise<BackupResult | null> {
  if (!config.beforeMigrations || config.off) return null;
  const accountPath = join(layout.serverFiles, 'account.sqlite');
  if (!existsSync(accountPath)) return null;
  const appliedTitles = await appliedMigrations(layout.migrationState);
  const applied = new Set(appliedTitles);
  if (knownMigrations.every(title => applied.has(title))) return null;
  const upgrade = {
    from: schemaLevel(appliedTitles),
    to: schemaLevel(knownMigrations),
  };

  // Read-only: nothing has touched the database yet, and nothing may.
  const accountDb = new Database(accountPath, {
    readonly: true,
    fileMustExist: true,
  });
  // The owner's switch and key from the app (M2.1). Before the migration
  // that stores them has run, nothing is stored and there is no key.
  let setup: BackupSetup;
  try {
    setup = resolveBackupSetup(
      config,
      readStoredBackupSettings(accountDb),
      layout.dataDir,
    );
  } catch (error) {
    accountDb.close();
    throw error;
  }
  if (setup.state !== 'on') {
    accountDb.close();
    // Without a key nothing can be encrypted; holding back the upgrade
    // would leave the owner on an old version with no way to set one.
    if (setup.state === 'no-key') {
      log(
        'Upgrading without a backup first: no backup key is saved yet. The server owner sets one in Settings.',
      );
    }
    return null;
  }
  onBackingUp?.();
  try {
    return await createBackup({
      accountDb,
      layout,
      recipients: setup.config.recipients,
      target: createLocalTarget(setup.config.directory),
      appVersion,
      now,
      upgrade,
      onProgress: onProgress && throttleProgress(onProgress, clock),
    });
  } catch (error) {
    const reason =
      error instanceof BackupError
        ? error.message
        : error instanceof Error && 'code' in error
          ? String(error.code)
          : 'unexpected error';
    throw new Error(
      `The backup before this upgrade's migrations failed (${reason}). Nothing was changed. Fix the backup settings, or set BACKUP_BEFORE_MIGRATIONS=off to upgrade without a backup.`,
    );
  } finally {
    accountDb.close();
  }
}
