import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import Database from 'better-sqlite3';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { applyBillReport, parseBillReport } from '#alerts/bill-reports';
import { applyBudgetReport, parseBudgetReport } from '#alerts/budget-reports';
import { applyHeldReport, parseHeldReport } from '#alerts/held-reports';
import {
  createAlertDelivery,
  createAlertSettings,
  createAlertStore,
  readAlertChannels,
} from '#alerts/index';
import type { AlertDraft } from '#alerts/models';
import {
  addAlertDelivery,
  addAlertTables,
  dropAlertDelivery,
} from '#alerts/schema';
import { channelAttention } from '#alerts/sources/channel-attention';
import { createVault } from '#plaid/vault';
import { addPerson, createOwnerTables } from '#profiles/testing';

import { encryptForBark, fetchTransport } from './bark';
import type { BarkTransport } from './bark';
import { testMessage } from './messages';

// Phone delivery on real storage, through a fake Bark server on localhost
// that decrypts the way the Bark app does (AES-256-GCM; key and IV are their
// UTF-8 characters; base64 of ciphertext then the 16-byte tag; a JSON object
// inside). Nothing here calls api.day.app. Invented fixture data only.
const vault = createVault(randomBytes(32));
const T0 = Date.parse('2026-12-12T15:00:00Z');
const usd = { code: 'USD', scale: 2 };
const FAKE = 'https://api.day.app';
const APP = 'https://bigmoney.tailnet.test';

type Device = { key: string; iv: string | null };
type Received = {
  /** Exactly what crossed the wire. */
  raw: Record<string, unknown>;
  /** What the phone shows, or "Decryption Failed" as Bark does. */
  shown: Record<string, string> | 'Decryption Failed';
};

/** Bark: devices it knows, and how it is behaving. */
const bark = {
  devices: new Map<string, Device>(),
  received: [] as Received[],
  mode: 'ok' as 'ok' | 'down',
  /** Holds every answer until it settles, to keep a push in flight. */
  hold: null as Promise<void> | null,
  /** The path each push was posted to. */
  paths: [] as string[],
};

function decrypt(device: Device, ciphertext: string, iv: string) {
  try {
    const data = Buffer.from(ciphertext, 'base64');
    const decipher = createDecipheriv(
      'aes-256-gcm',
      Buffer.from(device.key, 'utf8'),
      Buffer.from(iv, 'utf8'),
    );
    decipher.setAuthTag(data.subarray(data.length - 16));
    const plain = Buffer.concat([
      decipher.update(data.subarray(0, data.length - 16)),
      decipher.final(),
    ]).toString('utf8');
    return JSON.parse(plain) as Record<string, string>;
  } catch {
    return 'Decryption Failed' as const;
  }
}

let server: Server;
let origin: string;

beforeAll(async () => {
  server = createServer((req, res) => {
    let text = '';
    req.on('data', chunk => (text += chunk));
    req.on('end', async () => {
      if (bark.hold) await bark.hold;
      const reply = (status: number, message: string) => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ code: status, message }));
      };
      if (req.method !== 'POST' || !req.url?.endsWith('/push')) {
        return reply(404, 'not found');
      }
      bark.paths.push(req.url);
      if (bark.mode === 'down') return reply(500, 'push failed: APNs');
      const raw = JSON.parse(text) as Record<string, unknown>;
      const device = bark.devices.get(String(raw.device_key));
      if (!device) {
        return reply(400, 'failed to get device token: not found');
      }
      bark.received.push({
        raw,
        shown: decrypt(
          device,
          String(raw.ciphertext),
          typeof raw.iv === 'string' ? raw.iv : (device.iv ?? ''),
        ),
      });
      reply(200, 'success');
    });
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));

/** The real fetch, pointed at the fake server instead of Bark's servers. */
const toFake: BarkTransport = (url, body, signal) =>
  fetchTransport(
    url.replace(FAKE, origin).replace('https://bark.test', origin),
    body,
    signal,
  );

let db: Database.Database;
let clock: number;
let queued: { channelId: string; runAt: number }[];
let gone: number;

beforeEach(() => {
  db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  createOwnerTables(db);
  db.exec('ALTER TABLE users ADD COLUMN owner INTEGER');
  addPerson(db, 'user-a', 'profile-a');
  addPerson(db, 'user-b', 'profile-b');
  // A second member of profile A (profiles have owners only, for now).
  db.prepare('INSERT INTO users(id) VALUES (?)').run('user-c');
  db.prepare(
    "INSERT INTO profile_members(profile_id, user_id, role, created_at) VALUES ('profile-a', 'user-c', 'owner', ?)",
  ).run(new Date(T0).toISOString());
  addAlertTables(db);
  // Low balances are off until an account is watched.
  createAlertSettings(db, vault, 'profile-a', () => [
    { id: 'acct-watched', type: 'bank', currency: usd },
  ]).change(
    'user-a',
    {
      profile: {
        'balance.low': {
          enabled: true,
          accounts: [
            {
              accountId: 'acct-watched',
              threshold: { ...usd, minor: '50000' },
            },
          ],
        },
      },
    },
    T0 - 60_000,
  );
  bark.devices.clear();
  bark.received = [];
  bark.mode = 'ok';
  bark.hold = null;
  bark.paths = [];
  clock = T0;
  queued = [];
  gone = 0;
});
afterEach(() => db.close());

