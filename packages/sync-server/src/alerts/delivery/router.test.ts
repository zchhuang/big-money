import { randomBytes } from 'node:crypto';

import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { getAccountDb, isAdmin } from '#account-db';
import { createAlertDelivery } from '#alerts/index';
import { createVault } from '#plaid/vault';
import { createProfileService } from '#profiles/service';

import type { BarkTransport } from './bark';
import { createDeliveryRouter } from './router';
import type { OpenDelivery } from './router';

// `/alerts/channels` over HTTP: each person sees and acts on only their own
// phones, and a channel's keys are answered once. Bark itself is the one
// thing faked, at the network edge. Invented fixture data only.
const vault = createVault(randomBytes(32));
// valid-token signs in as genericAdmin, valid-token-user as genericUser.
const profiles = createProfileService(getAccountDb().db);
const ME = profiles.ensurePersonalProfile('genericAdmin');
const THEM = profiles.ensurePersonalProfile('genericUser');

let pushes: { url: string; body: Record<string, unknown> }[] = [];
const bark: BarkTransport = async (url, body) => {
  pushes.push({ url, body: { ...body } });
  return { status: 200, body: { code: 200, message: 'success' } };
};

const open: OpenDelivery = profileId =>
  createAlertDelivery(getAccountDb().db, vault, profileId, {
    enqueue: () => undefined,
    onChannelGone: () => undefined,
    transport: bark,
  });

function app(openDelivery: OpenDelivery = open) {
  return express().use(express.json()).use(createDeliveryRouter(openDelivery));
}

async function add(token: string, target: string) {
  return request(app())
    .post('/channels')
    .set('x-actual-token', token)
    .send({ target, label: 'Fixture Phone', appUrl: 'https://bm.test/x' });
}

function stored() {
  const rows: { id: string; profile_id: string; state: string }[] =
    getAccountDb().all(
      'SELECT id, profile_id, state FROM alert_channels WHERE profile_id IN (?, ?) ORDER BY profile_id',
      [ME, THEM],
    );
  return rows;
}

// The shared fixture makes both people owners; here only genericAdmin is.
beforeEach(() => {
  getAccountDb().mutate("UPDATE users SET owner = 0 WHERE id = 'genericUser'");
});
afterEach(() => {
  getAccountDb().mutate("UPDATE users SET owner = 1 WHERE id = 'genericUser'");
  pushes = [];
  getAccountDb().mutate(
    'DELETE FROM alert_channels WHERE profile_id IN (?, ?)',
    [ME, THEM],
  );
});

