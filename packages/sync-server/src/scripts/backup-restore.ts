// Restores a backup into an empty data directory (docs/big-money/BACKUP.md).
// Usage: yarn workspace @actual-app/sync-server backup:restore <backup-file>
//   --to <data-dir> [--identity <key-file>] [--dry-run] [--replace]
//   [--without-vault-key] [--allow-unknown]
// With --from-offsite, <backup-file> is a backup's name in the off-site
// bucket (BACKUP_S3_…), or `latest`; it is downloaded to a private temporary
// folder, restored exactly as a local one, and the download removed.
// The vault key comes from PLAID_ENCRYPTION_KEY. Without --identity, the
// backup key is asked for and not echoed. Refuses while a server runs on the
// target. With --allow-unknown, an unrecorded backup needs "restore" typed,
// or piped in (`echo restore | …`); the end of input counts as no.
import { readFile, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { parseIdentities } from '#backups/archive';
import { readVaultKey } from '#backups/config';
import { confirmRestore } from '#backups/confirm';
import { BACKUP_HISTORY, BackupError } from '#backups/models';
import { downloadOffsiteBackup, makeOffsiteStaging } from '#backups/offsite';
import { readOffsiteConfig } from '#backups/offsite-config';
import { restoreBackup } from '#backups/restore';
import type { UnknownBackup } from '#backups/restore';
import { createS3Target } from '#backups/s3-target';
import { config } from '#load-config';
import { migrationTitles } from '#migrations';
import { askForPassword } from '#util/prompt';

const USAGE =
  'Usage: backup:restore <backup-file> --to <data-dir> [--identity <key-file>] [--dry-run] [--replace] [--without-vault-key] [--allow-unknown] [--from-offsite (then <backup-file> is a name, or latest)]';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    to: { type: 'string' },
    identity: { type: 'string' },
    'dry-run': { type: 'boolean', default: false },
    replace: { type: 'boolean', default: false },
    'without-vault-key': { type: 'boolean', default: false },
    'allow-unknown': { type: 'boolean', default: false },
    'from-offsite': { type: 'boolean', default: false },
  },
});
const archive = positionals[0];
const dryRun = values['dry-run'] ?? false;
if (!archive || (!values.to && !dryRun)) {
  console.log(USAGE);
  process.exit(1);
}
if (process.env.ACTUAL_SERVER_FILES || process.env.ACTUAL_USER_FILES) {
  console.log(
    'Note: restore writes the default layout (server-files/ and user-files/ inside --to). Unset ACTUAL_SERVER_FILES and ACTUAL_USER_FILES when you start the restored server.',
  );
}

async function confirmUnknown(backup: UnknownBackup): Promise<boolean> {
  console.log(
    `\nWARNING: this server has no record of making this backup.\nAnyone with the public key can make a valid backup, and restoring one replaces every account, password and session.\nThe backup says it was made ${backup.createdAt} on "${backup.host}" by version ${backup.appVersion}.`,
  );
  return confirmRestore(process.stdin, process.stdout);
}

let download: string | null = null;
try {
  let archivePath = archive;
  if (values['from-offsite']) {
    const offsite = readOffsiteConfig();
    if (!offsite) throw new BackupError('offsite-not-configured');
    // Ciphertext only, in a folder only this user can read; removed below.
    // Beside --to, on the disk the restore writes to (for a dry run with no
    // --to, in this server's data folder): a container's tmpdir may be
    // memory, too small for a backup.
    const parent = values.to
      ? dirname(resolve(values.to))
      : resolve(config.get('dataDir'));
    download = await makeOffsiteStaging(parent);
    const downloaded = await downloadOffsiteBackup(
      createS3Target(offsite),
      archive,
      download,
    );
    archivePath = downloaded.path;
    console.log(
      `Downloaded ${archivePath.slice(download.length + 1)} from the off-site bucket.`,
    );
    if (downloaded.checksumMissing) {
      console.log(
        'WARNING: its .sha256 is not in the bucket, so the download is not checked against it. The restore still checks the backup itself (its encryption and every file in it).',
      );
    }
  }
  const identities = parseIdentities(
    values.identity
      ? await readFile(values.identity, 'utf8')
      : await askForPassword(
          'Paste the backup private key (AGE-SECRET-KEY-1…), then press enter: ',
        ),
  );
  const report = await restoreBackup({
    archive: archivePath,
    identities,
    target: values.to,
    vaultKey: readVaultKey(),
    withoutVaultKey: values['without-vault-key'],
    replace: values.replace,
    // BACKUP_DIR stays where it is, as the default backups folder does.
    keep: process.env.BACKUP_DIR ? [resolve(process.env.BACKUP_DIR)] : [],
    dryRun,
    knownMigrations: migrationTitles(),
    // The target's own history is always read; this adds the history of the
    // server this command is configured for.
    historyPaths: [join(config.get('dataDir'), BACKUP_HISTORY)],
    confirmUnknown: values['allow-unknown'] ? confirmUnknown : undefined,
  });
  const { counts } = report;
  console.log(
    `${dryRun ? 'Dry run: the backup is complete and opens.' : `Restored into ${values.to}.`}
Made ${report.manifest.createdAt} on "${report.manifest.host}" by version ${report.manifest.appVersion}.
Accounts ${counts.accounts}, budgets ${counts.budgets}, profiles ${counts.profiles}, bank connections ${counts.bankConnections}, financial accounts ${counts.financialAccounts}, transactions ${counts.financialTransactions}.
Vault key: ${
      {
        opened: 'opens the sealed bank data',
        'nothing-sealed': 'not needed, nothing is sealed',
        skipped:
          'not given; sealed bank data stays unreadable until the right key is set',
      }[report.vault]
    }.`,
  );
  if (dryRun && report.provenance === 'unknown') {
    console.log(
      'WARNING: no backup history here records this backup. Check that it is yours; a real restore will need --allow-unknown and your confirmation.',
    );
  }
  if (report.pendingMigrations.length > 0) {
    console.log(
      `${report.pendingMigrations.length} newer migrations run when the server next starts.`,
    );
  }
  if (report.movedAside) {
    console.log(
      `The old data is in ${report.movedAside}. It is never deleted automatically; remove it when you are sure.`,
    );
  }
} catch (error) {
  // Restore changes the target only in its last step, and puts it back if
  // that fails, so any other error left the target as it was.
  console.log(
    error instanceof BackupError
      ? error.message
      : `Restore failed (${error instanceof Error && 'code' in error ? String(error.code) : 'unexpected error'}). Nothing was changed in the target folder.`,
  );
  process.exitCode = 1;
} finally {
  if (download) await rm(download, { recursive: true, force: true });
}
