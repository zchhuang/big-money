import request from 'supertest';

import { getAccountDb } from '#account-db';
import { resetAuthRateLimits } from '#app-account';
import { signUp } from '#auth/service';

import { app } from './app';

// Actual's other bank-sync connectors read server-wide secrets that only the
// admin can set, so other accounts must not reach them.
describe.each([
  'gocardless',
  'simplefin',
  'pluggyai',
  'akahu',
  'enablebanking',
])('the /%s connector', connector => {
  it('refuses an account that is not the admin', async () => {
    const res = await request(app)
      .post(`/${connector}/status`)
      .set('X-Actual-Token', 'valid-token-user')
      .send({});
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ status: 'error', reason: 'not-admin' });
  });

  it('refuses a request without a session', async () => {
    const res = await request(app).post(`/${connector}/status`).send({});
    expect(res.status).toBe(401);
  });

  it('lets the admin through to the connector', async () => {
    const res = await request(app)
      .post(`/${connector}/status`)
      .set('X-Actual-Token', 'valid-token-admin')
      .send({});
    expect(res.status).not.toBe(403);
    expect(res.status).not.toBe(401);
  });
});

// The bank redirects back to these without a session, so they stay public.
describe.each([
  ['/gocardless/link', 200],
  ['/enablebanking/auth_callback', 400],
])('the public bank redirect %s', (path, status) => {
  it('answers without a session', async () => {
    const res = await request(app).get(path);
    expect(res.status).toBe(status);
  });
});

// Plaid and financial routes cost the server's Plaid account money. Sign-up
// is closed once the server has an owner, so a stranger without an invite
// cannot get a session to reach them.
describe('the server-cost routes for a stranger', () => {
  const OWNER = 'cost-owner@example.test';
  let createdOwner = false;

  beforeAll(async () => {
    resetAuthRateLimits('::ffff:127.0.0.1');
    resetAuthRateLimits('127.0.0.1');
    if (!getAccountDb().first('SELECT 1 FROM user_credentials LIMIT 1')) {
      const result = await signUp(OWNER, 'a long owner password', undefined);
      if (!('token' in result)) {
        throw new Error(`Could not create the owner: ${result.error}`);
      }
      createdOwner = true;
    }
  });

  afterAll(() => {
    if (!createdOwner) return;
    const db = getAccountDb();
    const owner = db.first(
      'SELECT user_id FROM user_credentials WHERE email = ?',
      [OWNER],
    );
    db.mutate('DELETE FROM user_credentials WHERE user_id = ?', [
      owner.user_id,
    ]);
    db.mutate('DELETE FROM sessions WHERE user_id = ?', [owner.user_id]);
    db.mutate('DELETE FROM users WHERE id = ?', [owner.user_id]);
  });

  it('cannot sign up without an invite', async () => {
    const res = await request(app)
      .post('/account/signup')
      .send({ email: 'stranger@example.test', password: 'a long password!' });
    expect(res.status).toBe(403);
    expect(res.body.reason).toBe('invite-required');
    expect(res.body.data).toBeUndefined();
  });

  it.each([
    ['post', '/plaid/link'],
    ['get', '/plaid/items'],
    ['post', '/plaid/sessions/any/complete'],
    ['post', '/plaid/items/any/accounts'],
    ['post', '/plaid/items/any/transactions'],
    ['post', '/plaid/items/any/snapshot/balances'],
    ['post', '/plaid/items/any/investment-transactions'],
    ['get', '/plaid/items/any/records/transactions'],
    ['delete', '/plaid/items/any'],
    ['post', '/financial/accounts'],
    ['post', '/financial/plan'],
  ] as const)('refuses %s %s without a session', async (method, path) => {
    const res = await request(app)[method](path).send({});
    expect(res.status).toBe(401);
  });
});

// Sign up can carry an invite code in its URL.
describe('the web app headers', () => {
  it('send no referrer', async () => {
    const res = await request(app).get('/signup');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
  });
});
