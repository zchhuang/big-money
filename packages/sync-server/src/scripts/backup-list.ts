// Lists backups, oldest first (docs/big-money/BACKUP.md): those in BACKUP_DIR,
// or with --offsite those in the off-site bucket (BACKUP_S3_…).
// Usage: yarn workspace @actual-app/sync-server backup:list [--offsite]
import { parseArgs } from 'node:util';

import { readBackupConfig } from '#backups/config';
import { createLocalTarget } from '#backups/local-target';
import { BackupError } from '#backups/models';
import { readOffsiteConfig } from '#backups/offsite-config';
import { createS3Target } from '#backups/s3-target';

const { values } = parseArgs({
  options: { offsite: { type: 'boolean', default: false } },
});

try {
  let names: string[];
  if (values.offsite) {
    const offsite = readOffsiteConfig();
    if (!offsite) throw new BackupError('offsite-not-configured');
    try {
      names = await createS3Target(offsite).list();
    } catch {
      throw new BackupError('offsite-unavailable');
    }
  } else {
    const { directory } = readBackupConfig();
    if (!directory) {
      console.log('Set BACKUP_DIR to the folder backups go to.');
      process.exit(1);
    }
    names = await createLocalTarget(directory).list();
  }
  console.log(names.length ? names.join('\n') : 'No backups.');
} catch (error) {
  console.log(
    error instanceof BackupError
      ? error.message
      : `Listing backups failed (${error instanceof Error && 'code' in error ? String(error.code) : 'unexpected error'}).`,
  );
  process.exitCode = 1;
}
