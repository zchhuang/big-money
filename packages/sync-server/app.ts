import { mkdirSync } from 'node:fs';

import { acquireServerLock } from './src/backups/server-lock';
import { config } from './src/load-config';
import { run as runMigrations } from './src/migrations';

// Held while the server runs, so a restore refuses to replace this data
// folder under it (docs/big-money/BACKUP.md). Taken before migrations, so a
// second server on the same folder stops before touching it.
try {
  mkdirSync(config.get('dataDir'), { recursive: true });
  await acquireServerLock(config.get('dataDir'));
} catch (err) {
  console.log('Error starting app:', err instanceof Error ? err.message : err);
  process.exit(1);
}

runMigrations()
  .then(() => {
    //import the app here becasue initial migrations need to be run first - they are dependencies of the app.js
    void import('./src/app.js').then(app => app.run()); // run the app
  })
  .catch(err => {
    console.log('Error starting app:', err);
    process.exit(1);
  });