describe('/alerts/channels', () => {
  it('adds a phone, answers its key once, and lists it without keys', async () => {
    const made = await add('valid-token', 'https://api.day.app/DEVICEME1');
    expect(made.status).toBe(200);
    expect(made.headers['cache-control']).toBe('no-store');
    const { channel, secret } = made.body.data;
    expect(secret).toEqual({
      algorithm: 'AES256',
      mode: 'GCM',
      key: expect.stringMatching(/^[A-Za-z0-9]{32}$/),
      iv: expect.stringMatching(/^[A-Za-z0-9]{12}$/),
    });
    expect(channel).toMatchObject({ label: 'Fixture Phone', state: 'pending' });

    const listed = await request(app())
      .get('/channels')
      .set('x-actual-token', 'valid-token');
    expect(listed.body.data).toEqual([
      expect.objectContaining({ id: channel.id, state: 'pending' }),
    ]);
    const text = JSON.stringify(listed.body);
    expect(text).not.toContain(secret.key);
    expect(text).not.toContain('DEVICEME1');
    expect(stored()).toEqual([
      { id: channel.id, profile_id: ME, state: 'pending' },
    ]);
  });

  it('activates a phone with a test push to its own server', async () => {
    const { channel } = (
      await add('valid-token', 'https://api.day.app/DEVICEME1')
    ).body.data;
    const res = await request(app())
      .post(`/channels/${channel.id}/test`)
      .set('x-actual-token', 'valid-token');
    expect(res.body.data).toEqual({ status: 'sent', code: null });
    expect(pushes).toEqual([
      {
        url: 'https://api.day.app/push',
        body: {
          device_key: 'DEVICEME1',
          ciphertext: expect.any(String),
          iv: expect.any(String),
          id: expect.any(String),
        },
      },
    ]);
    expect(stored()[0].state).toBe('active');
  });

  it("refuses another person's phone, and changes nothing", async () => {
    const { channel } = (
      await add('valid-token', 'https://api.day.app/DEVICEME1')
    ).body.data;
    // They have a phone of their own.
    await add('valid-token-user', 'https://api.day.app/DEVICETHEM');
    const before = stored();
    for (const [method, path] of [
      ['post', `/channels/${channel.id}/test`],
      ['post', `/channels/${channel.id}/key`],
      ['delete', `/channels/${channel.id}`],
    ] as const) {
      const res = await request(app())
        [method](path)
        .set('x-actual-token', 'valid-token-user');
      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        status: 'error',
        reason: 'channel-not-found',
      });
    }
    const theirs = await request(app())
      .get('/channels')
      .set('x-actual-token', 'valid-token-user');
    expect(theirs.body.data).toHaveLength(1);
    expect(theirs.body.data[0].id).not.toBe(channel.id);
    expect(stored()).toEqual(before);
    expect(pushes).toEqual([]);
  });

  it('refuses a target that is not https and an app address that is not a URL', async () => {
    expect(
      (await add('valid-token', 'http://bark.test/DEVICEME1')).body,
    ).toEqual({ status: 'error', reason: 'invalid-bark-target' });
    const res = await request(app())
      .post('/channels')
      .set('x-actual-token', 'valid-token')
      .send({ target: 'DEVICEME1', appUrl: 'ftp://bm.test/' });
    expect(res.status).toBe(400);
    expect(res.body.reason).toBe('invalid-app-url');
    expect(stored()).toEqual([]);
  });

  it('lets only the server owner add a Bark server of their own', async () => {
    const refused = await add(
      'valid-token-user',
      'https://bark.internal.test/bark/DEVICETHEM',
    );
    expect(refused.status).toBe(400);
    expect(refused.body).toEqual({
      status: 'error',
      reason: 'bark-server-owner-only',
    });
    expect(stored()).toEqual([]);
    const allowed = await add(
      'valid-token',
      'https://bark.internal.test/bark/DEVICEME1',
    );
    expect(allowed.status).toBe(200);
    await request(app())
      .post(`/channels/${allowed.body.data.channel.id}/test`)
      .set('x-actual-token', 'valid-token');
    expect(pushes[0].url).toBe('https://bark.internal.test/bark/push');
  });

  it('refuses an admin who is not the server owner', async () => {
    const db = getAccountDb();
    const before = db.first('SELECT role FROM users WHERE id = ?', [
      'genericUser',
    ]);
    db.mutate("UPDATE users SET role = 'ADMIN' WHERE id = 'genericUser'");
    try {
      expect(isAdmin('genericUser')).toBe(true);
      const res = await add(
        'valid-token-user',
        'https://bark.internal.test/bark/DEVICETHEM',
      );
      expect(res.status).toBe(400);
      expect(res.body.reason).toBe('bark-server-owner-only');
      expect(stored()).toEqual([]);
      // The hosted server stays open to them.
      expect(
        (await add('valid-token-user', 'https://api.day.app/DEVICETHEM'))
          .status,
      ).toBe(200);
    } finally {
      db.mutate("UPDATE users SET role = ? WHERE id = 'genericUser'", [
        before.role,
      ]);
    }
  });

  it('needs a session, and answers 503 when alerts are off', async () => {
    expect((await request(app()).get('/channels')).status).toBe(401);
    const off = await request(app(() => null))
      .get('/channels')
      .set('x-actual-token', 'valid-token');
    expect(off.status).toBe(503);
    expect(off.body.reason).toBe('alerts-disabled');
  });
});