function delivery(profileId = 'profile-a') {
  return createAlertDelivery(db, vault, profileId, {
    enqueue: (channelId, runAt) => queued.push({ channelId, runAt }),
    onChannelGone: () => (gone += 1),
    transport: toFake,
    now: () => clock,
  });
}

function store(profileId = 'profile-a') {
  return createAlertStore(db, vault, profileId);
}

function person(userId: string, change: object) {
  createAlertSettings(db, vault, 'profile-a', () => []).change(
    userId,
    { person: change },
    clock,
  );
}

/** A phone set up in Bark with the key Big Money showed, and tested. */
async function phone(
  userId: string,
  deviceKey: string,
  profileId = 'profile-a',
) {
  const made = delivery(profileId).create(userId, {
    target: `${FAKE}/${deviceKey}`,
    label: 'Fixture Phone',
    appUrl: `${APP}/budget`,
  });
  bark.devices.set(deviceKey, { key: made.secret.key, iv: made.secret.iv });
  const test = await delivery(profileId).test(userId, made.channel.id);
  expect(test).toEqual({ status: 'sent', code: null });
  bark.received = [];
  return made.channel.id;
}

/** Makes this person, and no one else, the server's owner. */
function ownServer(userId: string) {
  db.prepare('UPDATE users SET owner = (id = ?)').run(userId);
}

function rows() {
  return db
    .prepare(
      "SELECT state, attempts, claim_id, error_code FROM alert_deliveries WHERE kind = 'alert' ORDER BY rowid",
    )
    .all();
}

function low(account: string, minor: string): AlertDraft<'balance.low'> {
  return {
    type: 'balance.low',
    dedupeKey: account,
    severity: 'warning',
    variant: 'below',
    payload: {
      accountId: account,
      accountName: `Fixture ${account}`,
      balance: { ...usd, minor },
      threshold: { ...usd, minor: '50000' },
      asOf: new Date(T0).toISOString(),
      recoversAt: { ...usd, minor: '52500' },
    },
  };
}

/** Raises these low balances and pushes what surfaced, as the job does. */
function raise(...drafts: AlertDraft<'balance.low'>[]) {
  const alerts = store();
  const result = alerts.apply(
    {
      type: 'balance.low',
      subjects: drafts.map(draft => draft.dedupeKey),
      raised: drafts,
      unknown: [],
    },
    clock,
  );
  delivery().fanOut(alerts.occurrences(result.surfaced));
  return result.surfaced;
}

/** The app's report of these budgets, pushed as the route does. */
function reportBudgets(
  crossings: {
    id: string | null;
    level: 'close' | 'over';
    spent: number;
    due?: number;
  }[],
) {
  const report = parseBudgetReport(
    {
      today: new Date(clock).toISOString().slice(0, 10),
      currency: usd,
      crossings: crossings.map(({ id, level, spent, due = 0 }) => ({
        categoryId: id,
        name: id && `Fixture ${id}`,
        level,
        spent,
        limit: 50000,
        due,
      })),
    },
    clock,
  );
  if (!report) throw new Error('refused');
  const alerts = store();
  delivery().fanOut(
    alerts.occurrences(
      applyBudgetReport(alerts, 'budget-1', 'user-a', report, clock),
    ),
  );
}

async function runDue() {
  const due = queued.filter(job => job.runAt <= clock);
  queued = queued.filter(job => job.runAt > clock);
  const channels = [...new Set(due.map(job => job.channelId))];
  const results = [];
  for (const channelId of channels) {
    results.push(await delivery().deliver(channelId, false));
  }
  return results;
}

function shown() {
  return bark.received.map(push => push.shown);
}

describe('bill pushes', () => {
  function reportBills(bills: object[]) {
    const report = parseBillReport(
      {
        today: new Date(clock).toISOString().slice(0, 10),
        currency: usd,
        bills,
        unchecked: [],
      },
      clock,
    );
    if (!report) throw new Error('refused');
    const alerts = store();
    delivery().fanOut(
      alerts.occurrences(
        applyBillReport(alerts, 'budget-1', 'user-a', report, clock),
      ),
    );
  }
  const rent = {
    scheduleId: 'rent',
    date: '2026-12-15',
    name: 'Fixture Rent',
    reason: 'low',
    amount: 120000,
    isAbout: false,
    accountName: 'Fixture Checking',
    short: 80000,
  };

  it('names the bill, its day and what is short, and opens the alert', async () => {
    await phone('user-a', 'DEVICEA1');
    reportBills([]);
    reportBills([rent]);
    clock += 60_000;
    await runDue();
    expect(shown()).toEqual([
      expect.objectContaining({
        title: 'Fixture Checking looks $800.00 short for Fixture Rent',
        body: '$1,200.00 is due Dec 15.',
        url: expect.stringMatching(
          /^https:\/\/bigmoney\.tailnet\.test\/inbox\?alert=[\w-]+$/,
        ),
      }),
    ]);

    reportBills([
      { ...rent, reason: 'overdue', short: null, isAbout: true, amount: 4000 },
    ]);
    clock += 60_000;
    await runDue();
    expect(shown()[1]).toMatchObject({
      title: 'Fixture Rent looks overdue',
      body: 'About $40.00 was due Dec 15, and no payment has shown up.',
    });
  });

  it('names no bill, account or amount in generic text', async () => {
    await phone('user-a', 'DEVICEA1');
    person('user-a', { lockScreen: 'generic' });
    reportBills([]);
    reportBills([rent]);
    clock += 60_000;
    await runDue();
    expect(shown()).toHaveLength(1);
    expect(JSON.stringify(shown())).not.toMatch(/Fixture|\$/);
  });
});

