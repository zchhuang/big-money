import { join } from 'node:path';

import type Database from 'better-sqlite3';

import { config } from '#load-config';
import { migrationStatePath } from '#migrations';

import { readBackupConfig } from './config';
import type { BackupJobDeps } from './jobs';
import { createLocalTarget } from './local-target';
import type { ServerLayout } from './models';
import { createOffsiteReport } from './offsite';
import { readOffsiteConfig } from './offsite-config';
import { createS3Target } from './s3-target';
import {
  DEFAULT_BACKUP_FOLDER,
  readStoredBackupSettings,
  resolveBackupSetup,
} from './settings';
import type { BackupSetup } from './settings';

/** This server's data layout, from its configuration. */
export function serverLayout(): ServerLayout {
  return {
    dataDir: config.get('dataDir'),
    serverFiles: config.get('serverFiles'),
    userFiles: config.get('userFiles'),
    migrationState: migrationStatePath(),
  };
}

declare const __APP_VERSION__: string | undefined;

/** The version in a backup's manifest; vite sets it in built code. */
export const APP_VERSION =
  typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'development';

/** The owner's setup now: the environment, then what the app stored. */
export function currentBackupSetup(
  accountDb: Database.Database,
  env = process.env,
): BackupSetup {
  return resolveBackupSetup(
    readBackupConfig(env),
    readStoredBackupSettings(accountDb),
    config.get('dataDir'),
  );
}

/**
 * The scheduled backup job's dependencies. Backups are on by default
 * (M2.1); only `BACKUP=off` leaves them out, and the server is then stock
 * Actual. The owner's switch and key in the app are read at each run.
 */
export function backupJobDepsFromEnv(
  accountDb: () => Database.Database,
  env = process.env,
): BackupJobDeps | null {
  const backupConfig = readBackupConfig(env);
  if (backupConfig.off) return null;
  const offsite = readOffsiteConfig(env);
  const setup = () => currentBackupSetup(accountDb(), env);
  return {
    accountDb,
    layout: serverLayout(),
    config: backupConfig,
    target: createLocalTarget(
      backupConfig.directory ??
        join(config.get('dataDir'), DEFAULT_BACKUP_FOLDER),
    ),
    appVersion: APP_VERSION,
    setup,
    // Checked at start (app.ts), so an invalid setting never gets here.
    offsite: offsite ? createS3Target(offsite) : null,
    ...(offsite ? { offsiteReport: createOffsiteReport() } : {}),
  };
}
