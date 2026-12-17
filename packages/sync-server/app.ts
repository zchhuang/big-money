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
import { logUnexpected } from './src/logging/errors';
import type { FieldsOf } from './src/logging/events';
import { log } from './src/logging/logger';
import { migrationTitles, run as runMigrations } from './src/migrations';
import { removeLeftoverTempFiles } from './src/util/atomic-write';

// Node would write the error's text to the log, which can quote a request or a
// record. The server ends as it would have.
process.on('uncaughtException', error => {
  logUnexpected('uncaught', error, { fatal: true });
  process.exit(1);
});
log.info('server.start', {
  version: APP_VERSION,
  node: process.version,
  mode: (process.env.NODE_ENV ??
    'production') as FieldsOf<'server.start'>['mode'],
});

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
  const start = performance.now();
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
    log.info('backup.written', {
      when: 'before-upgrade',
      bytes: backup.size,
      ms: Math.round(performance.now() - start),
    });
    console.log(`Backed up before migrations: ${backup.name}`);
    tellDesktopApp(SERVER_BACKED_UP);
  }
} catch (err) {
  logUnexpected('startup', err, { fatal: true });
  // Says what to fix: a backup setting, or another server on this folder.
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
    logUnexpected('startup', err, { fatal: true });
    process.exit(1);
  });