describe('held-back pushes', () => {
  function reportHeld(names: string[]) {
    const report = parseHeldReport(
      {
        today: new Date(clock).toISOString().slice(0, 10),
        held: names.map((accountName, index) => ({
          topic: `txn-${index}`,
          accountName,
          count: 1,
        })),
      },
      clock,
    );
    if (!report) throw new Error('refused');
    const alerts = store();
    delivery().fanOut(
      alerts.occurrences(
        applyHeldReport(alerts, 'budget-1', 'user-a', report, clock),
      ),
    );
  }

  it('says how many and where, and no account in generic text', async () => {
    await phone('user-a', 'DEVICEA1');
    reportHeld([]);
    reportHeld(['Fixture Card']);
    clock += 60_000;
    await runDue();
    expect(shown()[0]).toMatchObject({
      title: 'A bank change was held back',
      body: 'In Fixture Card. Review says why, and what lets it in.',
    });
    person('user-a', { lockScreen: 'generic' });
    reportHeld(['Fixture Card', 'Fixture Checking']);
    clock += 60_000;
    await runDue();
    expect(shown()).toHaveLength(2);
    expect(JSON.stringify(shown()[1])).not.toMatch(/Fixture/);
  });
});

describe('budget pushes', () => {
  it('says what is spent and left, and opens that category', async () => {
    await phone('user-a', 'DEVICEA1');
    reportBudgets([]);
    reportBudgets([{ id: 'food', level: 'close', spent: 41800 }]);
    await runDue();
    expect(bark.received).toEqual([]);
    clock += 60_000;
    await runDue();
    expect(shown()).toEqual([
      expect.objectContaining({
        title: 'Fixture food: $82.00 left',
        body: '$418.00 of $500.00 spent. 19 days left in the month.',
        url: expect.stringMatching(
          /^https:\/\/bigmoney\.tailnet\.test\/budget\?category=food&alert=[\w-]+$/,
        ),
      }),
    ]);
    // The budget's id and the figures stay out of the link.
    expect(JSON.stringify(shown())).not.toContain('budget-1');

    reportBudgets([{ id: 'food', level: 'over', spent: 51240 }]);
    clock += 60_000;
    await runDue();
    expect(shown()[1]).toMatchObject({
      title: 'Fixture food is $12.40 over budget',
    });
  });

  it('says when only the scheduled payments put the month over', async () => {
    await phone('user-a', 'DEVICEA1');
    reportBudgets([]);
    reportBudgets([{ id: null, level: 'over', spent: 45000, due: 6000 }]);
    clock += 60_000;
    await runDue();
    expect(shown()).toEqual([
      expect.objectContaining({
        title: 'This month will be $10.00 over budget',
        body: '$450.00 of $500.00 spent, with $60.00 of scheduled payments to come. 19 days left in the month.',
      }),
    ]);
  });

  it('sends what one bank refresh crosses as one push', async () => {
    await phone('user-a', 'DEVICEA1');
    reportBudgets([]);
    const crossed = ['a', 'b', 'c', 'd', 'e', 'f'].map(id => ({
      id,
      level: id === 'a' ? ('over' as const) : ('close' as const),
      spent: id === 'a' ? 51000 : 45000,
    }));
    // Categorized over some seconds.
    reportBudgets(crossed.slice(0, 2));
    clock += 5000;
    reportBudgets(crossed);
    clock += 60_000;
    await runDue();
    expect(shown()).toEqual([
      expect.objectContaining({
        title: '6 budgets are close to their limit, or over it',
        body: [
          'Fixture a: $10.00 over',
          'Fixture b: $50.00 left',
          'Fixture c: $50.00 left',
          'Fixture d: $50.00 left',
          'and 2 more',
        ].join('\n'),
        url: `${APP}/inbox`,
      }),
    ]);
  });

  it('sends nothing for an amount put right at once, or a month that ended', async () => {
    await phone('user-a', 'DEVICEA1');
    reportBudgets([]);
    reportBudgets([{ id: 'food', level: 'over', spent: 60000 }]);
    clock += 10_000;
    reportBudgets([]);
    clock += 60_000;
    await runDue();
    expect(bark.received).toEqual([]);

    clock = Date.parse('2026-12-31T23:30:00Z');
    person('user-a', { timezone: 'UTC' });
    reportBudgets([{ id: 'gas', level: 'over', spent: 60000 }]);
    clock = Date.parse('2027-01-01T07:00:00Z');
    await runDue();
    expect(bark.received).toEqual([]);
  });

  it('names no budget or amount in generic text', async () => {
    await phone('user-a', 'DEVICEA1');
    person('user-a', { lockScreen: 'generic' });
    reportBudgets([]);
    reportBudgets([
      { id: 'food', level: 'over', spent: 60000 },
      { id: 'fun', level: 'over', spent: 60000 },
    ]);
    clock += 60_000;
    await runDue();
    expect(shown()).toHaveLength(1);
    expect(JSON.stringify(shown())).not.toMatch(/Fixture|\$/);
  });
});

