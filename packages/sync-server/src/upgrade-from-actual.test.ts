import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { load } from 'migrate';
import request from 'supertest';

import { loadMigrationModules } from './migrations';

// The first Big Money migration. Everything before it is stock Actual.
const FIRST_BIG_MONEY_MIGRATION = '1794434400000';
const SHARED_PASSWORD = 'old shared server password';
const PASSWORD = 'correct horse battery';

const loaders = import.meta.glob<{
  up: () => Promise<void> | void;
  down: () => Promise<void> | void;
}>('../migrations/*.{ts,js}');

let dataDir: string;

function migrate(stateStore: string, names: (name: string) => boolean) {
  return loadMigrationModules(
    Object.fromEntries(
      Object.entries(loaders).filter(([path]) =>
        names(path.slice(path.lastIndexOf('/') + 1)),
      ),
    ),
  ).then(
    migrations =>
      new Promise<void>((resolve, reject) => {
        load({ stateStore, migrations }, (err, set) => {
          if (err) return reject(err);
          set.up(upErr => (upErr ? reject(upErr) : resolve()));
        });
      }),
  );
}

beforeEach(() => {
  // A server of its own, apart from the database the other tests share.
  dataDir = mkdtempSync(join(tmpdir(), 'bm-upgrade-'));
  vi.stubEnv('ACTUAL_DATA_DIR', dataDir);
  vi.stubEnv('ACTUAL_SERVER_FILES', dataDir);
  vi.resetModules();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
  rmSync(dataDir, { recursive: true, force: true });
});

