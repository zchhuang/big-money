import { randomBytes } from 'node:crypto';

import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  createProfileSecrets,
  createProfileSecretsSchema,
  moveSecretsToProfiles,
  moveSecretsToServer,
  sealWaitingSecrets,
} from './secrets';
import { addPerson, createOwnerTables } from './testing';

const key = randomBytes(32);
let db: Database.Database;

beforeEach(() => {
  db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  createOwnerTables(db);
  db.exec(`
    ALTER TABLE users ADD COLUMN user_name TEXT NOT NULL DEFAULT '';
    ALTER TABLE users ADD COLUMN owner INTEGER NOT NULL DEFAULT 0;
    CREATE TABLE secrets (name TEXT PRIMARY KEY, value BLOB);
    CREATE TABLE user_access (user_id TEXT, file_id TEXT, PRIMARY KEY (user_id, file_id));
  `);
  addPerson(db, 'ada', 'profile-ada', ['ada-home', 'ada-trip']);
  addPerson(db, 'bob', 'profile-bob', ['bob-home']);
  db.exec(
    "UPDATE users SET user_name = id; UPDATE users SET owner = 1 WHERE id = 'ada'",
  );
});
afterEach(() => db.close());

function legacy(name: string, value: string) {
  db.prepare('INSERT INTO secrets(name, value) VALUES (?, ?)').run(name, value);
}
function legacyNames() {
  return db
    .prepare<[], { name: string }>('SELECT name FROM secrets ORDER BY name')
    .all()
    .map(row => row.name);
}

describe('profile secrets', () => {
  beforeEach(() => createProfileSecretsSchema(db));

  it("keeps each profile's secrets apart and stores none in clear", () => {
    const secrets = createProfileSecrets(db, key);
    secrets.set('profile-ada', 'simplefin_accessKey', 'fixture-access-ada');

    expect(secrets.get('profile-ada', 'simplefin_accessKey')).toBe(
      'fixture-access-ada',
    );
    expect(secrets.get('profile-bob', 'simplefin_accessKey')).toBeNull();
    expect(
      JSON.stringify(db.prepare('SELECT * FROM profile_secrets').all()),
    ).not.toContain('fixture-access-ada');

    expect(secrets.reset('profile-bob', 'simplefin_accessKey')).toBe(0);
    expect(secrets.reset('profile-ada', 'simplefin_accessKey')).toBe(1);
    expect(secrets.get('profile-ada', 'simplefin_accessKey')).toBeNull();
  });

  it("will not open a value copied to another profile's row", () => {
    const secrets = createProfileSecrets(db, key);
    secrets.set('profile-ada', 'akahu_userToken', 'fixture-token');
    db.prepare(
      "INSERT INTO profile_secrets(profile_id, name, value, updated_at) SELECT 'profile-bob', name, value, updated_at FROM profile_secrets",
    ).run();

    expect(() => secrets.get('profile-bob', 'akahu_userToken')).toThrow();
  });

  it('needs the key to write or read a stored value, but not to find none', () => {
    const secrets = createProfileSecrets(db, null);
    expect(secrets.get('profile-ada', 'akahu_userToken')).toBeNull();
    expect(() =>
      secrets.set('profile-ada', 'akahu_userToken', 'fixture-token'),
    ).toThrow('profile-secrets-key-missing');

    createProfileSecrets(db, key).set(
      'profile-ada',
      'akahu_userToken',
      'fixture-token',
    );
    expect(() => secrets.get('profile-ada', 'akahu_userToken')).toThrow(
      'profile-secrets-key-missing',
    );
  });

  it("deletes a profile's secrets with the profile", () => {
    createProfileSecrets(db, key).set(
      'profile-bob',
      'gocardless_secretId',
      'fixture-id',
    );
    db.prepare("DELETE FROM profiles WHERE id = 'profile-bob'").run();
    expect(db.prepare('SELECT * FROM profile_secrets').all()).toEqual([]);
  });
});

