import { join } from 'node:path';

import type Database from 'better-sqlite3';

import type { BackupConfig } from './config';

// Backups on by default (W8.2 M2.1). What the environment does not set, the
// owner sets in the app, and the server keeps here: whether backups are on,
// and the public key they are encrypted to. Never a private key: the app
// makes the key pair, shows the private key to the owner once, and sends
// only the public half. The environment always wins over these.

/** The folder backups go to when BACKUP_DIR is not set: inside the data folder. */
export const DEFAULT_BACKUP_FOLDER = 'backups';

export type StoredBackupSettings = {
  /** The owner's switch in the app; on until they turn it off. */
  enabled: boolean;
  /** The age public key the app sent, once the owner saved the private key. */
  recipient: string | null;
  /** When the owner last replaced that key with a new one (ISO time). */
  keyChangedAt: string | null;
};

const NOTHING_STORED: StoredBackupSettings = {
  enabled: true,
  recipient: null,
  keyChangedAt: null,
};

export function applyBackupSettingsSchema(db: Database.Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS backup_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
      recipient TEXT,
      key_changed_at TEXT,
      updated_at TEXT NOT NULL
    );
  `);
}

export function dropBackupSettingsSchema(db: Database.Database) {
  db.exec('DROP TABLE IF EXISTS backup_settings');
}

function hasSettingsTable(db: Database.Database) {
  return (
    db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'backup_settings'",
      )
      .get() !== undefined
  );
}

/**
 * The owner's settings. Before the migration that adds them has run (the
 * backup before an upgrade), nothing is stored: backups on, no key.
 */
export function readStoredBackupSettings(
  db: Database.Database,
): StoredBackupSettings {
  if (!hasSettingsTable(db)) return NOTHING_STORED;
  const row = db
    .prepare<
      [],
      {
        enabled: number;
        recipient: string | null;
        key_changed_at: string | null;
      }
    >(
      'SELECT enabled, recipient, key_changed_at FROM backup_settings WHERE id = 1',
    )
    .get();
  if (!row) return NOTHING_STORED;
  return {
    enabled: row.enabled === 1,
    recipient: row.recipient,
    keyChangedAt: row.key_changed_at,
  };
}

export function storeBackupSettings(
  db: Database.Database,
  change: Partial<StoredBackupSettings>,
  now = new Date(),
) {
  const next = { ...readStoredBackupSettings(db), ...change };
  db.prepare(
    `INSERT INTO backup_settings (id, enabled, recipient, key_changed_at, updated_at)
       VALUES (1, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET
       enabled = excluded.enabled,
       recipient = excluded.recipient,
       key_changed_at = excluded.key_changed_at,
       updated_at = excluded.updated_at`,
  ).run(
    next.enabled ? 1 : 0,
    next.recipient,
    next.keyChangedAt,
    now.toISOString(),
  );
}

/**
 * Saves the public key the app made. `replaced` when it takes the place of
 * a different key: the time is kept, since backups made before it still
 * need the old private key.
 */
export function saveBackupKey(
  db: Database.Database,
  recipient: string,
  now = new Date(),
): { replaced: boolean; changed: boolean } {
  const stored = readStoredBackupSettings(db);
  if (stored.recipient === recipient) {
    return { replaced: false, changed: false };
  }
  const replaced = stored.recipient !== null;
  storeBackupSettings(
    db,
    {
      recipient,
      ...(replaced ? { keyChangedAt: now.toISOString() } : {}),
    },
    now,
  );
  return { replaced, changed: true };
}

/**
 * - `off`: turned off by `BACKUP=off` or the owner's switch.
 * - `no-key`: on, but no public key yet; nothing can be encrypted.
 * - `on`: backups run.
 */
export type BackupState = 'off' | 'no-key' | 'on';

export type BackupSetup = {
  state: BackupState;
  /** Who turned them off; null while on. */
  offBy: 'env' | 'app' | null;
  /** Where the key comes from: BACKUP_RECIPIENTS wins over the app. */
  keyFrom: 'env' | 'app' | null;
  /** True when backups go to the data folder's own disk by default. */
  defaultFolder: boolean;
  /** The environment's settings with the folder and keys resolved. */
  config: BackupConfig & { directory: string };
};

export function resolveBackupSetup(
  config: BackupConfig,
  stored: StoredBackupSettings,
  dataDir: string,
): BackupSetup {
  const keyFrom =
    config.recipients.length > 0 ? 'env' : stored.recipient ? 'app' : null;
  const recipients =
    keyFrom === 'env'
      ? config.recipients
      : stored.recipient
        ? [stored.recipient]
        : [];
  const offBy = config.off ? 'env' : stored.enabled ? null : 'app';
  return {
    state: offBy ? 'off' : recipients.length > 0 ? 'on' : 'no-key',
    offBy,
    keyFrom,
    defaultFolder: config.directory === null,
    config: {
      ...config,
      directory: config.directory ?? join(dataDir, DEFAULT_BACKUP_FOLDER),
      recipients,
    },
  };
}
