import express from 'express';
import request from 'supertest';

import { getAccountDb } from '#account-db';
import { hashSessionToken } from '#auth/tokens';

import { readBackupConfig } from './config';
import { generateBackupKey } from './keys';
import { createBackupsRouter } from './router';
import { readStoredBackupSettings, resolveBackupSetup } from './settings';

// The owner's backup settings in the app (M2.1), on the real account
// database. valid-token is the server owner (genericAdmin); the test adds an
// admin who is not the owner.

const NOT_OWNER = 'backupsNotOwner';
const NOT_OWNER_TOKEN = 'valid-token-backups-not-owner';

let env: NodeJS.ProcessEnv;
let changed: number;
let logged: string[];
const NOW = new Date('2026-12-01T09:30:00.000Z');

beforeAll(() => {
  const db = getAccountDb();
  db.mutate(
    "INSERT INTO users (id, user_name, display_name, enabled, owner, role) VALUES (?, 'second-admin', 'second-admin', 1, 0, 'ADMIN')",
    [NOT_OWNER],
  );
  db.mutate(
    'INSERT INTO sessions (token, expires_at, user_id) VALUES (?, -1, ?)',
    [hashSessionToken(NOT_OWNER_TOKEN), NOT_OWNER],
  );
});

afterAll(() => {
  const db = getAccountDb();
  db.mutate('DELETE FROM sessions WHERE user_id = ?', [NOT_OWNER]);
  db.mutate('DELETE FROM users WHERE id = ?', [NOT_OWNER]);
});

beforeEach(() => {
  env = {};
  changed = 0;
  logged = [];
  getAccountDb().mutate('DELETE FROM backup_settings');
});

afterAll(() => getAccountDb().mutate('DELETE FROM backup_settings'));

function app() {
  return express().use(
    createBackupsRouter({
      accountDb: () => getAccountDb().db,
      setup: () =>
        resolveBackupSetup(
          readBackupConfig(env),
          readStoredBackupSettings(getAccountDb().db),
          '/data',
        ),
      offsite: () => false,
      onChanged: () => {
        changed++;
      },
      now: () => NOW,
      log: line => logged.push(line),
    }),
  );
}

function stored() {
  return readStoredBackupSettings(getAccountDb().db);
}

describe('the owner backup settings routes', () => {
  it('start on with no key, in the data folder', async () => {
    const res = await request(app())
      .get('/settings')
      .set('x-actual-token', 'valid-token');
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      state: 'no-key',
      offBy: null,
      keyFrom: null,
      recipient: null,
      defaultFolder: true,
      offsite: false,
    });
  });

  it('save the public key the app made, and only that', async () => {
    const { recipient } = await generateBackupKey();
    const res = await request(app())
      .post('/key')
      .send({ recipient })
      .set('x-actual-token', 'valid-token');
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      state: 'on',
      keyFrom: 'app',
      recipient,
    });
    expect(stored()).toEqual({ enabled: true, recipient, keyChangedAt: null });
    expect(changed).toBe(1);
    expect(logged).toEqual([
      'Backup key saved at 2026-12-01T09:30:00.000Z by the server owner (user genericAdmin).',
    ]);
  });

  it('replace a key only when asked to, and record and log when', async () => {
    const first = await generateBackupKey();
    const second = await generateBackupKey();
    const owner = request(app());
    await owner
      .post('/key')
      .send({ recipient: first.recipient })
      .set('x-actual-token', 'valid-token');
    logged = [];

    // A second save without `replace` (a stale tab, a double click) is refused.
    const refused = await request(app())
      .post('/key')
      .send({ recipient: second.recipient })
      .set('x-actual-token', 'valid-token');
    expect(refused.status).toBe(409);
    expect(refused.body.reason).toBe('key-exists');
    expect(stored()).toMatchObject({
      recipient: first.recipient,
      keyChangedAt: null,
    });

    const replaced = await request(app())
      .post('/key')
      .send({ recipient: second.recipient, replace: true })
      .set('x-actual-token', 'valid-token');
    expect(replaced.status).toBe(200);
    expect(replaced.body.data.recipient).toBe(second.recipient);
    expect(stored()).toEqual({
      enabled: true,
      recipient: second.recipient,
      keyChangedAt: NOW.toISOString(),
    });
    expect(logged).toEqual([
      'Backup key changed at 2026-12-01T09:30:00.000Z by the server owner (user genericAdmin). Backups made before then still need the old key.',
    ]);
    for (const secret of [first, second]) {
      expect(logged.join('\n')).not.toContain(secret.recipient);
      expect(logged.join('\n')).not.toContain(secret.identity);
    }
  });

  it('refuse a private key, without storing or echoing it', async () => {
    const { identity } = await generateBackupKey();
    const res = await request(app())
      .post('/key')
      .send({ recipient: identity })
      .set('x-actual-token', 'valid-token');
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ status: 'error', reason: 'invalid-recipient' });
    expect(JSON.stringify(res.body)).not.toContain(identity);
    expect(stored().recipient).toBeNull();
    expect(changed).toBe(0);
  });

  it('turn backups off and on again', async () => {
    const off = await request(app())
      .post('/enabled')
      .send({ enabled: false })
      .set('x-actual-token', 'valid-token');
    expect(off.body.data).toMatchObject({ state: 'off', offBy: 'app' });
    expect(stored().enabled).toBe(false);
    const on = await request(app())
      .post('/enabled')
      .send({ enabled: true })
      .set('x-actual-token', 'valid-token');
    expect(on.body.data).toMatchObject({ state: 'no-key', offBy: null });
    expect(changed).toBe(2);
  });

  it('leave what the environment sets locked', async () => {
    const envKey = (await generateBackupKey()).recipient;
    env = { BACKUP: 'off', BACKUP_RECIPIENTS: envKey };
    const appKey = (await generateBackupKey()).recipient;
    const key = await request(app())
      .post('/key')
      .send({ recipient: appKey })
      .set('x-actual-token', 'valid-token');
    expect(key.status).toBe(409);
    expect(key.body.reason).toBe('key-from-env');
    const on = await request(app())
      .post('/enabled')
      .send({ enabled: true })
      .set('x-actual-token', 'valid-token');
    expect(on.status).toBe(409);
    expect(on.body.reason).toBe('off-by-env');
    expect(stored()).toEqual({
      enabled: true,
      recipient: null,
      keyChangedAt: null,
    });
    expect(changed).toBe(0);
  });

  it('refuse anyone but the server owner, an admin included, and change nothing', async () => {
    const { recipient } = await generateBackupKey();
    for (const [method, path, body] of [
      ['get', '/settings', undefined],
      ['post', '/key', { recipient }],
      ['post', '/enabled', { enabled: false }],
    ] as const) {
      const req =
        method === 'get'
          ? request(app()).get(path)
          : request(app()).post(path).send(body);
      const res = await req.set('x-actual-token', NOT_OWNER_TOKEN);
      expect(res.status).toBe(403);
      expect(res.body.reason).toBe('not-owner');
    }
    const anonymous = await request(app()).get('/settings');
    expect(anonymous.status).toBe(401);
    expect(stored()).toEqual({
      enabled: true,
      recipient: null,
      keyChangedAt: null,
    });
    expect(changed).toBe(0);
  });
});