describe('upgrading a stock Actual server', () => {
  it("lets the first sign-up claim the shared-password user's budgets and no one else's", async () => {
    const stateStore = join(dataDir, '.migrate');
    const stock = (name: string) => name < FIRST_BIG_MONEY_MIGRATION;

    // 1. A server as stock Actual leaves it: its migrations, its password
    // bootstrap, a budget uploaded by the shared user, and a live session.
    await migrate(stateStore, stock);
    const accountDb = await import('#account-db');
    const bootstrapped = await accountDb.bootstrap({
      password: SHARED_PASSWORD,
    });
    expect(bootstrapped).not.toHaveProperty('error');
    const db = accountDb.getAccountDb();
    const anonymous = db.first(
      "SELECT id FROM users WHERE user_name = '' AND owner = 1",
    );
    db.mutate(
      "INSERT INTO files (id, group_id, sync_version, name, deleted, owner) VALUES ('stock-budget', 'stock-group', 2, 'Household', 0, ?)",
      [anonymous.id],
    );
    db.mutate(
      "INSERT INTO sessions (token, expires_at, user_id, auth_method) VALUES ('stock-raw-token', -1, ?, 'password')",
      [anonymous.id],
    );

    // 2. Big Money's migrations on top.
    await migrate(stateStore, () => true);
    expect(accountDb.getSession('stock-raw-token')).toBeFalsy();

    // 3. The first sign-up proves the shared password and takes over.
    const { handlers: accountApp } = await import('#app-account');
    const { canAccessActiveFile } = await import('#services/user-service');
    const status = await request(accountApp).get('/needs-bootstrap');
    expect(status.body.data).toMatchObject({
      hasAccounts: false,
      needsClaim: true,
      needsOperator: false,
    });
    const claimed = await request(accountApp).post('/signup').send({
      email: 'ada@example.com',
      password: PASSWORD,
      legacyPassword: SHARED_PASSWORD,
    });
    expect(claimed.statusCode).toBe(200);
    const owner = db.first(
      "SELECT user_id FROM user_credentials WHERE email = 'ada@example.com'",
    );
    expect(owner.user_id).toBe(anonymous.id);
    expect(canAccessActiveFile('stock-budget', owner.user_id)).toBe(true);
    expect(
      db.first("SELECT 1 AS present FROM auth WHERE method = 'password'"),
    ).toBeFalsy();

    // 4. A later sign-up, with an invite, is an ordinary account that cannot
    // reach it.
    const { createInvite } = await import('#auth/service');
    const other = await request(accountApp)
      .post('/signup')
      .send({
        email: 'bob@example.com',
        password: PASSWORD,
        invite: createInvite({}).token,
      });
    expect(other.statusCode).toBe(200);
    const bob = db.first(
      "SELECT users.id, users.role FROM users JOIN user_credentials ON user_credentials.user_id = users.id WHERE email = 'bob@example.com'",
    );
    expect(bob.role).toBe('BASIC');
    expect(canAccessActiveFile('stock-budget', bob.id)).toBe(false);
  });

  it('refuses a claim on a server that moved from the shared password to OpenID', async () => {
    const stateStore = join(dataDir, '.migrate');
    // Stock Actual's usual path: bootstrap a password, upload a budget, then
    // enable OpenID. That keeps the password row (inactive) and the shared
    // user, and the first OpenID login becomes an admin owning the budgets.
    await migrate(stateStore, name => name < FIRST_BIG_MONEY_MIGRATION);
    const accountDb = await import('#account-db');
    expect(
      await accountDb.bootstrap({ password: SHARED_PASSWORD }),
    ).not.toHaveProperty('error');
    const db = accountDb.getAccountDb();
    const anonymous = db.first(
      "SELECT id FROM users WHERE user_name = '' AND owner = 1",
    );
    db.mutate(
      "INSERT INTO files (id, group_id, sync_version, name, deleted, owner) VALUES ('oid-budget', 'oid-group', 2, 'Household', 0, ?)",
      [anonymous.id],
    );
    // What stock enableOpenID runs (accounts/openid.ts), without the provider.
    db.transaction(() => {
      db.mutate("DELETE FROM auth WHERE method = 'openid'");
      db.mutate('UPDATE auth SET active = 0');
      db.mutate(
        "INSERT INTO auth (method, display_name, extra_data, active) VALUES ('openid', 'OpenID', '{}', 1)",
      );
    });
    db.mutate(
      "INSERT INTO users (id, user_name, display_name, enabled, owner, role) VALUES ('oid-owner', 'owner@idp.example', 'Owner', 1, 1, 'ADMIN')",
    );
    db.mutate("UPDATE files SET owner = 'oid-owner' WHERE owner = ?", [
      anonymous.id,
    ]);

    await migrate(stateStore, () => true);
    const { handlers: accountApp } = await import('#app-account');
    const status = await request(accountApp).get('/needs-bootstrap');
    const res = await request(accountApp).post('/signup').send({
      email: 'claimer@example.com',
      password: PASSWORD,
      legacyPassword: SHARED_PASSWORD,
    });

    expect(status.body.data).toMatchObject({
      needsClaim: false,
      needsOperator: true,
    });
    expect(res.statusCode).toBe(403);
    expect(res.body.reason).toBe('needs-operator');
    expect(db.first('SELECT 1 AS present FROM user_credentials')).toBeFalsy();
    // The shared user was not taken over.
    expect(
      db.first('SELECT user_name FROM users WHERE id = ?', [anonymous.id]),
    ).toEqual({ user_name: '' });
  });

  it('refuses sign-up on a server stock Actual set up with OpenID', async () => {
    await migrate(join(dataDir, '.migrate'), () => true);
    const accountDb = await import('#account-db');
    // What stock Actual's OpenID bootstrap stores, without the provider call.
    const db = accountDb.getAccountDb();
    db.mutate(
      "INSERT INTO auth (method, display_name, extra_data, active) VALUES ('openid', 'OpenID', '{}', 1)",
    );
    db.mutate(
      "INSERT INTO users (id, user_name, display_name, enabled, owner, role) VALUES ('openid-owner', 'owner@example.com', 'Owner', 1, 1, 'ADMIN')",
    );

    const { handlers: accountApp } = await import('#app-account');
    const res = await request(accountApp)
      .post('/signup')
      .send({ email: 'stranger@example.com', password: PASSWORD });

    expect(res.statusCode).toBe(403);
    expect(res.body.reason).toBe('needs-operator');
    expect(db.first('SELECT 1 AS present FROM user_credentials')).toBeFalsy();
  });
});
