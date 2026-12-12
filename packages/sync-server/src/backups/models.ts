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
// whose data it holds, since a destination sees the name.
export const BACKUP_NAME_PATTERN =
  /^big-money-(\d{8}T\d{6}(?:\d{3})?Z)\.tar\.gz\.age$/;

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
};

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
  'target-not-empty':
    'The target folder is not empty. Choose an empty folder, or pass --replace to move the old data aside first.',
  'vault-key-missing':
    'The backup holds sealed bank data. Set PLAID_ENCRYPTION_KEY to the vault key the server used, or pass --without-vault-key to restore without it.',
  'vault-key-wrong':
    'PLAID_ENCRYPTION_KEY does not open the sealed bank data in this backup. Use the vault key the server had when this backup was made.',
  'vault-key-invalid':
    'PLAID_ENCRYPTION_KEY must be a base64-encoded 32-byte key.',
} as const;

export type BackupErrorCode = keyof typeof BACKUP_ERRORS;

/** An expected failure with a message for the owner; never holds secrets. */
export class BackupError extends Error {
  readonly code: BackupErrorCode;
  constructor(code: BackupErrorCode) {
    super(BACKUP_ERRORS[code]);
    this.name = 'BackupError';
    this.code = code;
  }
}
