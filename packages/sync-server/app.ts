import { mkdirSync } from 'node:fs';

import { readBackupConfig } from './src/backups/config';
import { readOffsiteConfig } from './src/backups/offsite-config';
import { APP_VERSION, serverLayout } from './src/backups/runtime';
import { acquireServerLock } from './src/backups/server-lock';
import type { ServerLock } from './src/backups/server-lock';
import {
  backupBeforeMigrations,
  removeStaleStagingAtStart,
} from './src/backups/startup';
import {
  SERVER_BACKED_UP,
  SERVER_BACKING_UP,
  SERVER_BACKUP_PROGRESS,
  tellDesktopApp,
} from './src/backups/startup-messages';
import { config } from './src/load-config';
import { migrationTitles, run as runMigrations } from './src/migrations';
import { removeLeftoverTempFiles } from './src/util/atomic-write';

// Held for the server's whole life, so a restore refuses to replace this
// data folder under it and a second server waits (docs/big-money/BACKUP.md).
// Taken before anything touches the folder. The lock module keeps it open
// until release, and the operating system releases it however the process
// ends.
let serverLock: ServerLock | undefined;
try {
  // An invalid off-site setting stops the server here, before it touches
  // anything, rather than run without the copy the owner asked for. The
  // message names the variable, never its value.
  readOffsiteConfig();
  const dataDir = config.get('dataDir');
  mkdirSync(dataDir, { recursive: true });
  serverLock = await acquireServerLock(dataDir);
  await removeStaleStagingAtStart(dataDir);
  await removeLeftoverTempFiles(dataDir);
  await removeLeftoverTempFiles(config.get('userFiles'));
  // Every upgrade gets a way back: a backup before pending migrations. The
  // desktop app waits as long as it takes, rather than give up on a server
  // that is about to start.
  const backup = await backupBeforeMigrations({
    config: readBackupConfig(),
    layout: serverLayout(),
    knownMigrations: migrationTitles(),
    appVersion: APP_VERSION,
    onBackingUp: () => {
      console.log('Backing up before upgrade…');
      tellDesktopApp(SERVER_BACKING_UP);
    },
    onProgress: bytes => tellDesktopApp(SERVER_BACKUP_PROGRESS, { bytes }),
  });
  if (backup) {
    console.log(`Backed up before migrations: ${backup.name}`);
    tellDesktopApp(SERVER_BACKED_UP);
  }
} catch (err) {
  console.log('Error starting app:', err instanceof Error ? err.message : err);
  process.exit(1);
}
process.once('exit', () => serverLock?.release());

runMigrations()
  .then(() => {
    //import the app here becasue initial migrations need to be run first - they are dependencies of the app.js
    void import('./src/app.js').then(app => app.run()); // run the app
  })
  .catch(err => {
    console.log('Error starting app:', err);
    process.exit(1);
  });
