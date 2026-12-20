import type Database from 'better-sqlite3';

import { sealContext } from '#plaid/store';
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
  // Market data (W5.8): each is a credential of its own provider.
  marketdata: ['tiingo_apiKey', 'alphavantage_apiKey'],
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
    -- Old secrets already given to a profile by the migration, kept as they
    -- were stored before (not sealed) until a start with the server key.
    CREATE TABLE IF NOT EXISTS profile_secrets_waiting (
      profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      value TEXT NOT NULL,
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
      const sealing = requireVault();
      // While old secrets wait for the key, a value sealed with a different
      // key would later pass for the right one and cost them.
      if (key && countWaiting(db) > 0 && !keyOpensSealedData(db, key)) {
        throw new Error('profile-secrets-key-mismatch');
      }
      const sealed = sealing.seal(value, context(profileId, name));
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
  if (!hasTable(db, 'secrets')) return [];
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

function hasTable(db: Database.Database, name: string) {
  return !!db
    .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(name);
}

// Before W6.1 slice 2 a connector's secrets were server-wide (only the admin
// could use them) or, for SimpleFIN and Pluggy, kept for one budget. The
// migration decides once where each goes, and nothing decides again later:
// - server-wide ones go to the server owner (the first named owner, then the
//   first created), a budget's to the budget's owner;
// - a budget's secret is dropped when the budget has no existing owner, or is
//   shared with anyone else through `user_access`: a collaborator could have
//   saved it, and it must not become the owner's credential;
// - a profile gets one credential per connector, never a mix: server-wide
//   first, then the lowest budget id; the others are dropped (superseded).
// With the key each is sealed into `profile_secrets`; without it each waits,
// already given to its profile, in `profile_secrets_waiting` until a start
// with the key (`sealWaitingSecrets`). Atomic; a rerun changes nothing.
export function moveSecretsToProfiles(
  db: Database.Database,
  key: Buffer | null,
): {
  waitingForKey: number;
  dropped: { shared: number; unowned: number; superseded: number };
} {
  return db.transaction(() => {
    createProfileSecretsSchema(db);
    const dropped = { shared: 0, unowned: 0, superseded: 0 };
    const legacy = legacySecrets(db);
    if (legacy.length === 0) {
      return { waitingForKey: countWaiting(db), dropped };
    }
    const profiles = createProfileService(db);
    const serverOwner =
      db
        .prepare<[], { id: string }>(
          "SELECT id FROM users WHERE owner = 1 ORDER BY user_name = '', rowid LIMIT 1",
        )
        .get()?.id ?? null;
    const sharing = hasTable(db, 'user_access')
      ? db.prepare<[string, string]>(
          'SELECT 1 FROM user_access WHERE file_id = ? AND user_id <> ?',
        )
      : null;
    const isPerson = db.prepare<[string]>('SELECT 1 FROM users WHERE id = ?');
    const fileOwner = db.prepare<[string], { owner: string | null }>(
      'SELECT owner FROM files WHERE id = ?',
    );

    // profile → connector → source ('' = server-wide) → secrets
    const plan = new Map<string, Map<Connector, Map<string, LegacySecret[]>>>();
    for (const secret of legacy) {
      const owner =
        secret.fileId === null
          ? serverOwner
          : (fileOwner.get(secret.fileId)?.owner ?? null);
      if (!owner || !isPerson.get(owner)) {
        dropped.unowned++;
        continue;
      }
      if (secret.fileId !== null && sharing?.get(secret.fileId, owner)) {
        dropped.shared++;
        continue;
      }
      const profileId = profiles.ensurePersonalProfile(owner);
      const byConnector = plan.get(profileId) ?? new Map();
      plan.set(profileId, byConnector);
      const bySource = byConnector.get(secret.connector) ?? new Map();
      byConnector.set(secret.connector, bySource);
      const source = secret.fileId ?? '';
      bySource.set(source, [...(bySource.get(source) ?? []), secret]);
    }

    const secrets = key ? createProfileSecrets(db, key) : null;
    const wait = db.prepare(
      'INSERT OR IGNORE INTO profile_secrets_waiting(profile_id, name, value) VALUES (?, ?, ?)',
    );
    for (const [profileId, byConnector] of plan) {
      for (const bySource of byConnector.values()) {
        const [chosen, ...others] = [...bySource.keys()].sort();
        for (const source of others) {
          dropped.superseded += bySource.get(source)?.length ?? 0;
        }
        for (const secret of bySource.get(chosen) ?? []) {
          if (!secrets) {
            wait.run(profileId, secret.name, secret.value);
          } else if (secrets.get(profileId, secret.name) === null) {
            secrets.set(profileId, secret.name, secret.value);
          }
        }
      }
    }
    // Every connector secret is now given to a profile or dropped.
    const remove = db.prepare('DELETE FROM secrets WHERE name = ?');
    for (const secret of legacy) remove.run(secret.rowName);
    return { waitingForKey: countWaiting(db), dropped };
  })();
}

function countWaiting(db: Database.Database) {
  if (!hasTable(db, 'profile_secrets_waiting')) return 0;
  return db
    .prepare<[], { count: number }>(
      'SELECT count(*) AS count FROM profile_secrets_waiting',
    )
    .get()!.count;
}

// At startup: seals the secrets the migration gave to profiles while the
// server had no key. Decides no owners. Returns how many still wait.
export function sealWaitingSecrets(
  db: Database.Database,
  key: Buffer | null,
): { waitingForKey: number; wrongKey?: true } {
  if (!hasTable(db, 'profile_secrets_waiting')) return { waitingForKey: 0 };
  if (!key) return { waitingForKey: countWaiting(db) };
  // A valid key that is not the one the server's data is sealed with would
  // seal these where nothing can open them, and they exist nowhere else.
  if (countWaiting(db) > 0 && !keyOpensSealedData(db, key)) {
    return { waitingForKey: countWaiting(db), wrongKey: true };
  }
  db.transaction(() => {
    const secrets = createProfileSecrets(db, key);
    const rows = db
      .prepare<[], { profile_id: string; name: string; value: string }>(
        'SELECT profile_id, name, value FROM profile_secrets_waiting',
      )
      .all();
    for (const row of rows) {
      if (secrets.get(row.profile_id, row.name) === null) {
        secrets.set(row.profile_id, row.name, row.value);
      }
    }
    db.exec('DELETE FROM profile_secrets_waiting');
  })();
  return { waitingForKey: 0 };
}

// Whether the key opens what the server already sealed: the oldest profile
// secret and the oldest Plaid access token, each when there is one. Oldest,
// because saving under a wrong key is refused while secrets wait (see `set`),
// so a newer value could be sealed with the wrong key but the oldest cannot.
export function keyOpensSealedData(db: Database.Database, key: Buffer) {
  const vault = createVault(key);
  const secret = hasTable(db, 'profile_secrets')
    ? db
        .prepare<[], { profile_id: string; name: string; value: string }>(
          'SELECT profile_id, name, value FROM profile_secrets ORDER BY rowid LIMIT 1',
        )
        .get()
    : undefined;
  const item =
    hasTable(db, 'plaid_items') &&
    db
      .prepare(
        "SELECT 1 FROM pragma_table_info('plaid_items') WHERE name = 'profile_id'",
      )
      .get()
      ? db
          .prepare<[], { profile_id: string; id: string; token: string }>(
            'SELECT profile_id, id, token FROM plaid_items ORDER BY rowid LIMIT 1',
          )
          .get()
      : undefined;
  try {
    if (secret) {
      vault.open(secret.value, context(secret.profile_id, secret.name));
    }
    if (item) {
      vault.open(item.token, sealContext(item.profile_id, item.id, 'token'));
    }
    return true;
  } catch {
    return false;
  }
}

export function moveSecretsToServer(db: Database.Database) {
  if (!hasTable(db, 'profile_secrets')) return;
  if (
    db.prepare('SELECT 1 FROM profile_secrets LIMIT 1').get() ||
    countWaiting(db) > 0
  ) {
    throw new Error(
      'Bank connector secrets are stored per profile and cannot be moved back; remove them first',
    );
  }
  db.exec(
    'DROP TABLE IF EXISTS profile_secrets_waiting; DROP TABLE profile_secrets',
  );
}
