import { randomBytes } from 'node:crypto';

import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { getAccountDb } from '#account-db';
import { createVault } from '#plaid/vault';
import { createProfileService } from '#profiles/service';

import { createAlertsRouter } from './router';
import type { OpenAlerts, OpenSettings } from './router';
import { connectionAttention } from './sources/connection-attention';

import { createAlertSettings, createAlertStore } from './index';

const vault = createVault(randomBytes(32));
// valid-token signs in as genericAdmin, valid-token-user as genericUser; ME
// and THEM are their personal profiles.
const profiles = createProfileService(getAccountDb().db);
const ME = profiles.ensurePersonalProfile('genericAdmin');
const THEM = profiles.ensurePersonalProfile('genericUser');
const T0 = Date.parse('2026-12-12T12:00:00Z');

function store(profileId: string) {
  return createAlertStore(getAccountDb().db, vault, profileId);
}
// Each profile's own fixture account, in USD.
const ACCOUNTS: Record<
  string,
  { id: string; type: string; currency: { code: string; scale: number } }[]
> = {
  [ME]: [
    { id: 'acct-mine', type: 'bank', currency: { code: 'USD', scale: 2 } },
  ],
  [THEM]: [
    { id: 'acct-theirs', type: 'bank', currency: { code: 'USD', scale: 2 } },
  ],
};
function settingsOf(profileId: string) {
  return createAlertSettings(
    getAccountDb().db,
    vault,
    profileId,
    () => ACCOUNTS[profileId] ?? [],
  );
}
function app(
  open: OpenAlerts = store,
  openSettings: OpenSettings = settingsOf,
  onSettingsChanged?: (profileId: string) => void,
) {
  return express()
    .use(express.json())
    .use(
      createAlertsRouter(
        open,
        () => T0 + 1000,
        openSettings,
        onSettingsChanged,
      ),
    );
}
function raise(profileId: string, connectionId: string) {
  const [id] = store(profileId).apply(
    connectionAttention([
      {
        provider: 'plaid',
        connectionId,
        institution: { name: 'Fixture Savings Bank' },
        health: {
          state: 'action_needed',
          action: 'reauthorize',
          code: 'ITEM_LOGIN_REQUIRED',
          message: null,
          lastSuccessAt: null,
          lastFailureAt: null,
          nextRunAt: null,
        },
      },
    ]),
    T0,
  ).surfaced;
  return id;
}

afterEach(() => {
  getAccountDb().mutate('DELETE FROM alerts WHERE profile_id IN (?, ?)', [
    ME,
    THEM,
  ]);
  getAccountDb().mutate(
    'DELETE FROM alert_profile_settings WHERE profile_id IN (?, ?)',
    [ME, THEM],
  );
  getAccountDb().mutate(
    'DELETE FROM alert_person_settings WHERE user_id IN (?, ?)',
    ['genericAdmin', 'genericUser'],
  );
});

