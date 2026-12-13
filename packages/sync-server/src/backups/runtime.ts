import type Database from 'better-sqlite3';

import { config } from '#load-config';
import { migrationStatePath } from '#migrations';

import { backupsConfigured, readBackupConfig } from './config';
import type { BackupJobDeps } from './jobs';
import { createLocalTarget } from './local-target';
import type { ServerLayout } from './models';
import { createOffsiteReport } from './offsite';
import { readOffsiteConfig } from './offsite-config';
import { createS3Target } from './s3-target';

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

/**
 * The scheduled backup job's dependencies from the environment, or null when
 * backups are not configured (the server is then stock Actual).
 */
export function backupJobDepsFromEnv(
  accountDb: () => Database.Database,
  env = process.env,
): BackupJobDeps | null {
  const backupConfig = readBackupConfig(env);
  if (!backupsConfigured(backupConfig)) return null;
  const offsite = readOffsiteConfig(env);
  return {
    accountDb,
    layout: serverLayout(),
    config: backupConfig,
    target: backupConfig.directory
      ? createLocalTarget(backupConfig.directory)
      : null,
    appVersion: APP_VERSION,
    // Checked at start (app.ts), so an invalid setting never gets here.
    offsite: offsite ? createS3Target(offsite) : null,
    ...(offsite ? { offsiteReport: createOffsiteReport() } : {}),
  };
}
