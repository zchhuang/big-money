import fs from 'node:fs';

import {
  create,
  fromBinary,
  MessageEnvelopeSchema,
  SyncRequestSchema,
  SyncResponseSchema,
  toBinary,
} from '@actual-app/crdt';
import request from 'supertest';

import { getAccountDb } from '#account-db';
import { handlers as accountApp, resetAuthRateLimits } from '#app-account';
import { handlers as enableBankingApp } from '#app-enablebanking/app-enablebanking';
import { handlers as goCardlessApp } from '#app-gocardless/app-gocardless';
import { handlers as pluggyApp } from '#app-pluggyai/app-pluggyai';
import { handlers as simpleFinApp } from '#app-simplefin/app-simplefin';
import { changePassword, resetPassword, signUp } from '#auth/service';
import { getPathForGroupFile, getPathForUserFile } from '#util/paths';

import { app } from './app';
import { handlers as akahuApp } from './app-akahu/app-akahu';
import { handlers as secretApp } from './app-secrets';
import { handlers as syncApp } from './app-sync';
import { MAX_READ_KEYS, READ_KEY_PREFIX } from './read-keys/models';

const SESSION = 'valid-token-user';
const PASSWORD = 'correct horse battery';
const REFUSED = { status: 'error', reason: 'read-only-key' };

const fileIds: string[] = [];

function makeKey(name = 'Claude', session = SESSION) {
  return request(app)
    .post('/account/read-keys')
    .set('X-Actual-Token', session)
    .send({ name });
}

async function readKey(session = SESSION): Promise<string> {
  const res = await makeKey('Claude', session);
  expect(res.status).toBe(200);
  return res.body.data.key;
}

function list(session = SESSION) {
  return request(app).get('/account/read-keys').set('X-Actual-Token', session);
}

/** A budget of `genericUser`, with one change already on the server. */
async function makeBudget() {
  const fileId = `read-key-${crypto.randomUUID()}`;
  const upload = await request(app)
    .post('/sync/upload-user-file')
    .set('X-Actual-Token', SESSION)
    .set('X-Actual-File-Id', fileId)
    .set('X-Actual-Name', 'Fixture budget')
    .set('X-Actual-Format', '2')
    .set('Content-Type', 'application/encrypted-file')
    .send(Buffer.from('fixture budget file'));
  expect(upload.status).toBe(200);
  fileIds.push(fileId);
  const budget = { fileId, groupId: upload.body.groupId as string };
  const pushed = await sync(SESSION, budget, [change('0001')]);
  expect(pushed.status).toBe(200);
  return budget;
}

function change(counter: string) {
  return create(MessageEnvelopeSchema, {
    timestamp: `2026-01-01T00:00:00.000Z-${counter}-0123456789ABCDEF`,
    isEncrypted: false,
    content: new Uint8Array([1, 2, 3]),
  });
}

function sync(
  token: string,
  { fileId, groupId }: { fileId: string; groupId: string },
  messages: ReturnType<typeof change>[] = [],
) {
  const body = toBinary(
    SyncRequestSchema,
    create(SyncRequestSchema, {
      fileId,
      groupId,
      keyId: '',
      since: '1970-01-01T00:00:00.000Z-0000-0000000000000000',
      messages,
    }),
  );
  return request(app)
    .post('/sync/sync')
    .set('X-Actual-Token', token)
    .set('Content-Type', 'application/actual-sync')
    .responseType('blob')
    .send(Buffer.from(body));
}

type Layer = {
  route?: { path: string; methods: Record<string, boolean> };
  handle?: { name?: string; stack?: Layer[] };
  match: (path: string) => boolean;
  path?: string;
};

// Where `app.ts` mounts its routers. A new one has to be added here, which
// makes whoever adds it see that a read key must not open it.
// Express hides the routes of a mounted app, so those are given here.
const MOUNTS: [string, unknown?][] = [
  ['/plaid/webhook'],
  ['/sync', syncApp],
  ['/account', accountApp],
  ['/gocardless', goCardlessApp],
  ['/simplefin', simpleFinApp],
  ['/pluggyai', pluggyApp],
  ['/akahu', akahuApp],
  ['/enablebanking', enableBankingApp],
  ['/secret', secretApp],
  ['/plaid'],
  ['/backups'],
  ['/financial'],
  ['/alerts'],
  ['/inference'],
  ['/market-data'],
  // Closed to read keys: the overview refreshes what it shows, and readers
  // see equity's value through /financial/portfolio. Documents stay the
  // owner's.
  ['/equity'],
];

function stackOf(mounted: unknown) {
  return (mounted as { router: { stack: Layer[] } }).router.stack;
}

function isMount(layer: Layer) {
  return !!layer.handle?.stack || layer.handle?.name === 'mounted_app';
}

function layersAt(mount: string) {
  return topLayers.filter(
    layer => isMount(layer) && layer.match(mount) && layer.path === mount,
  );
}

