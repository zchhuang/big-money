import { BackupError } from './models';

// Backup settings come from the environment, like Plaid's. None of them is a
// secret: the recipients are public keys. The private key is never set here.
export type BackupConfig = {
  /** Folder for finished backups: an external disk, or an iCloud folder. */
  directory: string | null;
  /** age public keys (age1…), separated by commas or spaces. */
  recipients: string[];
};

export function readBackupConfig(env = process.env): BackupConfig {
  return {
    directory: env.BACKUP_DIR?.trim() || null,
    recipients: (env.BACKUP_RECIPIENTS ?? '')
      .split(/[\s,]+/)
      .filter(recipient => recipient !== ''),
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
