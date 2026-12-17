import path from 'node:path';

import { load } from 'migrate';

import { config } from './load-config';
import { logUnexpected } from './logging/errors';
import { log } from './logging/logger';
import { createMigrationStore } from './migration-record';

type MigrationCallback = (err?: Error) => void;
type MigrationModule = {
  up: (next?: MigrationCallback) => void;
  down: (next?: MigrationCallback) => void;
};
type MigrationLoader = () => Promise<MigrationModule>;

// Vite resolves this glob at build time and inlines a static map of
// () => import('chunks/...js') calls. Each migration becomes its own chunk.
// Runtime fs reads against a migrations/ directory disappear.
const migrationsLoaders = import.meta.glob<MigrationModule>(
  '../migrations/*.{ts,js}',
);

function migrationTitle(key: string): string {
  return key.slice(key.lastIndexOf('/') + 1).replace(/\.ts$/, '.js');
}

/** Every migration this server version has, by the title `.migrate` records. */
export function migrationTitles(): string[] {
  return Object.keys(migrationsLoaders).map(migrationTitle).sort();
}

/** The `.migrate` state file `run` reads and writes. */
export function migrationStatePath(): string {
  return `${path.join(config.get('dataDir'), '.migrate')}${config.get('mode') === 'test' ? '-test' : ''}`;
}

export async function loadMigrationModules(
  loaders: Record<string, MigrationLoader>,
): Promise<Record<string, MigrationModule>> {
  const migrationsModules: Record<string, MigrationModule> = {};

  for (const key of Object.keys(loaders).sort()) {
    // Migration titles are persisted in .migrate. Keep their original .js
    // titles when source files are converted to TypeScript.
    const fileName = migrationTitle(key);

    if (Object.prototype.hasOwnProperty.call(migrationsModules, fileName)) {
      throw new Error(`Duplicate migration title: ${fileName}`);
    }

    migrationsModules[fileName] = await loaders[key]();
  }

  return migrationsModules;
}

export async function run(direction: 'up' | 'down' = 'up'): Promise<void> {
  const start = performance.now();
  try {
    const migrationsModules = await loadMigrationModules(migrationsLoaders);

    return new Promise<void>((resolve, reject) => {
      load(
        {
          stateStore: createMigrationStore(migrationStatePath()),
          migrations: migrationsModules,
        },
        (err, set) => {
          if (err) return reject(err);

          let ran = 0;
          set.on('migration', ({ title }: { title: string }) => {
            ran++;
            log.info('migration.run', { name: title, direction });
          });
          set[direction](err => {
            if (err) {
              // The last migration.run line above names the one that failed.
              logUnexpected('migration', err);
              return reject(err);
            }
            log.info('migration.done', {
              ran,
              ms: Math.round(performance.now() - start),
            });
            resolve();
          });
        },
      );
    });
  } catch (err) {
    logUnexpected('migration', err);
    throw err;
  }
}
