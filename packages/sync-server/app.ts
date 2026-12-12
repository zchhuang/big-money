import { mkdirSync } from 'node:fs';

import { acquireServerLock } from './src/backups/server-lock';
import type { ServerLock } from './src/backups/server-lock';
import { config } from './src/load-config';
import { run as runMigrations } from './src/migrations';

// Held for the server's whole life, so a restore refuses to replace this
// data folder under it and a second server waits (docs/big-money/BACKUP.md).
// Taken before migrations, so a second server never touches the folder. The
// operating system releases it however the process ends.
let serverLock: ServerLock | undefined;
try {
  mkdirSync(config.get('dataDir'), { recursive: true });
  serverLock = await acquireServerLock(config.get('dataDir'));
} catch (err) {
  console.log('Error starting app:', err instanceof Error ? err.message : err);
  process.exit(1);
}
// Keeps the connection referenced, and so the lock held, until exit.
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