describe('/alerts/budget', () => {
  const DAY = '2026-12-12';
  const BUDGETS = [
    ['alerts-budget-mine', 'genericAdmin'],
    ['alerts-budget-theirs', 'genericUser'],
  ];
  beforeEach(() => {
    for (const row of BUDGETS) {
      getAccountDb().mutate(
        'INSERT INTO files (id, owner, deleted) VALUES (?, ?, 0)',
        row,
      );
    }
  });
  afterEach(() => {
    for (const [id] of BUDGETS) {
      getAccountDb().mutate('DELETE FROM files WHERE id = ?', [id]);
    }
    getAccountDb().mutate('DELETE FROM alert_subject_marks');
  });

  function send(
    crossings: object[],
    {
      path = '/budget',
      body = { crossings } as object,
      budget = 'alerts-budget-mine',
      today = DAY,
      pushed = [] as string[],
      open = store as OpenAlerts,
      fails = false,
    } = {},
  ) {
    return request(
      express()
        .use(express.json())
        .use(
          createAlertsRouter(
            open,
            () => T0 + 1000,
            settingsOf,
            undefined,
            (profileId, surfaced) => {
              if (fails) throw new Error('phone-down');
              pushed.push(...surfaced.map(() => profileId));
            },
          ),
        ),
    )
      .post(path)
      .set('x-actual-token', 'valid-token')
      .set('x-actual-file-id', budget)
      .send({ today, currency: { code: 'USD', scale: 2 }, ...body });
  }
  const food = {
    categoryId: 'food',
    name: 'Fixture Food',
    level: 'over',
    spent: 51000,
    limit: 50000,
    due: 0,
  };

  it('raises what is new in the budget and hands it to the phones', async () => {
    const pushed: string[] = [];
    await send([], { pushed });
    const res = await send([food], { pushed });
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ raised: 1 });
    expect(pushed).toEqual([ME]);
    await send([food], { pushed });
    expect(pushed).toEqual([ME]);
    expect(store(ME).list('genericAdmin', T0 + 1000).alerts).toMatchObject([
      { type: 'budget.limit', payload: { categoryName: 'Fixture Food' } },
    ]);
  });

  it("raises a bill that needs the person, in one's own budget only", async () => {
    const rent = {
      scheduleId: 'rent',
      date: '2026-12-14',
      name: 'Fixture Rent',
      reason: 'low',
      amount: 120000,
      isAbout: false,
      accountName: 'Fixture Checking',
      short: 80000,
    };
    const pushed: string[] = [];
    const bills = (list: object[], options: { budget?: string } = {}) =>
      send([], {
        path: '/bills',
        body: { bills: list, unchecked: [] },
        pushed,
        ...options,
      });
    await bills([]);
    expect((await bills([rent])).body.data).toEqual({ raised: 1 });
    expect(pushed).toEqual([ME]);
    expect(store(ME).list('genericAdmin', T0 + 1000).alerts).toMatchObject([
      {
        type: 'bill.attention',
        payload: { name: 'Fixture Rent', short: { minor: '80000' } },
      },
    ]);

    const other = { ...rent, scheduleId: 'theirs' };
    const theirs = await bills([other], { budget: 'alerts-budget-theirs' });
    expect(theirs.status).toBeGreaterThanOrEqual(400);
    const bad = await bills([{ ...rent, short: null }]);
    expect(bad.status).toBe(400);
    expect(bad.body.reason).toBe('invalid-bill-report');
    expect(store(ME).list('genericAdmin', T0 + 1000).alerts).toHaveLength(1);
  });

  it('raises what bank sync holds back once, and refuses a bad report', async () => {
    const pushed: string[] = [];
    const held = (list: object[]) =>
      send([], { path: '/held', body: { held: list }, pushed });
    const coffee = { topic: 'txn-1', accountName: 'Fixture Card', count: 1 };
    await held([]);
    expect((await held([coffee])).body.data).toEqual({ raised: 1 });
    expect((await held([coffee])).body.data).toEqual({ raised: 0 });
    expect(pushed).toEqual([ME]);
    expect(store(ME).list('genericAdmin', T0 + 1000).alerts).toMatchObject([
      { type: 'held.attention', payload: { count: 1 } },
    ]);
    const bad = await held([coffee, coffee]);
    expect(bad.status).toBe(400);
    expect(bad.body.reason).toBe('invalid-held-report');
  });

  it('keeps the alert when the phones cannot be told', async () => {
    await send([]);
    expect((await send([food], { fails: true })).status).toBe(200);
    expect(store(ME).list('genericAdmin', T0 + 1000).alerts).toHaveLength(1);
  });

  it("refuses another person's budget, a bad report, and alerts off", async () => {
    const theirs = await send([food], { budget: 'alerts-budget-theirs' });
    expect(theirs.status).toBeGreaterThanOrEqual(400);
    const old = await send([food], { today: '2026-11-12' });
    expect(old.status).toBe(400);
    expect(old.body.reason).toBe('invalid-budget-report');
    expect((await send([food], { open: () => null })).status).toBe(503);
    expect(store(ME).list('genericAdmin', T0).alerts).toEqual([]);
  });
});

