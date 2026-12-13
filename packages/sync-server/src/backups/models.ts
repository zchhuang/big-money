// Contracts for W8.2 backups (docs/big-money/BACKUP.md): what an archive
// holds, the manifest inside it, and the errors restore reports.

export const BACKUP_FORMAT = 'big-money-backup';
export const BACKUP_FORMAT_VERSION = 1;
export const MANIFEST_NAME = 'manifest.json';

// Paths inside the archive. Restore writes them to the same places under the
// target data directory, which is the server's default layout.
export const ARCHIVE_ACCOUNT_DB = 'server-files/account.sqlite';
export const ARCHIVE_MIGRATION_STATE = '.migrate';
export const ARCHIVE_USER_FILES = 'user-files';

// `big-money-20261212T030000Z.tar.gz.age`: a UTC timestamp and nothing about
// whose data it holds, since a destination sees the name. A backup made just
// before an upgrade's migrations also names the schema levels it goes
// between (the newest migration applied, and the newest the new version
// knows): `big-money-20261212T003000Z-pre-upgrade-1797330000000-1797400000000
// .tar.gz.age`. Retention keeps those apart from the scheduled ones.
export const BACKUP_NAME_PATTERN =
  /^big-money-(\d{8}T\d{6}(?:\d{3})?Z)(-pre-upgrade-\d{1,16}-\d{1,16})?\.tar\.gz\.age$/;

/** The schema levels a pre-upgrade backup goes between. */
export type UpgradeLevels = { from: string; to: string };

/** Where a server keeps its data. */
export type ServerLayout = {
  dataDir: string;
  serverFiles: string;
  userFiles: string;
  /** The migration state file (`.migrate`, `.migrate-test` in tests). */
  migrationState: string;
};

export function defaultLayout(dataDir: string): ServerLayout {
  return {
    dataDir,
    serverFiles: `${dataDir}/server-files`,
    userFiles: `${dataDir}/user-files`,
    migrationState: `${dataDir}/.migrate`,
  };
}

export type ManifestFile = { path: string; size: number; sha256: string };

export type BackupManifest = {
  format: typeof BACKUP_FORMAT;
  version: number;
  createdAt: string;
  appVersion: string;
  /** The machine that made it, shown when a backup's origin is unknown. */
  host: string;
  /** Migrations applied to the backed-up server, oldest first. */
  migrations: string[];
  files: ManifestFile[];
};

export type BackupCounts = {
  accounts: number;
  budgets: number;
  profiles: number;
  bankConnections: number;
  financialAccounts: number;
  financialTransactions: number;
};

export type BackupResult = {
  name: string;
  size: number;
  sha256: string;
  manifest: BackupManifest;
};

export type VaultCheck =
  | 'opened' // the vault key opened sealed data in the backup
  | 'nothing-sealed' // the backup holds no sealed data to check
  | 'skipped'; // the owner restored without the vault key, on purpose

export type RestoreReport = {
  dryRun: boolean;
  manifest: BackupManifest;
  counts: BackupCounts;
  /** Migrations this server has that the backup does not: run on next start. */
  pendingMigrations: string[];
  vault: VaultCheck;
  /** Where `--replace` moved the old data directory. Never pruned. */
  movedAside: string | null;
  /**
   * `recorded`: this server's backup history lists the archive. `unknown`:
   * it does not, or there is no history (a lost server); the owner confirmed.
   */
  provenance: 'recorded' | 'unknown';
};

/** The history file a server keeps of the backups it made. */
export const BACKUP_HISTORY = 'backup-history.log';

export const BACKUP_ERRORS = {
  'no-recipients':
    'No backup recipient is set. Set BACKUP_RECIPIENTS to the age public key (age1…).',
  'invalid-recipient':
    'A backup recipient is not an age public key (age1…). Never use the private key here.',
  'invalid-backup-key':
    'That is not an age private key (AGE-SECRET-KEY-1…). It is the key from backup:keygen that you keep in your password manager.',
  'not-a-backup': 'That file is not a Big Money backup.',
  'wrong-backup-key':
    'The backup key does not open this backup. Use the age private key whose public key the server had when this backup was made.',
  'damaged-archive':
    'The backup is damaged or cut short and cannot be read. Try an older backup.',
  'checksum-mismatch':
    'The backup does not match its checksum. It was changed or damaged; try an older backup.',
  'unsupported-format':
    'This backup was written in a format this server does not read. Restore it with the server version that wrote it.',
  'unknown-migration':
    'This backup comes from a newer server version. Upgrade this server first, then restore.',
  'backups-inside-data':
    'BACKUP_DIR, or the folder of the backup being restored, is inside a folder of the target that the restore would move aside. Move the backups to the top of the data folder or outside it, then restore.',
  'target-not-empty':
    'The target folder is not empty. Choose an empty folder, or pass --replace to move the old data aside first.',
  'vault-key-missing':
    'The backup holds sealed bank data. Set PLAID_ENCRYPTION_KEY to the vault key the server used, or pass --without-vault-key to restore without it.',
  'vault-key-wrong':
    'PLAID_ENCRYPTION_KEY does not open the sealed bank data in this backup. Use the vault key the server had when this backup was made.',
  'vault-key-invalid':
    'PLAID_ENCRYPTION_KEY must be a base64-encoded 32-byte key.',
  'size-mismatch':
    'A file in the backup is not the size its manifest lists, so it was not written. The backup was changed; try an older one.',
  'unsafe-archive':
    'The backup holds entries a Big Money backup never has (links, paths outside the data folder, or repeated files). This server did not make it; do not use it.',
  'unknown-backup':
    'This server has no record of making this backup. Anyone with the public key can make one, so check that it is yours. To restore it anyway, pass --allow-unknown and confirm.',
  'restore-declined':
    'Not restored: you did not confirm the backup. Nothing was changed.',
  'server-running':
    'A server, or another restore, is using the target folder. Stop the server first.',
  'restore-failed':
    'The restore could not be finished. Nothing was changed in the target folder.',
  'restore-rollback-failed':
    'The restore could not be finished, and the old data could not be moved back.',
  'offsite-config-invalid':
    'The off-site backup settings (BACKUP_S3_…) are not valid, so the server did not start.',
  'offsite-not-configured':
    'Off-site backups are not set up. Set the BACKUP_S3_… variables, as in BACKUP.md.',
  'offsite-missing':
    'That backup is not in the off-site bucket. List what is there with backup:list --offsite.',
  'offsite-too-large':
    'That off-site backup is larger than any backup this server uploads (5 GiB), so it was not downloaded.',
  'offsite-unavailable':
    'The off-site bucket could not be reached, or refused the request. Check the endpoint, the bucket and the key.',
} as const;

export type BackupErrorCode = keyof typeof BACKUP_ERRORS;

/** An expected failure with a message for the owner; never holds secrets. */
export class BackupError extends Error {
  readonly code: BackupErrorCode;
  /** Details for the owner: a path, a time. */
  constructor(code: BackupErrorCode, detail?: string) {
    super(detail ? `${BACKUP_ERRORS[code]} ${detail}` : BACKUP_ERRORS[code]);
    this.name = 'BackupError';
    this.code = code;
  }
}