function routesOf(stack: Layer[], prefix: string): [string, string][] {
  return stack.flatMap((layer): [string, string][] => {
    if (layer.route) {
      const path = layer.route.path.replace(/:\w+/g, 'some-id');
      return Object.keys(layer.route.methods).map(method => [
        method.toUpperCase(),
        (prefix + path).replace(/(.)\/$/, '$1'),
      ]);
    }
    const inner = layer.handle?.stack;
    if (!inner) return [];
    // Only /account/read-keys is mounted below another router.
    const nested = layer.match('/read-keys') && layer.path === '/read-keys';
    return routesOf(inner, nested ? `${prefix}/read-keys` : prefix);
  });
}

const topLayers = stackOf(app);

// Open to anyone, with or without a key: signing in, what the sign-in screen
// asks, and what a bank or Plaid calls.
const PUBLIC = new Set([
  'GET /account/needs-bootstrap',
  'GET /account/login-methods',
  'POST /account/bootstrap',
  'POST /account/signup',
  'POST /account/login',
  'POST /account/logout',
  'POST /plaid/webhook',
  'GET /gocardless/link',
  'GET /enablebanking/auth_callback',
]);

const OPENED = new Set([
  'GET /account/validate',
  'GET /sync/list-user-files',
  'GET /sync/get-user-file-info',
  'GET /sync/download-user-file',
  'POST /sync/user-get-key',
  'POST /sync/sync',
  'POST /financial/accounts',
  'POST /financial/portfolio/overview',
  'POST /financial/portfolio/holdings',
  'GET /plaid/freshness',
  'POST /market-data/search',
  'POST /market-data/history',
]);

beforeEach(() => {
  resetAuthRateLimits('127.0.0.1');
  resetAuthRateLimits('::ffff:127.0.0.1');
  getAccountDb().mutate('DELETE FROM read_keys');
});

afterAll(() => {
  const db = getAccountDb();
  db.mutate('DELETE FROM read_keys');
  for (const fileId of fileIds) {
    db.mutate('DELETE FROM files WHERE id = ?', [fileId]);
    fs.rmSync(getPathForUserFile(fileId as never), { force: true });
  }
});

describe('making a read key', () => {
  it('shows the key once and stores only its hash', async () => {
    const key = await readKey();
    expect(key.startsWith(READ_KEY_PREFIX)).toBe(true);

    const listed = await list();
    expect(listed.body.data.keys).toEqual([
      {
        id: expect.any(String),
        name: 'Claude',
        createdAt: expect.any(Number),
        lastUsedAt: null,
      },
    ]);
    const stored = JSON.stringify(
      getAccountDb().all('SELECT * FROM read_keys'),
    );
    expect(stored).not.toContain(key);
    expect(stored).not.toContain(key.slice(READ_KEY_PREFIX.length));
  });

  it('needs a session, a name, and room for one more', async () => {
    expect(
      (await request(app).post('/account/read-keys').send({})).status,
    ).toBe(401);
    for (const name of ['', '   ', 'x'.repeat(61)]) {
      const res = await makeKey(name);
      expect([res.status, res.body.reason]).toEqual([
        400,
        'invalid-read-key-name',
      ]);
    }
    for (let i = 0; i < MAX_READ_KEYS; i++) await readKey();
    const res = await makeKey();
    expect([res.status, res.body.reason]).toEqual([409, 'too-many-read-keys']);
  });

  it("neither lists nor removes another person's key", async () => {
    await readKey();
    const [{ id }] = (await list()).body.data.keys;
    expect((await list('valid-token-admin')).body.data.keys).toEqual([]);
    const res = await request(app)
      .delete(`/account/read-keys/${id}`)
      .set('X-Actual-Token', 'valid-token-admin');
    expect(res.status).toBe(404);
    expect((await list()).body.data.keys).toHaveLength(1);
  });
});