describe('phone delivery', () => {
  it('pushes an alert encrypted, with only the key, IV, id and ciphertext in clear', async () => {
    const channel = await phone('user-a', 'DEVICEA1');
    const [id] = raise(low('acct-1', '12345'));
    await runDue();

    expect(bark.received).toHaveLength(1);
    const [push] = bark.received;
    expect(Object.keys(push.raw).sort()).toEqual([
      'ciphertext',
      'device_key',
      'id',
      'iv',
    ]);
    expect(push.raw.device_key).toBe('DEVICEA1');
    expect(push.raw.id).toBe(id);
    // Nothing the phone shows is readable on the wire.
    const wire = JSON.stringify(push.raw);
    for (const secret of ['Fixture', '123.45', 'below', APP, 'acct-1']) {
      expect(wire).not.toContain(secret);
    }
    expect(push.shown).toEqual({
      title: 'Fixture acct-1 is low',
      body: '$123.45, below the $500.00 you set.',
      level: 'active',
      url: `${APP}/inbox?alert=${id}`,
      group: 'Big Money',
      isarchive: '1',
    });
    expect(delivery().list('user-a')).toEqual([
      expect.objectContaining({
        id: channel,
        state: 'active',
        lastDelivery: expect.objectContaining({ kind: 'alert', state: 'sent' }),
      }),
    ]);
  });

  it('sends a new IV with each push, and a wrong key shows only "Decryption Failed"', async () => {
    await phone('user-a', 'DEVICEA1');
    raise(low('acct-1', '100'), low('acct-2', '200'));
    await runDue();
    const ivs = bark.received.map(push => push.raw.iv);
    expect(ivs).toHaveLength(2);
    expect(new Set(ivs).size).toBe(2);
    for (const iv of ivs) expect(iv).toMatch(/^[A-Za-z0-9]{12}$/);

    // The person typed an old key into Bark.
    bark.devices.set('DEVICEA1', { key: 'x'.repeat(32), iv: null });
    raise(low('acct-3', '300'));
    await runDue();
    expect(bark.received.at(-1)?.shown).toBe('Decryption Failed');
  });

  it('shows generic text when the person chose it, with no amount or name', async () => {
    await phone('user-a', 'DEVICEA1');
    person('user-a', { lockScreen: 'generic' });
    raise(low('acct-1', '12345'));
    await runDue();
    const [message] = shown();
    expect(message).not.toBe('Decryption Failed');
    const text = JSON.stringify(message);
    expect(text).not.toContain('123.45');
    expect(text).not.toContain('Fixture');
  });

  it("reaches every member's phone, and no one outside the profile", async () => {
    await phone('user-a', 'DEVICEA1');
    await phone('user-c', 'DEVICEC1');
    await phone('user-b', 'DEVICEB1', 'profile-b');
    raise(low('acct-1', '100'));
    await runDue();
    expect(
      bark.received
        .map(push => String(push.raw.device_key))
        .sort((a, b) => a.localeCompare(b)),
    ).toEqual(['DEVICEA1', 'DEVICEC1']);
  });

  it('pushes an occurrence once, however often it is queued', async () => {
    await phone('user-a', 'DEVICEA1');
    raise(low('acct-1', '100'));
    raise(low('acct-1', '100'));
    await runDue();
    await runDue();
    expect(bark.received).toHaveLength(1);
  });

  it('sends nothing to a phone that has not passed a test push', async () => {
    const made = delivery().create('user-a', {
      target: `${FAKE}/DEVICEA1`,
      appUrl: APP,
    });
    bark.devices.set('DEVICEA1', { key: made.secret.key, iv: made.secret.iv });
    raise(low('acct-1', '100'));
    await runDue();
    expect(bark.received).toHaveLength(0);
    expect(queued).toHaveLength(0);
  });

  it('waits for quiet hours to end, then sends what is still open, collapsed', async () => {
    await phone('user-a', 'DEVICEA1');
    person('user-a', { timezone: 'America/Chicago' });
    // 22:30 in Chicago; quiet until 07:00 (13:00 UTC).
    clock = Date.parse('2026-12-13T04:30:00Z');
    const ids = raise(
      low('acct-1', '100'),
      low('acct-2', '200'),
      low('acct-3', '300'),
      low('acct-4', '400'),
      low('acct-5', '500'),
      low('acct-6', '600'),
    );
    const morning = Date.parse('2026-12-13T13:00:00Z');
    expect(queued).toEqual([expect.objectContaining({ runAt: morning })]);
    await delivery().deliver(queued[0].channelId, false);
    expect(bark.received).toHaveLength(0);

    // One resolved and one was dismissed overnight.
    const still = [2, 3, 4, 5, 6].map(n => low(`acct-${n}`, `${n}00`));
    store().apply(
      {
        type: 'balance.low',
        subjects: [1, 2, 3, 4, 5, 6].map(n => `acct-${n}`),
        raised: still,
        unknown: [],
      },
      clock + 60_000,
    );
    store().dismiss('user-a', [ids[1]], clock + 60_000);

    clock = morning;
    await runDue();
    expect(shown()).toEqual([
      expect.objectContaining({
        title: '4 new alerts',
        url: `${APP}/inbox`,
      }),
    ]);
  });

  it('sends three due at once one by one', async () => {
    await phone('user-a', 'DEVICEA1');
    raise(low('acct-1', '100'), low('acct-2', '200'), low('acct-3', '300'));
    await runDue();
    expect(
      shown().map(message => message !== 'Decryption Failed' && message.title),
    ).toEqual([
      'Fixture acct-1 is low',
      'Fixture acct-2 is low',
      'Fixture acct-3 is low',
    ]);
  });

  it('sends at most ten pushes an hour, and rolls the rest into one', async () => {
    const channel = await phone('user-a', 'DEVICEA1');
    for (let i = 0; i < 10; i += 1) {
      raise(low(`acct-${i}`, '100'));
      await runDue();
      clock += 60_000;
    }
    expect(bark.received).toHaveLength(10);
    raise(low('acct-10', '100'), low('acct-11', '100'));
    await runDue();
    expect(bark.received).toHaveLength(10);
    // The first push leaves the hour at T0 + 1h.
    expect(queued).toEqual([{ channelId: channel, runAt: T0 + 3_600_000 }]);
    clock = T0 + 3_600_000;
    await runDue();
    expect(shown().at(-1)).toEqual(
      expect.objectContaining({ title: '2 new alerts' }),
    );
  });

  it('retries while Bark is down, then marks them failed', async () => {
    const channel = await phone('user-a', 'DEVICEA1');
    raise(low('acct-1', '100'));
    bark.mode = 'down';
    expect(await runDue()).toEqual([{ retry: 'BARK_SERVER_ERROR' }]);
    expect(delivery().list('user-a')[0].lastDelivery).toMatchObject({
      kind: 'test',
    });
    expect(await delivery().deliver(channel, true)).toEqual({ retry: null });
    expect(delivery().list('user-a')[0].lastDelivery).toMatchObject({
      kind: 'alert',
      state: 'failed',
      errorCode: 'BARK_SERVER_ERROR',
    });
    bark.mode = 'ok';
    await delivery().deliver(channel, false);
    expect(bark.received).toHaveLength(0);
  });

  it('drops a push that is a day late', async () => {
    const channel = await phone('user-a', 'DEVICEA1');
    raise(low('acct-1', '100'));
    clock += 24 * 3_600_000 + 60_000;
    await delivery().deliver(channel, false);
    expect(bark.received).toHaveLength(0);
    expect(delivery().list('user-a')[0].lastDelivery).toMatchObject({
      state: 'expired',
    });
  });

  it('stops a phone Bark no longer knows, and raises it in the inbox', async () => {
    const channel = await phone('user-a', 'DEVICEA1');
    gone = 0;
    bark.devices.delete('DEVICEA1');
    raise(low('acct-1', '100'));
    await runDue();
    expect(delivery().list('user-a')[0]).toMatchObject({
      id: channel,
      state: 'gone',
      lastDelivery: { state: 'gone', errorCode: 'BARK_DEVICE_UNKNOWN' },
    });
    expect(gone).toBe(1);
    raise(low('acct-2', '100'));
    expect(queued).toHaveLength(0);
  });

  it('keeps a stopped phone in the inbox until a test push gets through', async () => {
    const channel = await phone('user-a', 'DEVICEA1');
    const evaluate = () =>
      store().apply(
        channelAttention(readAlertChannels(db, vault, 'profile-a')),
        (clock += 1000),
      );
    bark.devices.delete('DEVICEA1');
    raise(low('acct-1', '100'));
    await runDue();
    evaluate();
    expect(
      store()
        .list('user-a', clock)
        .alerts.filter(alert => alert.type === 'channel.push_stopped'),
    ).toMatchObject([
      {
        state: 'open',
        severity: 'warning',
        payload: { channelId: channel, label: 'Fixture Phone' },
      },
    ]);
    // Its own push does not go to the phone that stopped.
    expect(queued).toHaveLength(0);

    // Set up again in Bark; the test push gets through.
    const fresh = delivery().regenerateKey('user-a', channel);
    bark.devices.set('DEVICEA1', { key: fresh.key, iv: fresh.iv });
    await delivery().test('user-a', channel);
    evaluate();
    expect(
      store()
        .list('user-a', clock)
        .alerts.find(alert => alert.type === 'channel.push_stopped')?.state,
    ).toBe('resolved');
  });

  it('makes a new key that the old one cannot read, and waits for a test push', async () => {
    const channel = await phone('user-a', 'DEVICEA1');
    const old = bark.devices.get('DEVICEA1');
    const fresh = delivery().regenerateKey('user-a', channel);
    expect(fresh.key).not.toBe(old?.key);
    expect(delivery().list('user-a')[0].state).toBe('pending');
    raise(low('acct-1', '100'));
    expect(queued).toHaveLength(0);

    // Still the old key in Bark: the test push cannot be read.
    await delivery().test('user-a', channel);
    expect(bark.received.at(-1)?.shown).toBe('Decryption Failed');
    bark.devices.set('DEVICEA1', { key: fresh.key, iv: fresh.iv });
    await delivery().test('user-a', channel);
    expect(bark.received.at(-1)?.shown).toEqual(
      expect.objectContaining({ title: 'Big Money test' }),
    );
  });

  it("refuses another person's channel and a target that is not https", async () => {
    const channel = await phone('user-a', 'DEVICEA1');
    expect(() => delivery().regenerateKey('user-c', channel)).toThrow(
      'channel-not-found',
    );
    await expect(delivery().test('user-c', channel)).rejects.toThrow(
      'channel-not-found',
    );
    expect(() => delivery().remove('user-c', channel)).toThrow(
      'channel-not-found',
    );
    expect(() => delivery('profile-b').remove('user-a', channel)).toThrow(
      'channel-not-found',
    );
    expect(delivery().list('user-c')).toEqual([]);
    expect(delivery().list('user-a')).toHaveLength(1);
    for (const target of [
      'http://bark.test/DEVICEA1',
      'https://user:pass@bark.test/DEVICEA1',
      'not a key!',
    ]) {
      expect(() =>
        delivery().create('user-a', { target, appUrl: APP }),
      ).toThrow('invalid-bark-target');
    }
  });

  it('sends each push once when two runs deliver at the same time', async () => {
    const channel = await phone('user-a', 'DEVICEA1');
    raise(low('acct-1', '100'), low('acct-2', '200'));
    let release = (): void => undefined;
    bark.hold = new Promise(resolve => {
      release = resolve;
    });
    const runs = [
      delivery().deliver(channel, false),
      delivery().deliver(channel, false),
    ];
    await new Promise(resolve => setTimeout(resolve, 50));
    release();
    await Promise.all(runs);
    expect(bark.received).toHaveLength(2);
    expect(
      db
        .prepare(
          "SELECT state, COUNT(*) AS n FROM alert_deliveries WHERE kind = 'alert' GROUP BY state",
        )
        .all(),
    ).toEqual([{ state: 'sent', n: 2 }]);
  });

  it('sends what a run claimed and never finished, once its claim is stale', async () => {
    const channel = await phone('user-a', 'DEVICEA1');
    raise(low('acct-1', '100'));
    const claim = db.prepare(
      "UPDATE alert_deliveries SET state = 'sending', claim_id = 'dead', claimed_at = ? WHERE kind = 'alert'",
    );
    // Claimed a minute ago by a run that may still be going: left alone.
    claim.run(clock - 60_000);
    await delivery().deliver(channel, false);
    expect(bark.received).toHaveLength(0);
    // Its retry is scheduled for when the claim goes stale.
    expect(queued.at(-1)).toEqual({
      channelId: channel,
      runAt: clock + 4 * 60_000,
    });
    // Claimed six minutes ago: that run died; the push goes now.
    claim.run(clock - 6 * 60_000);
    await delivery().deliver(channel, false);
    expect(bark.received).toHaveLength(1);
  });

  it('counts a push in flight toward the hourly cap', async () => {
    const channel = await phone('user-a', 'DEVICEA1');
    for (let i = 0; i < 9; i += 1) {
      raise(low(`acct-${i}`, '100'));
      await runDue();
      clock += 60_000;
    }
    queued = [];
    raise(low('acct-in-flight', '100'));
    let release = (): void => undefined;
    bark.hold = new Promise(resolve => {
      release = resolve;
    });
    const first = delivery().deliver(channel, false);
    await new Promise(resolve => setTimeout(resolve, 20));
    raise(low('acct-late', '100'));
    await delivery().deliver(channel, false);
    release();
    await first;
    // Nine sent, one in flight: the tenth of the hour. The late one waits.
    expect(bark.received).toHaveLength(10);
    expect(queued.at(-1)).toEqual({
      channelId: channel,
      runAt: T0 + 3_600_000,
    });
  });

  it('holds a push the cap moved into quiet hours until they end', async () => {
    // 21:00 in Chicago; quiet from 22:00 to 07:00 (13:00 UTC).
    clock = Date.parse('2026-12-13T03:00:00Z');
    person('user-a', { timezone: 'America/Chicago' });
    const channel = await phone('user-a', 'DEVICEA1');
    for (let i = 0; i < 10; i += 1) {
      raise(low(`acct-${i}`, '100'));
      await runDue();
      clock += 60_000;
    }
    clock = Date.parse('2026-12-13T03:50:00Z');
    raise(low('acct-late', '100'));
    await runDue();
    expect(bark.received).toHaveLength(10);
    // The cap frees at 22:00, which is quiet: it waits again, to 07:00.
    clock = Date.parse('2026-12-13T04:00:00Z');
    await runDue();
    expect(bark.received).toHaveLength(10);
    const morning = Date.parse('2026-12-13T13:00:00Z');
    expect(queued).toEqual([{ channelId: channel, runAt: morning }]);
    clock = morning;
    await runDue();
    expect(bark.received).toHaveLength(11);
  });

  it('holds a retry that lands in quiet hours until they end', async () => {
    clock = Date.parse('2026-12-13T03:58:00Z'); // 21:58 in Chicago
    person('user-a', { timezone: 'America/Chicago' });
    const channel = await phone('user-a', 'DEVICEA1');
    raise(low('acct-1', '100'));
    bark.mode = 'down';
    expect(await runDue()).toEqual([{ retry: 'BARK_SERVER_ERROR' }]);
    bark.mode = 'ok';
    clock = Date.parse('2026-12-13T04:01:00Z'); // the backoff ends at 22:01
    await delivery().deliver(channel, false);
    expect(bark.received).toHaveLength(0);
    expect(queued.at(-1)).toEqual({
      channelId: channel,
      runAt: Date.parse('2026-12-13T13:00:00Z'),
    });
  });

  it.each([
    [
      'left the profile',
      "DELETE FROM profile_members WHERE profile_id = 'profile-a' AND user_id = 'user-c'",
    ],
    ['was disabled', "UPDATE users SET enabled = 0 WHERE id = 'user-c'"],
  ])('sends nothing queued to someone who %s', async (_name, change) => {
    await phone('user-c', 'DEVICEC1');
    raise(low('acct-1', '100'));
    db.exec(change);
    await runDue();
    expect(bark.received).toHaveLength(0);
    expect(delivery().list('user-c')[0].lastDelivery).toMatchObject({
      kind: 'alert',
      state: 'suppressed',
    });
  });

  it("tells only the phone's owner that it stopped", async () => {
    const stopped = await phone('user-a', 'DEVICEA1');
    await phone('user-a', 'DEVICEA2');
    const theirs = await phone('user-c', 'DEVICEC1');
    bark.devices.delete('DEVICEA1');
    raise(low('acct-1', '100'));
    await runDue();
    bark.received = [];
    const alerts = store();
    const result = alerts.apply(
      channelAttention(readAlertChannels(db, vault, 'profile-a')),
      (clock += 1000),
    );
    delivery().fanOut(alerts.occurrences(result.surfaced));
    // Not even queued for another member's phone.
    expect(
      db
        .prepare(
          'SELECT COUNT(*) AS n FROM alert_deliveries WHERE channel_id = ? AND alert_id IN (SELECT value FROM json_each(?))',
        )
        .get(theirs, JSON.stringify(result.surfaced)),
    ).toEqual({ n: 0 });
    await runDue();
    expect(bark.received.map(push => push.raw.device_key)).toEqual([
      'DEVICEA2',
    ]);
    const isStopped = (alert: { type: string }) =>
      alert.type === 'channel.push_stopped';
    expect(
      store().list('user-a', clock).alerts.filter(isStopped),
    ).toMatchObject([{ payload: { channelId: stopped, userId: 'user-a' } }]);
    expect(store().list('user-c', clock).alerts.filter(isStopped)).toEqual([]);
  });

  it('lets only the server owner use a Bark server of their own, under its path', async () => {
    const target = 'https://bark.test/bark/DEVICEA1';
    expect(() => delivery().create('user-a', { target, appUrl: APP })).toThrow(
      'bark-server-owner-only',
    );
    ownServer('user-a');
    const made = delivery().create('user-a', { target, appUrl: APP });
    bark.devices.set('DEVICEA1', { key: made.secret.key, iv: made.secret.iv });
    await delivery().test('user-a', made.channel.id);
    expect(bark.paths).toEqual(['/bark/push']);
    // The hosted URL may carry a title and body after the key.
    expect(
      delivery().create('user-c', {
        target: 'https://api.day.app/DEVICEC1/title/body',
        appUrl: APP,
      }).channel.state,
    ).toBe('pending');
  });

  it('takes a push URL pasted with invisible characters and line breaks', async () => {
    for (const [target, deviceKey] of [
      [`​${FAKE}/DEVICEZ1​`, 'DEVICEZ1'],
      [`${FAKE}/DEVI­CEZ2﻿`, 'DEVICEZ2'],
      [`${FAKE}/\nDEVICEZ3 ⁠/title`, 'DEVICEZ3'],
      ['​DEVICEZ4 ', 'DEVICEZ4'],
    ]) {
      const made = delivery().create('user-a', { target, appUrl: APP });
      bark.devices.set(deviceKey, {
        key: made.secret.key,
        iv: made.secret.iv,
      });
      bark.received = [];
      await delivery().test('user-a', made.channel.id);
      expect(bark.received.map(push => push.raw.device_key)).toEqual([
        deviceKey,
      ]);
    }
  });

  it("stops a person's own Bark server once they no longer own the server", async () => {
    ownServer('user-a');
    const made = delivery().create('user-a', {
      target: 'https://bark.test/bark/DEVICEA1',
      appUrl: APP,
    });
    bark.devices.set('DEVICEA1', { key: made.secret.key, iv: made.secret.iv });
    await delivery().test('user-a', made.channel.id);
    await phone('user-a', 'DEVICEA2');
    bark.paths = [];
    raise(low('acct-1', '100'));
    ownServer('user-c');
    await runDue();
    // Only the phone on Bark's hosted server got it.
    expect(bark.received.map(push => push.raw.device_key)).toEqual([
      'DEVICEA2',
    ]);
    expect(bark.paths).toEqual(['/push']);
    expect(
      delivery()
        .list('user-a')
        .find(channel => channel.id === made.channel.id)?.lastDelivery,
    ).toMatchObject({
      kind: 'alert',
      state: 'suppressed',
      errorCode: 'BARK_SERVER_OWNER_ONLY',
    });
    await expect(delivery().test('user-a', made.channel.id)).rejects.toThrow(
      'bark-server-owner-only',
    );
    expect(bark.paths).toEqual(['/push']);
  });

  it.each([
    ['sent', 'ok', false],
    ['failed', 'down', true],
    ['retried', 'down', false],
    ['gone', 'gone', false],
  ] as const)(
    'leaves a newer claim alone when the run it replaced ends as %s',
    async (_name, mode, lastAttempt) => {
      const channel = await phone('user-a', 'DEVICEA1');
      raise(low('acct-1', '100'));
      if (mode === 'gone') bark.devices.delete('DEVICEA1');
      else bark.mode = mode;
      let release = (): void => undefined;
      bark.hold = new Promise(resolve => {
        release = resolve;
      });
      const slow = delivery().deliver(channel, lastAttempt);
      // Its claim went stale and another run has taken the row since.
      db.prepare(
        "UPDATE alert_deliveries SET claim_id = 'newer', claimed_at = ? WHERE state = 'sending'",
      ).run(clock);
      release();
      expect(await slow).toEqual({ retry: null });
      expect(rows()).toEqual([
        { state: 'sending', attempts: 0, claim_id: 'newer', error_code: null },
      ]);
    },
  );

  it('sends nothing more once its claim was taken over', async () => {
    const channel = await phone('user-a', 'DEVICEA1');
    raise(low('acct-1', '100'), low('acct-2', '200'));
    let release = (): void => undefined;
    bark.hold = new Promise(resolve => {
      release = resolve;
    });
    const slow = delivery().deliver(channel, false);
    db.prepare(
      "UPDATE alert_deliveries SET claim_id = 'newer' WHERE state = 'sending'",
    ).run();
    release();
    await slow;
    expect(bark.received).toHaveLength(1);
  });

  it('puts a 16-byte GCM tag after the ciphertext', () => {
    const message = testMessage(APP);
    const key = 'k'.repeat(32);
    const iv = 'i'.repeat(12);
    const sealed = Buffer.from(encryptForBark(message, key, iv), 'base64');
    // GCM keeps the length, so decrypting all but the last 16 bytes gives
    // the whole JSON, and those 16 are the tag Node computes for it.
    const body = sealed.subarray(0, -16);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const plain = createDecipheriv('aes-256-gcm', key, iv, {
      authTagLength: 16,
    });
    plain.setAuthTag(sealed.subarray(-16));
    const text = Buffer.concat([plain.update(body), plain.final()]);
    expect(JSON.parse(text.toString('utf8'))).toMatchObject({
      title: message.title,
      body: message.body,
    });
    expect(Buffer.concat([cipher.update(text), cipher.final()])).toEqual(body);
    expect(cipher.getAuthTag()).toHaveLength(16);
    expect(sealed.length - text.length).toBe(16);
  });

  it("decrypts Bark's documented example with the key and IV as their characters", () => {
    // docs/en-us/encryption.md at Finb/Bark 4fbac547: AES-128-CBC, key
    // "1234567890123456", IV "1111111111111111", base64 ciphertext.
    const decipher = createDecipheriv(
      'aes-128-cbc',
      Buffer.from('1234567890123456', 'utf8'),
      Buffer.from('1111111111111111', 'utf8'),
    );
    const plain = Buffer.concat([
      decipher.update(
        Buffer.from(
          'd3QhjQjP5majvNt5CjsvFWwqqj2gKl96RFj5OO+u6ynTt7lkyigDYNA3abnnCLpr',
          'base64',
        ),
      ),
      decipher.final(),
    ]).toString('utf8');
    expect(JSON.parse(plain)).toEqual({ body: 'test', sound: 'birdsong' });
  });

  it('never keeps the keys where they can be read, or logs them', async () => {
    const log = vi.spyOn(console, 'log').mockReturnValue(undefined);
    const warn = vi.spyOn(console, 'warn').mockReturnValue(undefined);
    try {
      const made = delivery().create('user-a', {
        target: `${FAKE}/DEVICEA1`,
        appUrl: APP,
      });
      bark.devices.set('DEVICEA1', { key: made.secret.key, iv: null });
      await delivery().test('user-a', made.channel.id);
      const stored = JSON.stringify(
        db.prepare('SELECT * FROM alert_channels').all(),
      );
      const listed = JSON.stringify(delivery().list('user-a'));
      const logged = JSON.stringify([log.mock.calls, warn.mock.calls]);
      for (const secret of [made.secret.key, 'DEVICEA1', 'api.day.app']) {
        expect(stored).not.toContain(secret);
        expect(listed).not.toContain(secret);
        expect(logged).not.toContain(secret);
      }
    } finally {
      log.mockRestore();
      warn.mockRestore();
    }
  });
});