describe('moving server and budget secrets to profiles', () => {
  it("gives server-wide secrets to the server owner and a budget's to its owner, one connector at a time", () => {
    legacy('gocardless_secretId', 'fixture-gc-id');
    legacy('gocardless_secretKey', 'fixture-gc-key');
    legacy('simplefin_token', 'fixture-sf-token-server');
    legacy('simplefin_accessKey', 'fixture-sf-access-server');
    // Ada's own budget has its own SimpleFIN pair: the server-wide pair wins
    // for her profile, and the two never mix.
    legacy('simplefin_accessKey:ada-trip', 'fixture-sf-access-ada-trip');
    // Bob's two budgets: only one pair can be his; the lowest budget id wins.
    db.prepare("INSERT INTO files(id, owner) VALUES ('bob-away', 'bob')").run();
    legacy('pluggyai_clientId:bob-home', 'fixture-pl-id-home');
    legacy('pluggyai_clientSecret:bob-home', 'fixture-pl-secret-home');
    legacy('pluggyai_clientId:bob-away', 'fixture-pl-id-away');
    legacy('pluggyai_clientSecret:bob-away', 'fixture-pl-secret-away');
    legacy('pluggyai_itemIds:bob-away', 'fixture-pl-items-away');

    moveSecretsToProfiles(db, key);

    const secrets = createProfileSecrets(db, key);
    expect(secrets.get('profile-ada', 'gocardless_secretId')).toBe(
      'fixture-gc-id',
    );
    expect(secrets.get('profile-ada', 'simplefin_accessKey')).toBe(
      'fixture-sf-access-server',
    );
    expect(secrets.get('profile-ada', 'simplefin_token')).toBe(
      'fixture-sf-token-server',
    );
    expect(secrets.get('profile-bob', 'gocardless_secretId')).toBeNull();
    expect(secrets.get('profile-bob', 'pluggyai_clientId')).toBe(
      'fixture-pl-id-away',
    );
    expect(secrets.get('profile-bob', 'pluggyai_itemIds')).toBe(
      'fixture-pl-items-away',
    );
    // Every connector secret was handed to an owner or superseded.
    expect(legacyNames()).toEqual([]);
  });

  it('removes secrets with no owner, so no later owner of the budget gets them', () => {
    db.prepare("INSERT INTO files(id, owner) VALUES ('orphan', NULL)").run();
    legacy('simplefin_accessKey:orphan', 'fixture-orphan');
    legacy('simplefin_accessKey:no-such-budget', 'fixture-missing');
    db.prepare(
      "INSERT INTO files(id, owner) VALUES ('ghost-home', 'ghost')",
    ).run();
    legacy('simplefin_accessKey:ghost-home', 'fixture-ghost');
    db.exec('UPDATE users SET owner = 0');
    legacy('akahu_userToken', 'fixture-akahu');
    legacy('unrelated', 'kept');

    expect(moveSecretsToProfiles(db, null)).toEqual({
      waitingForKey: 0,
      dropped: { shared: 0, unowned: 4 },
    });
    // The budget gets an owner, and the server one, after the migration.
    db.exec(
      "UPDATE files SET owner = 'bob' WHERE id = 'orphan'; UPDATE users SET owner = 1 WHERE id = 'bob'",
    );
    sealWaitingSecrets(db, key);
    moveSecretsToProfiles(db, key);

    expect(legacyNames()).toEqual(['unrelated']);
    expect(db.prepare('SELECT * FROM profile_secrets').all()).toEqual([]);
  });

  it("removes a budget's secret when the budget is shared with someone else", () => {
    // Bob can open Ada's trip budget, so he could have saved this pair.
    db.prepare(
      "INSERT INTO user_access(user_id, file_id) VALUES ('bob', 'ada-trip')",
    ).run();
    // Ada listed as having access to her own budget shares it with nobody.
    db.prepare(
      "INSERT INTO user_access(user_id, file_id) VALUES ('ada', 'ada-home')",
    ).run();
    legacy('simplefin_token:ada-trip', 'fixture-shared-token');
    legacy('simplefin_accessKey:ada-trip', 'fixture-shared-access');
    legacy('pluggyai_clientId:ada-home', 'fixture-own-id');

    expect(moveSecretsToProfiles(db, key).dropped).toEqual({
      shared: 2,
      unowned: 0,
    });

    const secrets = createProfileSecrets(db, key);
    expect(secrets.get('profile-ada', 'simplefin_token')).toBeNull();
    expect(secrets.get('profile-ada', 'simplefin_accessKey')).toBeNull();
    expect(secrets.get('profile-bob', 'simplefin_token')).toBeNull();
    expect(secrets.get('profile-ada', 'pluggyai_clientId')).toBe(
      'fixture-own-id',
    );
    expect(legacyNames()).toEqual([]);
  });

  it('gives server-wide secrets to the first created of two named owners', () => {
    db.exec("UPDATE users SET owner = 1 WHERE id = 'bob'");
    // An index that lists Bob, created second, first: SQLite may return rows
    // in any order without an explicit one.
    db.exec('CREATE INDEX users_by_owner ON users(owner, id DESC)');
    legacy('akahu_userToken', 'fixture-akahu');

    moveSecretsToProfiles(db, key);

    const secrets = createProfileSecrets(db, key);
    expect(secrets.get('profile-ada', 'akahu_userToken')).toBe('fixture-akahu');
    expect(secrets.get('profile-bob', 'akahu_userToken')).toBeNull();
  });

  it('runs again without change', () => {
    legacy('akahu_userToken', 'fixture-akahu');
    moveSecretsToProfiles(db, key);
    const after = db.prepare('SELECT * FROM profile_secrets').all();

    moveSecretsToProfiles(db, key);

    expect(db.prepare('SELECT * FROM profile_secrets').all()).toEqual(after);
  });

  it('holds secrets for their owner without the key, and seals them at a start with it', () => {
    legacy('akahu_userToken', 'fixture-akahu');

    expect(moveSecretsToProfiles(db, null).waitingForKey).toBe(1);
    expect(legacyNames()).toEqual([]);
    expect(db.prepare('SELECT * FROM profile_secrets').all()).toEqual([]);
    expect(sealWaitingSecrets(db, null)).toEqual({ waitingForKey: 1 });

    // Ownership was decided by the migration, not at this start.
    db.exec(
      "UPDATE users SET owner = 0; UPDATE users SET owner = 1 WHERE id = 'bob'",
    );
    expect(sealWaitingSecrets(db, key)).toEqual({ waitingForKey: 0 });

    const secrets = createProfileSecrets(db, key);
    expect(secrets.get('profile-ada', 'akahu_userToken')).toBe('fixture-akahu');
    expect(secrets.get('profile-bob', 'akahu_userToken')).toBeNull();
    expect(db.prepare('SELECT * FROM profile_secrets_waiting').all()).toEqual(
      [],
    );
  });

  it('runs without a key when there is nothing to move, and rolls back only an empty store', () => {
    moveSecretsToProfiles(db, null);
    moveSecretsToServer(db);
    moveSecretsToProfiles(db, key);
    createProfileSecrets(db, key).set('profile-ada', 'akahu_appToken', 'x');
    expect(() => moveSecretsToServer(db)).toThrow();

    db.exec('DELETE FROM profile_secrets');
    legacy('akahu_userToken', 'fixture-akahu');
    moveSecretsToProfiles(db, null);
    expect(() => moveSecretsToServer(db)).toThrow();
  });
});