describe('what a read key opens', () => {
  it('reads the budget and takes the changes others made', async () => {
    const budget = await makeBudget();
    const key = await readKey();

    const files = await request(app)
      .get('/sync/list-user-files')
      .set('X-Actual-Token', key);
    const file = files.body.data.find(
      (row: { fileId: string }) => row.fileId === budget.fileId,
    );
    expect(file).toMatchObject({ name: 'Fixture budget', usersWithAccess: [] });

    const download = await request(app)
      .get('/sync/download-user-file')
      .set('X-Actual-Token', key)
      .set('X-Actual-File-Id', budget.fileId)
      .responseType('blob');
    expect(download.status).toBe(200);
    expect(download.body.toString()).toBe('fixture budget file');

    const synced = await sync(key, budget);
    expect(synced.status).toBe(200);
    expect(
      fromBinary(SyncResponseSchema, new Uint8Array(synced.body)).messages,
    ).toHaveLength(1);
    expect((await list()).body.data.keys[0].lastUsedAt).toEqual(
      expect.any(Number),
    );
  });

  it("does not open another person's budget", async () => {
    const budget = await makeBudget();
    const key = await readKey('valid-token-admin');
    expect((await sync(key, budget)).status).toBe(403);
  });

  it('learns nothing about the sign-in or the server settings', async () => {
    const res = await request(app)
      .get('/account/validate')
      .set('X-Actual-Token', await readKey());
    expect(res.body.data).toEqual({
      validated: true,
      readOnly: true,
      userId: 'genericUser',
      loginMethod: 'read-key',
    });
  });

  it('refuses changes to a budget, and keeps none of them', async () => {
    const budget = await makeBudget();
    const res = await sync(await readKey(), budget, [change('0002')]);
    expect(res.status).toBe(403);
    expect(JSON.parse(res.body.toString())).toEqual(REFUSED);

    const after = await sync(SESSION, budget);
    expect(
      fromBinary(SyncResponseSchema, new Uint8Array(after.body)).messages,
    ).toHaveLength(1);
    expect(fs.existsSync(getPathForGroupFile(budget.groupId as never))).toBe(
      true,
    );
  });

  it('knows every router the server mounts', () => {
    const known = new Set(MOUNTS.flatMap(([mount]) => layersAt(mount)));
    expect(known.size).toBeGreaterThanOrEqual(MOUNTS.length);
    expect(
      topLayers.filter(isMount).filter(layer => !known.has(layer)),
    ).toEqual([]);
  });

  it('is refused by every other route of the server', async () => {
    const key = await readKey();
    const routes = new Set(
      MOUNTS.flatMap(([mount, mounted]) =>
        (mounted
          ? routesOf(stackOf(mounted), mount)
          : layersAt(mount).flatMap(layer =>
              routesOf(layer.handle?.stack ?? [], mount),
            )
        ).map(([method, path]) => `${method} ${path}`),
      ),
    );
    for (const opened of [...OPENED, ...PUBLIC]) {
      expect(routes).toContain(opened);
    }
    // A wrong walk of the routers would pass for lack of routes to ask.
    for (const known of [
      'POST /sync/upload-user-file',
      'POST /sync/delete-user-file',
      'POST /account/change-password',
      'POST /account/read-keys',
      'DELETE /account/read-keys/some-id',
      'GET /plaid/status',
      'GET /plaid/connections',
      'POST /financial/accounts/some-id/map',
      'PATCH /inference/settings',
      'POST /backups/key',
      'POST /equity/overview',
      'POST /equity/documents/get',
      'POST /equity/companies/save',
    ]) {
      expect(routes).toContain(known);
    }

    const answered: string[] = [];
    for (const route of routes) {
      if (OPENED.has(route) || PUBLIC.has(route)) continue;
      const [method, path] = route.split(' ');
      const res = await request(app)
        [method.toLowerCase() as 'get'](path)
        .set('X-Actual-Token', key)
        .send(method === 'GET' ? undefined : {});
      if (res.status !== 403 || res.body.reason !== 'read-only-key') {
        answered.push(`${route}: ${res.status}`);
      }
    }
    expect(answered).toEqual([]);
  });
});

describe('ending a read key', () => {
  async function works(key: string) {
    const res = await request(app)
      .get('/account/validate')
      .set('X-Actual-Token', key);
    return res.status === 200;
  }

  it('stops at once when its owner removes it', async () => {
    const key = await readKey();
    const other = await readKey();
    const [{ id }] = (await list()).body.data.keys;
    const res = await request(app)
      .delete(`/account/read-keys/${id}`)
      .set('X-Actual-Token', SESSION);
    expect(res.status).toBe(200);
    const working = [await works(key), await works(other)].filter(Boolean);
    expect(working).toHaveLength(1);
  });

  it('cannot be ended or extended by the key itself', async () => {
    const key = await readKey();
    await request(app).post('/account/logout').send({ token: key });
    expect(await works(key)).toBe(true);
  });

  it('stops while its owner is disabled', async () => {
    const key = await readKey();
    const db = getAccountDb();
    db.mutate("UPDATE users SET enabled = 0 WHERE id = 'genericUser'");
    expect(await works(key)).toBe(false);
    db.mutate("UPDATE users SET enabled = 1 WHERE id = 'genericUser'");
  });

  it('stops when the password is changed or reset', async () => {
    const email = `read-key-${Date.now()}@example.com`;
    const signedUp = await signUp(email, PASSWORD, undefined, undefined);
    if ('error' in signedUp) throw new Error(signedUp.error);
    const changed = await readKey(signedUp.token);
    const { userId } = (
      await request(app).get('/account/validate').set('X-Actual-Token', changed)
    ).body.data;
    const next = await changePassword(userId, PASSWORD, `${PASSWORD} 2`);
    if ('error' in next) throw new Error(next.error);
    expect(await works(changed)).toBe(false);

    const reset = await readKey(next.token);
    expect(await works(reset)).toBe(true);
    await resetPassword(email, `${PASSWORD} 3`);
    expect(await works(reset)).toBe(false);

    const db = getAccountDb();
    db.mutate('DELETE FROM user_credentials WHERE user_id = ?', [userId]);
    db.mutate('DELETE FROM sessions WHERE user_id = ?', [userId]);
  });
});
