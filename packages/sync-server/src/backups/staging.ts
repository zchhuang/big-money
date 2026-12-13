import { readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';

import { isMissing } from './local-target';

// Staging folders hold plaintext. A crash can leave one behind, so each
// backup and restore first removes old ones it owns: names with its prefix,
// untouched for an hour (a younger one may belong to a run still going).
const STALE_AFTER_MS = 60 * 60 * 1000;

/** Backup staging: `<dataDir>/.backup-tmp/run-*`. */
export const BACKUP_STAGING_DIR = '.backup-tmp';
export const BACKUP_STAGING_PREFIX = 'run-';
/** Restore staging, inside the target: `<target>/.big-money-restore-*`. */
export const RESTORE_STAGING_PREFIX = '.big-money-restore-';

export async function removeStaleStaging(
  parent: string,
  prefix: string,
  now = Date.now(),
): Promise<void> {
  let names: string[];
  try {
    names = await readdir(parent);
  } catch (error) {
    if (isMissing(error)) return;
    throw error;
  }
  for (const name of names) {
    if (!name.startsWith(prefix)) continue;
    const path = join(parent, name);
    try {
      if (now - (await stat(path)).mtimeMs > STALE_AFTER_MS) {
        await rm(path, { recursive: true, force: true });
      }
    } catch (error) {
      if (!isMissing(error)) throw error;
    }
  }
}