describe('/alerts', () => {
  it("lists the profile's alerts for the signed-in person", async () => {
    const mine = raise(ME, 'mine');
    raise(THEM, 'theirs');
    const res = await request(app())
      .get('/')
      .set('x-actual-token', 'valid-token');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.data).toMatchObject({
      enabled: true,
      unread: 1,
      alerts: [
        {
          id: mine,
          type: 'connection.attention',
          state: 'open',
          payload: { connectionId: 'mine', action: 'reauthorize' },
        },
      ],
    });
    expect(res.body.data.alerts).toHaveLength(1);
  });

  it('marks read and dismissed for that person only', async () => {
    const id = raise(ME, 'mine');
    const read = await request(app())
      .post('/read')
      .set('x-actual-token', 'valid-token')
      .send({ ids: [id] });
    expect(read.body).toEqual({ status: 'ok', data: { updated: 1 } });
    const dismissed = await request(app())
      .post('/dismiss')
      .set('x-actual-token', 'valid-token')
      .send({ ids: [id] });
    expect(dismissed.body.data).toEqual({ updated: 1 });

    expect(
      getAccountDb().all(
        'SELECT user_id, read_at, dismissed_at FROM alert_user_state WHERE alert_id = ?',
        [id],
      ),
    ).toEqual([
      { user_id: 'genericAdmin', read_at: T0 + 1000, dismissed_at: T0 + 1000 },
    ]);
  });

  it("does not mark another person's profile alerts", async () => {
    const theirs = raise(THEM, 'theirs');
    raise(ME, 'mine');
    const res = await request(app())
      .post('/read')
      .set('x-actual-token', 'valid-token')
      .send({ ids: [theirs] });
    expect(res.body.data).toEqual({ updated: 0 });
    expect(
      getAccountDb().all('SELECT * FROM alert_user_state WHERE alert_id = ?', [
        theirs,
      ]),
    ).toEqual([]);
  });

  it.each([
    ['no ids', {}],
    ['an empty list', { ids: [] }],
    ['a number', { ids: [1] }],
    ['too many', { ids: Array.from({ length: 201 }, (_, i) => `a${i}`) }],
  ])('refuses %s', async (_name, body) => {
    const res = await request(app())
      .post('/read')
      .set('x-actual-token', 'valid-token')
      .send(body);
    expect(res.status).toBe(400);
    expect(res.body.reason).toBe('invalid-alert-ids');
  });

  it('needs a session', async () => {
    const res = await request(app()).get('/');
    expect(res.status).toBe(401);
  });

  it('is an empty, disabled inbox when alerts are off', async () => {
    raise(ME, 'mine');
    const res = await request(app(() => null))
      .get('/')
      .set('x-actual-token', 'valid-token');
    expect(res.body.data).toEqual({ enabled: false, alerts: [], unread: 0 });
    const read = await request(app(() => null))
      .post('/read')
      .set('x-actual-token', 'valid-token')
      .send({ ids: ['x'] });
    expect(read.status).toBe(503);
  });

  describe('/settings', () => {
    it("reads and changes the profile's settings and the person's own", async () => {
      const changed = await request(app())
        .patch('/settings')
        .set('x-actual-token', 'valid-token')
        .send({
          profile: {
            'balance.low': {
              enabled: true,
              accounts: [
                {
                  accountId: 'acct-mine',
                  threshold: { code: 'USD', scale: 2, minor: '25000' },
                },
              ],
            },
          },
          person: { timezone: 'Europe/Berlin', summaryTime: '07:15' },
        });
      expect(changed.status).toBe(200);
      expect(changed.body.data.profile['balance.low']).toEqual({
        enabled: true,
        accounts: [
          {
            accountId: 'acct-mine',
            threshold: { code: 'USD', scale: 2, minor: '25000' },
          },
        ],
      });
      // Read back through the route, and from storage directly.
      const read = await request(app())
        .get('/settings')
        .set('x-actual-token', 'valid-token');
      expect(read.body).toEqual({ status: 'ok', data: changed.body.data });
      expect(
        getAccountDb().all(
          'SELECT user_id, timezone, summary_time FROM alert_person_settings',
        ),
      ).toEqual([
        {
          user_id: 'genericAdmin',
          timezone: 'Europe/Berlin',
          summary_time: '07:15',
        },
      ]);
    });

    it("refuses another profile's account, saves nothing, and keeps each profile's settings apart", async () => {
      const refused = await request(app())
        .patch('/settings')
        .set('x-actual-token', 'valid-token-user')
        .send({
          profile: {
            'balance.low': {
              enabled: true,
              accounts: [
                {
                  accountId: 'acct-mine',
                  threshold: { code: 'USD', scale: 2, minor: '1' },
                },
              ],
            },
          },
        });
      expect(refused.status).toBe(400);
      expect(refused.body).toEqual({
        status: 'error',
        reason: 'invalid-alert-account',
      });
      expect(
        getAccountDb().all('SELECT * FROM alert_profile_settings'),
      ).toEqual([]);

      await request(app())
        .patch('/settings')
        .set('x-actual-token', 'valid-token')
        .send({ profile: { 'transaction.large': { enabled: false } } });
      const theirs = await request(app())
        .get('/settings')
        .set('x-actual-token', 'valid-token-user');
      expect(theirs.body.data.profile['transaction.large'].enabled).toBe(true);
    });

    it('queues an evaluation of the profile after a change, and none after a refusal', async () => {
      const queued: string[] = [];
      const withQueue = app(store, settingsOf, profileId =>
        queued.push(profileId),
      );
      await request(withQueue)
        .patch('/settings')
        .set('x-actual-token', 'valid-token')
        .send({ person: { summaryTime: '25:00' } });
      expect(queued).toEqual([]);
      const changed = await request(withQueue)
        .patch('/settings')
        .set('x-actual-token', 'valid-token')
        .send({ profile: { 'transaction.large': { enabled: false } } });
      expect(changed.status).toBe(200);
      expect(queued).toEqual([ME]);
    });

    it('still answers the change when queueing the evaluation fails', async () => {
      const res = await request(
        app(store, settingsOf, () => {
          throw new Error('jobs-unavailable');
        }),
      )
        .patch('/settings')
        .set('x-actual-token', 'valid-token')
        .send({ profile: { 'transaction.large': { enabled: false } } });
      expect(res.status).toBe(200);
      expect(res.body.data.profile['transaction.large'].enabled).toBe(false);
    });

    it('answers 503 when alerts are off', async () => {
      const off = app(
        () => null,
        () => null,
      );
      const read = await request(off)
        .get('/settings')
        .set('x-actual-token', 'valid-token');
      expect(read.status).toBe(503);
      expect(read.body.reason).toBe('alerts-disabled');
    });

    it('needs a signed-in person', async () => {
      const res = await request(app()).get('/settings');
      expect(res.status).toBe(401);
    });
  });
});
