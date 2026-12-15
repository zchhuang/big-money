import { BackupError } from './models';

// Backup settings come from the environment, like Plaid's. None of them is a
// secret: the recipients are public keys. The private key is never set here.
export type BackupConfig = {
  /** Folder for finished backups: an external disk, or an iCloud folder. */
  directory: string | null;
  /** age public keys (age1…), separated by commas or spaces. */
  recipients: string[];
  /** Cron expression for scheduled backups, in `timezone`. */
  schedule: string;
  /** IANA time zone for the schedule; the server's own when null. */
  timezone: string | null;
  /** Back up before startup applies pending migrations. */
  beforeMigrations: boolean;
  /** `BACKUP=off`: no backups, and the app's switch cannot turn them on. */
  off: boolean;
};

/** Daily at 03:00, the server's local time. */
export const DEFAULT_BACKUP_SCHEDULE = '0 3 * * *';

export function readBackupConfig(env = process.env): BackupConfig {
  return {
    directory: env.BACKUP_DIR?.trim() || null,
    recipients: (env.BACKUP_RECIPIENTS ?? '')
      .split(/[\s,]+/)
      .filter(recipient => recipient !== ''),
    schedule: env.BACKUP_SCHEDULE?.trim() || DEFAULT_BACKUP_SCHEDULE,
    timezone: env.BACKUP_TIMEZONE?.trim() || null,
    beforeMigrations: env.BACKUP_BEFORE_MIGRATIONS?.trim() !== 'off',
    off: env.BACKUP?.trim().toLowerCase() === 'off',
  };
}

/** The vault key from PLAID_ENCRYPTION_KEY, as the server parses it. */
export function readVaultKey(env = process.env): Buffer | null {
  const encoded = env.PLAID_ENCRYPTION_KEY;
  if (!encoded) return null;
  const key = Buffer.from(encoded, 'base64');
  if (key.length !== 32 || key.toString('base64') !== encoded) {
    throw new BackupError('vault-key-invalid');
  }
  return key;
}
