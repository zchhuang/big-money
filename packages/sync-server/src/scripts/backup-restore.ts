import { readFile } from 'node:fs/promises';
// Restores a backup into an empty data directory (docs/big-money/BACKUP.md).
// Usage: yarn workspace @actual-app/sync-server backup:restore <backup-file>
//   --to <data-dir> [--identity <key-file>] [--dry-run] [--replace]
//   [--without-vault-key]
// The vault key comes from PLAID_ENCRYPTION_KEY. Without --identity, the
// backup key is asked for and not echoed. Stop the server first.
import { parseArgs } from 'node:util';

import { parseIdentities } from '#backups/archive';
import { readVaultKey } from '#backups/config';
import { BackupError } from '#backups/models';
import { restoreBackup } from '#backups/restore';
import { migrationTitles } from '#migrations';
import { askForPassword } from '#util/prompt';

const USAGE =
  'Usage: backup:restore <backup-file> --to <data-dir> [--identity <key-file>] [--dry-run] [--replace] [--without-vault-key]';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    to: { type: 'string' },
    identity: { type: 'string' },
    'dry-run': { type: 'boolean', default: false },
    replace: { type: 'boolean', default: false },
    'without-vault-key': { type: 'boolean', default: false },
  },
});
const archive = positionals[0];
const dryRun = values['dry-run'] ?? false;
if (!archive || (!values.to && !dryRun)) {
  console.log(USAGE);
  process.exit(1);
}

try {
  const identities = parseIdentities(
    values.identity
      ? await readFile(values.identity, 'utf8')
      : await askForPassword(
          'Paste the backup private key (AGE-SECRET-KEY-1…), then press enter: ',
        ),
  );
  const report = await restoreBackup({
    archive,
    identities,
    target: values.to,
    vaultKey: readVaultKey(),
    withoutVaultKey: values['without-vault-key'],
    replace: values.replace,
    dryRun,
    knownMigrations: migrationTitles(),
  });
  const { counts } = report;
  console.log(
    `${dryRun ? 'Dry run: the backup is complete and opens.' : `Restored into ${values.to}.`}
Made ${report.manifest.createdAt} by version ${report.manifest.appVersion}.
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
  console.log(
    error instanceof BackupError
      ? error.message
      : `Restore failed (${error instanceof Error && 'code' in error ? String(error.code) : 'unexpected error'}). Nothing was changed in the target folder.`,
  );
  process.exit(1);
}
