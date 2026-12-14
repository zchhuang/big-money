/**
 * The server owner's backup settings (sync server `/backups/settings`,
 * W8.2 M2.1). Public facts only: the public key backups are encrypted to,
 * never a private key.
 */
export type ServerBackupSettings = {
  /** `no-key`: on, but no backup key is saved yet. */
  state: 'off' | 'no-key' | 'on';
  /** `env`: BACKUP=off on the server, which the app cannot change. */
  offBy: 'env' | 'app' | null;
  /** `env`: BACKUP_RECIPIENTS on the server, which the app cannot change. */
  keyFrom: 'env' | 'app' | null;
  /** The age public key (age1…) backups are encrypted to. */
  recipient: string | null;
  /** Backups go to the data folder's own disk (no BACKUP_DIR). */
  defaultFolder: boolean;
  /** An off-site bucket is set. */
  offsite: boolean;
};
