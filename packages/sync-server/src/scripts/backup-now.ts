// Writes one encrypted backup now (docs/big-money/BACKUP.md). Safe while the
// server runs. Needs BACKUP_DIR and BACKUP_RECIPIENTS (public keys only).
// Usage: yarn workspace @actual-app/sync-server backup:now
import { getAccountDb } from '#account-db';
import { readBackupConfig } from '#backups/config';
import { createLocalTarget } from '#backups/local-target';
import { BackupError } from '#backups/models';
import { APP_VERSION, serverLayout } from '#backups/runtime';
import { createBackup } from '#backups/service';

const { directory, recipients } = readBackupConfig();
if (!directory) {
  console.log('Set BACKUP_DIR to the folder backups go to.');
  process.exit(1);
}

try {
  const result = await createBackup({
    accountDb: getAccountDb().db,
    layout: serverLayout(),
    recipients,
    target: createLocalTarget(directory),
    appVersion: APP_VERSION,
  });
  console.log(
    `Backup written: ${result.name} (${result.size} bytes, ${result.manifest.files.length} files, sha256 ${result.sha256}).`,
  );
} catch (error) {
  console.log(
    error instanceof BackupError
      ? error.message
      : `Backup failed (${error instanceof Error && 'code' in error ? String(error.code) : 'unexpected error'}).`,
  );
  process.exit(1);
} finally {
  getAccountDb().close();
}
