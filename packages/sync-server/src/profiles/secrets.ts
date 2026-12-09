import type Database from 'better-sqlite3';

import { createVault } from '#plaid/vault';

import { createProfileService } from './service';

// The secrets of Actual's other bank-sync connectors, one set per financial
// profile, each value sealed with the server key under its profile and name
// (docs/big-money/PROFILES.md). Grouped by connector: a group's secrets are
// one credential and always move together.
export const CONNECTOR_SECRETS = {
  gocardless: ['gocardless_secretId', 'gocardless_secretKey'],
  simplefin: ['simplefin_token', 'simplefin_accessKey'],
  pluggyai: ['pluggyai_clientId', 'pluggyai_clientSecret', 'pluggyai_itemIds'],
  akahu: ['akahu_userToken', 'akahu_appToken'],
  enablebanking: ['enablebanking_applicationId', 'enablebanking_secretKey'],
} as const;

type Connector = keyof typeof CONNECTOR_SECRETS;
const CONNECTOR_OF = new Map<string, Connector>(
  Object.entries(CONNECTOR_SECRETS).flatMap(([connector, names]) =>
    names.map(name => [name, connector as Connector] as const),
  ),
);

export function isConnectorSecretName(name: string): boolean {
  return CONNECTOR_OF.has(name);
}

export function createProfileSecretsSchema(db: Database.Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS profile_secrets (
      profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (profile_id, name)
    );
  `);
}

function context(profileId: string, name: string) {
  return JSON.stringify(['profile-secret-v1', profileId, name]);
}

// Without the key nothing can be stored, and a stored value cannot be read;
// finding no value needs no key.
export function createProfileSecrets(
  db: Database.Database,
  key: Buffer | null,
) {
  const vault = key ? createVault(key) : null;
  function requireVault() {
    if (!vault) throw new Error('profile-secrets-key-missing');
    return vault;
  }
  return {
    get(profileId: string, name: string): string | null {
      const row = db
        .prepare<[string, string], { value: string }>(
          'SELECT value FROM profile_secrets WHERE profile_id = ? AND name = ?',
        )
        .get(profileId, name);
      if (!row) return null;
      const value = requireVault().open(row.value, context(profileId, name));
      if (typeof value !== 'string') {
        throw new Error('Invalid profile secret');
      }
      return value;
    },
    set(profileId: string, name: string, value: string) {
      const sealed = requireVault().seal(value, context(profileId, name));
      db.prepare(
        `INSERT INTO profile_secrets(profile_id, name, value, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(profile_id, name) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      ).run(profileId, name, sealed, new Date().toISOString());
    },
    reset(profileId: string, name: string): number {
      return db
        .prepare(
          'DELETE FROM profile_secrets WHERE profile_id = ? AND name = ?',
        )
        .run(profileId, name).changes;
    },
  };
}
export type ProfileSecrets = ReturnType<typeof createProfileSecrets>;

type LegacySecret = {
  rowName: string;
  name: string;
  connector: Connector;
  // null for a server-wide secret
  fileId: string | null;
  value: string;
};

function legacySecrets(db: Database.Database): LegacySecret[] {
  const hasTable = db
    .prepare(
      "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'secrets'",
    )
    .get();
  if (!hasTable) return [];
  return db
    .prepare<[], { name: string; value: unknown }>(
      'SELECT name, value FROM secrets ORDER BY name',
    )
    .all()
    .flatMap(row => {
      const separator = row.name.indexOf(':');
      const name = separator < 0 ? row.name : row.name.slice(0, separator);
      const connector = CONNECTOR_OF.get(name);
      if (!connector || row.value == null) return [];
      return [
        {
          rowName: row.name,
          name,
          connector,
          fileId: separator < 0 ? null : row.name.slice(separator + 1),
          value: String(row.value),
        },
      ];
    });
}

// Before W6.1 slice 2 a connector's secrets were server-wide (only the admin
// could use them) or, for SimpleFIN and Pluggy, kept for one budget. Each
// moves to its owner's personal profile: server-wide ones to the server
// owner, a budget's to the budget owner. A profile gets one credential per
// connector, never a mix: server-wide first, then the lowest budget id. The
// others are superseded and removed; secrets with no owner stay where they
// are. Without the server key nothing moves: the rows wait, the server still
// starts, and the next start with a key moves them (app.ts). Atomic, and a
// rerun changes nothing. Returns how many secrets wait for the key.
export function moveSecretsToProfiles(
  db: Database.Database,
  key: Buffer | null,
): { waitingForKey: number } {
  const legacy = legacySecrets(db);
  if (!key) {
    createProfileSecretsSchema(db);
    return { waitingForKey: legacy.length };
  }
  db.transaction(() => {
    createProfileSecretsSchema(db);
    const profiles = createProfileService(db);
    const serverOwner =
      db
        .prepare<[], { id: string }>(
          "SELECT id FROM users WHERE owner = 1 ORDER BY user_name = '' LIMIT 1",
        )
        .get()?.id ?? null;
    const ownerOf = (fileId: string | null) =>
      fileId === null
        ? serverOwner
        : (db
            .prepare<[string], { owner: string | null }>(
              'SELECT owner FROM files WHERE id = ?',
            )
            .get(fileId)?.owner ?? null);

    // profile → connector → source ('' = server-wide) → secrets
    const plan = new Map<string, Map<Connector, Map<string, LegacySecret[]>>>();
    for (const secret of legacy) {
      const owner = ownerOf(secret.fileId);
      const profileId =
        owner && db.prepare('SELECT 1 FROM users WHERE id = ?').get(owner)
          ? profiles.ensurePersonalProfile(owner)
          : null;
      if (!profileId) continue;
      const byConnector = plan.get(profileId) ?? new Map();
      plan.set(profileId, byConnector);
      const bySource = byConnector.get(secret.connector) ?? new Map();
      byConnector.set(secret.connector, bySource);
      const source = secret.fileId ?? '';
      bySource.set(source, [...(bySource.get(source) ?? []), secret]);
    }

    const secrets = createProfileSecrets(db, key);
    const remove = db.prepare('DELETE FROM secrets WHERE name = ?');
    for (const [profileId, byConnector] of plan) {
      for (const bySource of byConnector.values()) {
        const [chosen] = [...bySource.keys()].sort();
        for (const secret of bySource.get(chosen) ?? []) {
          if (secrets.get(profileId, secret.name) === null) {
            secrets.set(profileId, secret.name, secret.value);
          }
        }
        for (const group of bySource.values()) {
          for (const secret of group) remove.run(secret.rowName);
        }
      }
    }
  })();
  return { waitingForKey: 0 };
}

export function moveSecretsToServer(db: Database.Database) {
  const hasTable = db
    .prepare(
      "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'profile_secrets'",
    )
    .get();
  if (!hasTable) return;
  if (db.prepare('SELECT 1 FROM profile_secrets LIMIT 1').get()) {
    throw new Error(
      'Bank connector secrets are stored per profile and cannot be moved back; remove them first',
    );
  }
  db.exec('DROP TABLE profile_secrets');
}
