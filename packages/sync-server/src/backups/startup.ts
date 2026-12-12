import { existsSync } from 'node:fs';
import { join } from 'node:path';

import Database from 'better-sqlite3';

import type { BackupConfig } from './config';
import { createLocalTarget } from './local-target';
import { BackupError } from './models';
import type { BackupResult, ServerLayout } from './models';
import { createBackup } from './service';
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
};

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
}: BackupBeforeMigrationsOptions): Promise<BackupResult | null> {
  if (!config.beforeMigrations) return null;
  if (!config.directory || config.recipients.length === 0) return null;
  const accountPath = join(layout.serverFiles, 'account.sqlite');
  if (!existsSync(accountPath)) return null;
  const applied = new Set(await appliedMigrations(layout.migrationState));
  if (knownMigrations.every(title => applied.has(title))) return null;

  // Read-only: nothing has touched the database yet, and nothing may.
  const accountDb = new Database(accountPath, {
    readonly: true,
    fileMustExist: true,
  });
  try {
    return await createBackup({
      accountDb,
      layout,
      recipients: config.recipients,
      target: createLocalTarget(config.directory),
      appVersion,
      now,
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