describe('phone delivery schema', () => {
  it('migrates up, down and up again, keeping person settings', () => {
    const shape = () => ({
      tables: db
        .prepare<[], { name: string }>(
          `SELECT name FROM sqlite_master WHERE type = 'table'
             AND name IN ('alert_channels', 'alert_deliveries') ORDER BY name`,
        )
        .all()
        .map(row => row.name),
      columns: db
        .prepare<[], { name: string }>(
          `PRAGMA table_info(alert_person_settings)`,
        )
        .all()
        .map(row => row.name)
        .filter(name => name === 'quiet_hours' || name === 'lock_screen'),
    });
    const up = {
      tables: ['alert_channels', 'alert_deliveries'],
      columns: ['quiet_hours', 'lock_screen'],
    };
    person('user-a', { summaryTime: '06:30' });
    expect(shape()).toEqual(up);
    dropAlertDelivery(db);
    expect(shape()).toEqual({ tables: [], columns: [] });
    addAlertDelivery(db);
    expect(shape()).toEqual(up);
    // The person's own settings survived; the new ones are back to defaults.
    expect(
      createAlertSettings(db, vault, 'profile-a', () => []).read('user-a')
        .person,
    ).toMatchObject({
      summaryTime: '06:30',
      quietHours: { start: '22:00', end: '07:00' },
      lockScreen: 'detailed',
    });
  });
});
