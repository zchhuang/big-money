import { randomBytes } from 'node:crypto';

import request from 'supertest';

import { getAccountDb } from '#account-db';

import { app } from './app';

// The assembled server with its vault key and no Plaid (backups only): the
// owner still sets up a phone and how alerts reach them. Invented fixture
// data only; nothing is sent to Bark.
const TOKEN = 'valid-token-admin';

function clear() {
  getAccountDb().mutate('DELETE FROM alert_channels');
  getAccountDb().mutate('DELETE FROM alert_person_settings');
  getAccountDb().mutate('DELETE FROM alert_profile_settings');
}

beforeEach(() => {
  clear();
  vi.stubEnv('PLAID_ENABLED', '');
  vi.stubEnv('PLAID_ENCRYPTION_KEY', randomBytes(32).toString('base64'));
});
afterEach(() => {
  vi.unstubAllEnvs();
  clear();
});

function settings() {
  return request(app).get('/alerts/settings').set('x-actual-token', TOKEN);
}

function change(body: object) {
  return request(app)
    .patch('/alerts/settings')
    .set('x-actual-token', TOKEN)
    .send(body);
}

describe('alerts on a server without Plaid', () => {
  it('loads and saves what the phone settings need', async () => {
    const plaid = await request(app)
      .get('/plaid/status')
      .set('x-actual-token', TOKEN);
    expect(plaid.body.data?.enabled ?? false).toBe(false);

    const loaded = await settings();
    expect(loaded.status).toBe(200);
    expect(loaded.body.data.person).toMatchObject({
      quietHours: { start: '22:00', end: '07:00' },
      lockScreen: 'detailed',
    });

    const saved = await change({
      person: {
        timezone: 'America/Chicago',
        quietHours: { start: '23:00', end: '08:00' },
        lockScreen: 'generic',
      },
    });
    expect(saved.status).toBe(200);
    expect((await settings()).body.data.person).toMatchObject({
      timezone: 'America/Chicago',
      quietHours: { start: '23:00', end: '08:00' },
      lockScreen: 'generic',
    });

    const added = await request(app)
      .post('/alerts/channels')
      .set('x-actual-token', TOKEN)
      .send({
        target: 'DEVICENOPLAID',
        label: 'Fixture Phone',
        appUrl: 'https://bm.test',
      });
    expect(added.status).toBe(200);
    const phones = await request(app)
      .get('/alerts/channels')
      .set('x-actual-token', TOKEN);
    expect(phones.body.data).toEqual([
      expect.objectContaining({ label: 'Fixture Phone', state: 'pending' }),
    ]);
  });

  it('refuses a low-balance limit, with no account to set it on', async () => {
    const res = await change({
      profile: {
        'balance.low': {
          enabled: true,
          accounts: [
            {
              accountId: 'acct-none',
              threshold: { code: 'USD', scale: 2, minor: '50000' },
            },
          ],
        },
      },
    });
    expect(res.status).toBe(400);
    expect(res.body.reason).toMatch(/^invalid-alert-/);
    expect(getAccountDb().all('SELECT * FROM alert_profile_settings')).toEqual(
      [],
    );
  });

  it('is off without the vault key', async () => {
    vi.stubEnv('PLAID_ENCRYPTION_KEY', '');
    for (const path of ['/alerts/settings', '/alerts/channels']) {
      const res = await request(app).get(path).set('x-actual-token', TOKEN);
      expect(res.status).toBe(503);
      expect(res.body.reason).toBe('alerts-disabled');
    }
  });
});
