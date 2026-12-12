import { mkdirSync } from 'node:fs';

import { readBackupConfig } from './src/backups/config';
import { APP_VERSION, serverLayout } from './src/backups/runtime';
import { acquireServerLock } from './src/backups/server-lock';
import type { ServerLock } from './src/backups/server-lock';
import {
  backupBeforeMigrations,
  removeStaleStagingAtStart,
} from './src/backups/startup';
import { config } from './src/load-config';
import { migrationTitles, run as runMigrations } from './src/migrations';

// Held for the server's whole life, so a restore refuses to replace this
// data folder under it and a second server waits (docs/big-money/BACKUP.md).
// Taken before anything touches the folder. The lock module keeps it open
// until release, and the operating system releases it however the process
// ends.
let serverLock: ServerLock | undefined;
try {
  const dataDir = config.get('dataDir');
  mkdirSync(dataDir, { recursive: true });
  serverLock = await acquireServerLock(dataDir);
  await removeStaleStagingAtStart(dataDir);
  // Every upgrade gets a way back: a backup before pending migrations.
  const backup = await backupBeforeMigrations({
    config: readBackupConfig(),
    layout: serverLayout(),
    knownMigrations: migrationTitles(),
    appVersion: APP_VERSION,
  });
  if (backup) console.log(`Backed up before migrations: ${backup.name}`);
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
