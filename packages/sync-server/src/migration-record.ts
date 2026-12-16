import { readFile } from 'node:fs/promises';

import type { load } from 'migrate';

import { atomicWriteFile } from './util/atomic-write';

/** Reads `.migrate`; a damaged one must not pass for a new server's. */
export function parseMigrationRecord(file: string, text: string) {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(
      `${file}, the record of changes made to the database, is damaged. Restore it from a backup: see docs/big-money/BACKUP.md.`,
    );
  }
}

type StateStore = Exclude<
  NonNullable<Parameters<typeof load>[0]['stateStore']>,
  string
>;

/**
 * `migrate`'s own store, in the same format, except that a crash or power cut
 * cannot leave half a file. Without the record the server does not start: most
 * migrations cannot run twice.
 */
export function createMigrationStore(file: string): StateStore {
  async function read() {
    let text: string;
    try {
      text = await readFile(file, 'utf8');
    } catch (error) {
      if (
        error instanceof Error &&
        'code' in error &&
        error.code === 'ENOENT'
      ) {
        return {};
      }
      throw error;
    }
    return parseMigrationRecord(file, text);
  }

  return {
    load(done) {
      read().then(state => done(null, state), done);
    },
    save(set, done) {
      const { lastRun, migrations } = set;
      atomicWriteFile(
        file,
        JSON.stringify({ lastRun, migrations }, null, 2),
      ).then(() => done(null), done);
    },
  };
}
