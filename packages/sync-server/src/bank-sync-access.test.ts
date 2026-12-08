import request from 'supertest';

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
