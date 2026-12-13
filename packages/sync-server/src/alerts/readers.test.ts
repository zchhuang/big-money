import { randomBytes } from 'node:crypto';

import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ConnectionHealth } from '#connectors/health';
import type { Observation, Source } from '#financial/models';
import { applyFinancialSchema } from '#financial/schema';
import { createFinancialStore } from '#financial/store';
import { createVault } from '#plaid/vault';
import { addPerson, createOwnerTables } from '#profiles/testing';

import { evaluateJob } from './jobs';
import type {
  AlertView,
  LargeBatchPayload,
  LargeTransactionPayload,
} from './models';
import {
  readLargeTransactions,
  readLowBalances,
  readProfileReports,
} from './readers';
import { addAlertTables } from './schema';
import { recoversAt } from './sources/balance-low';
import type { ConnectionFacts } from './sources/connection-attention';

import {
  createAlertHousekeeping,
  createAlertSettings,
  createAlertStore,
} from './index';

// `transaction.large` end to end on real storage: the financial store's
// first-seen reads, the alert store's marks and event path, and evaluations
// run in the order a refresh causes them. Invented fixture data only.
const vault = createVault(randomBytes(32));
const usd = { code: 'USD', scale: 2 };
const DAY = 86_400_000;
const T0 = Date.parse('2026-12-10T15:00:00Z');
const PROFILE = 'profile-a';

let db: Database.Database;
let now = T0;
let version = 0;
/** When each connection was linked: the first time a test lists it. */
let linkTimes: Map<string, string>;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  at(T0);
  version = 0;
  linkTimes = new Map();
  db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  createOwnerTables(db);
  addPerson(db, 'user-a', PROFILE, ['budget-a']);
  addPerson(db, 'user-b', 'profile-b', ['budget-b']);
  applyFinancialSchema(db);
  addAlertTables(db);
});
afterEach(() => {
  db.close();
  vi.useRealTimers();
});

function at(ms: number) {
  now = ms;
  vi.setSystemTime(ms);
}
function later(ms: number) {
  at(now + ms);
}
function day(ms: number) {
  return new Date(ms).toISOString().slice(0, 10);
}

const financial = () => createFinancialStore(db, vault, PROFILE);
const alerts = () => createAlertStore(db, vault, PROFILE);

function source(connectionId: string): Source {
  return { provider: 'plaid', connectionId };
}

function account(
  connectionId: string,
  externalId: string,
  name: string,
  type: 'bank' | 'credit_card' | 'loan' = 'bank',
  currency = usd,
) {
  const { id } = financial().registerAccount(source(connectionId), externalId, {
    name,
    type,
    currency,
  });
  return { id, externalId };
}
type Account = ReturnType<typeof account>;

function charge(
  connectionId: string,
  acct: Account,
  externalId: string,
  minor: string,
  patch: Partial<Observation> = {},
) {
  version += 1;
  const [result] = financial().ingest(source(connectionId), [
    {
      externalId,
      sourceAccountId: acct.externalId,
      accountId: acct.id,
      version,
      observedAt: new Date(now).toISOString(),
      date: day(now),
      amount: { ...usd, minor },
      description: `Fixture purchase ${externalId}`,
      status: 'posted',
      verification: 'verified',
      raw: { fixture: true },
      ...patch,
    },
  ]);
  return result.id;
}

function connection(connectionId: string, collected: boolean): ConnectionFacts {
  if (!linkTimes.has(`plaid:${connectionId}`)) {
    linkTimes.set(`plaid:${connectionId}`, new Date(now).toISOString());
  }
  const health: ConnectionHealth = {
    state: collected ? 'healthy' : 'pending',
    action: null,
    code: null,
    message: null,
    lastSuccessAt: collected ? new Date(now).toISOString() : null,
    lastFailureAt: null,
    nextRunAt: null,
  };
  return {
    provider: 'plaid',
    connectionId,
    institution: { name: 'Fixture Credit Union' },
    health,
  };
}

/** One evaluation, as the job runs it, with the connections listed then. */
function evaluate(...connections: ConnectionFacts[]) {
  const evaluatedAt = Date.now();
  const report = readLargeTransactions({
    financial: financial(),
    alerts: alerts(),
    connections,
    linkedAt: linkTimes,
    evaluatedAt,
  });
  return alerts().applyEvents(report, evaluatedAt, Date.now());
}

function alertsOf(type: AlertView['type']): AlertView[] {
  return alerts()
    .list('user-a', now)
    .alerts.filter(alert => alert.type === type);
}

function inbox(): AlertView[] {
  return alertsOf('transaction.large');
}

function kindOf(alert: AlertView) {
  const { payload } = alert;
  return 'kind' in payload ? payload.kind : null;
}

function payloadOf(alert: AlertView): LargeTransactionPayload {
  const { payload } = alert;
  if (!('kind' in payload) || payload.kind !== 'transaction') {
    throw new Error('not one large transaction');
  }
  return payload;
}

function batchOf(alert: AlertView): LargeBatchPayload {
  const { payload } = alert;
  if (!('kind' in payload) || payload.kind !== 'batch') {
    throw new Error('not a batch');
  }
  return payload;
}

/** A connection linked and collected once, its initial import history. */
function linked(connectionId = 'item-1') {
  const checking = account(connectionId, 'acct-checking', 'Fixture Checking');
  evaluate(connection(connectionId, false));
  later(60_000);
  // The initial import: a large charge from yesterday among it.
  charge(connectionId, checking, 'initial-1', '-90000');
  later(60_000);
  evaluate(connection(connectionId, true));
  return checking;
}

describe('transaction.large', () => {
  it('alerts once on a large outflow that arrives after the initial import', () => {
    const checking = linked();
    expect(inbox()).toEqual([]);

    later(3_600_000);
    const id = charge('item-1', checking, 'sofa', '-64999', {
      counterparty: { name: 'Fixture Furniture', kind: 'merchant' },
    });
    evaluate(connection('item-1', true));
    later(60_000);
    evaluate(connection('item-1', true));

    const [alert] = inbox();
    expect(inbox()).toHaveLength(1);
    expect(alert.state).toBe('open');
    expect(alert.severity).toBe('info');
    expect(payloadOf(alert)).toEqual({
      kind: 'transaction',
      provider: 'plaid',
      connectionId: 'item-1',
      accountId: checking.id,
      accountName: 'Fixture Checking',
      transactionId: id,
      amount: { ...usd, minor: '-64999' },
      merchant: 'Fixture Furniture',
      date: day(now - 60_000),
      pending: false,
    });
  });

  it.each([
    ['an inflow', '90000', {}],
    ['an outflow under the threshold', '-49999', {}],
    ['a transfer the bank names as one', '-90000', { transferHint: true }],
  ] satisfies Array<[string, string, Partial<Observation>]>)(
    'raises nothing for %s',
    (_name, minor, patch) => {
      const checking = linked();
      later(3_600_000);
      charge('item-1', checking, 'other', minor, patch);
      evaluate(connection('item-1', true));
      expect(inbox()).toEqual([]);
    },
  );

  it('raises nothing in a loan account or another currency', () => {
    linked();
    const loan = account('item-1', 'acct-loan', 'Fixture Loan', 'loan');
    const euros = account('item-1', 'acct-eur', 'Fixture Euro', 'bank', {
      code: 'EUR',
      scale: 2,
    });
    later(3_600_000);
    charge('item-1', loan, 'loan-1', '-90000');
    charge('item-1', euros, 'eur-1', '-90000', {
      amount: { code: 'EUR', scale: 2, minor: '-90000' },
    });
    evaluate(connection('item-1', true));
    expect(inbox()).toEqual([]);
  });

  it('keeps pending then posted as one alert, read stays read, and the amount follows', () => {
    const checking = linked();
    later(3_600_000);
    charge('item-1', checking, 'pending-1', '-60000', { status: 'pending' });
    evaluate(connection('item-1', true));
    const [pending] = inbox();
    expect(payloadOf(pending).pending).toBe(true);
    // Pending or posted is sealed: the plain columns say neither.
    expect(
      db.prepare('SELECT variant FROM alerts WHERE id = ?').get(pending.id),
    ).toEqual({ variant: 'event' });
    alerts().markRead('user-a', [pending.id], now);

    later(DAY);
    charge('item-1', checking, 'posted-1', '-61500', {
      replacesExternalId: 'pending-1',
    });
    evaluate(connection('item-1', true));

    const [posted] = inbox();
    expect(inbox()).toHaveLength(1);
    expect(posted.id).toBe(pending.id);
    expect(payloadOf(posted)).toMatchObject({
      pending: false,
      amount: { ...usd, minor: '-61500' },
    });
    expect(posted.isRead).toBe(true);
  });

  it('resolves when a pending charge is removed', () => {
    const checking = linked();
    later(3_600_000);
    charge('item-1', checking, 'hold-1', '-70000', { status: 'pending' });
    evaluate(connection('item-1', true));
    later(DAY);
    charge('item-1', checking, 'hold-1', '-70000', { status: 'removed' });
    evaluate(connection('item-1', true));

    const [alert] = inbox();
    expect(alert.state).toBe('resolved');
  });

  it('resolves when the other side of a transfer arrives later', () => {
    const checking = linked();
    const savings = account('item-1', 'acct-savings', 'Fixture Savings');
    later(3_600_000);
    charge('item-1', checking, 'out-1', '-80000', {
      description: 'Online transfer to savings',
    });
    evaluate(connection('item-1', true));
    expect(inbox()[0].state).toBe('open');

    later(DAY);
    charge('item-1', savings, 'in-1', '80000', {
      description: 'Online transfer from checking',
      date: day(now - DAY),
    });
    evaluate(connection('item-1', true));
    expect(inbox().map(alert => alert.state)).toEqual(['resolved']);
  });

  it('raises nothing for history loaded later, dated before the arrival window', () => {
    const checking = linked();
    later(3_600_000);
    charge('item-1', checking, 'old-1', '-90000', {
      date: day(now - 4 * DAY),
    });
    evaluate(connection('item-1', true));
    expect(inbox()).toEqual([]);
  });

  it('raises nothing for a connection added later, nor for a re-link of the same bank', () => {
    linked('item-1');
    later(DAY);
    // A second bank, linked while the first is already watched: its initial
    // import alerts nothing, whether the first evaluation sees it before or
    // after its first collection.
    const card = account('item-2', 'acct-card', 'Fixture Card', 'credit_card');
    charge('item-2', card, 'card-initial', '-120000');
    later(60_000);
    evaluate(connection('item-1', true), connection('item-2', true));
    expect(inbox()).toEqual([]);

    // Re-linked: a new Item for the old bank, its rows imported again into
    // new accounts. The old Item is gone, and with it its mark.
    later(DAY);
    const again = account('item-3', 'acct-checking', 'Fixture Checking');
    charge('item-3', again, 'reimport-1', '-90000');
    evaluate(connection('item-2', true), connection('item-3', false));
    later(60_000);
    charge('item-3', again, 'reimport-2', '-95000');
    later(60_000);
    evaluate(connection('item-2', true), connection('item-3', true));
    expect(inbox()).toEqual([]);
    expect([...alerts().marks('transaction.large').keys()].sort()).toEqual([
      'plaid:item-2',
      'plaid:item-3',
    ]);

    // After that, new charges on both alert.
    later(3_600_000);
    charge('item-3', again, 'new-1', '-90000');
    charge('item-2', card, 'new-2', '-90000');
    evaluate(connection('item-2', true), connection('item-3', true));
    expect(inbox()).toHaveLength(2);
  });

  it('starts no cutoff on a first refresh that found nothing, so the import that follows raises nothing', () => {
    const checking = account('item-1', 'acct-checking', 'Fixture Checking');
    // The bank is still preparing the import: the refresh works, empty.
    evaluate(connection('item-1', true));
    expect(alerts().marks('transaction.large').size).toBe(0);
    later(3_600_000);
    // The import arrives: 30 days, recent large charges among it.
    charge('item-1', checking, 'import-1', '-90000');
    charge('item-1', checking, 'import-2', '-75000', {
      date: day(now - DAY),
    });
    evaluate(connection('item-1', true));
    later(60_000);
    evaluate(connection('item-1', true));
    expect(inbox()).toEqual([]);
    expect([...alerts().marks('transaction.large').keys()]).toEqual([
      'plaid:item-1',
    ]);

    later(3_600_000);
    charge('item-1', checking, 'after-1', '-90000');
    evaluate(connection('item-1', true));
    expect(inbox().map(alert => payloadOf(alert).merchant)).toEqual([
      'Fixture purchase after-1',
    ]);
  });

  it('starts the cutoff a week after linking when the connection delivered nothing', () => {
    const quiet = account('item-1', 'acct-quiet', 'Fixture Quiet');
    evaluate(connection('item-1', true));
    later(6 * DAY);
    evaluate(connection('item-1', true));
    expect(alerts().marks('transaction.large').size).toBe(0);
    later(DAY);
    evaluate(connection('item-1', true));
    expect(alerts().marks('transaction.large').size).toBe(1);

    later(3_600_000);
    charge('item-1', quiet, 'first-ever', '-90000');
    evaluate(connection('item-1', true));
    expect(inbox()).toHaveLength(1);
  });

  it('raises the five largest one by one and the rest as one batch, once', () => {
    const checking = linked();
    later(3_600_000);
    const amounts = [
      '-51000',
      '-52000',
      '-90000',
      '-53000',
      '-80000',
      '-70000',
      '-60000',
    ];
    const ids = amounts.map((minor, i) =>
      charge('item-1', checking, `pile-${i}`, minor),
    );
    evaluate(connection('item-1', true));
    // Read again inside the overlap window: nothing more.
    later(60_000);
    evaluate(connection('item-1', true));

    const singles = inbox().filter(alert => kindOf(alert) === 'transaction');
    expect(singles.map(alert => payloadOf(alert).amount.minor).sort()).toEqual([
      '-53000',
      '-60000',
      '-70000',
      '-80000',
      '-90000',
    ]);
    const batches = inbox().filter(alert => kindOf(alert) === 'batch');
    expect(batches).toHaveLength(1);
    expect(batchOf(batches[0])).toEqual({
      kind: 'batch',
      provider: 'plaid',
      connectionId: 'item-1',
      institutionName: 'Fixture Credit Union',
      transactionIds: [ids[1], ids[0]],
    });
  });

  // Known limit (ALERTS.md): a bank that drops a pending charge and posts
  // it as a new transaction, without saying which pending one it replaces,
  // gives two alerts: the first resolves, the second opens.
  it.fails('keeps one alert when a posted charge replaces a pending one without saying so', () => {
    const checking = linked();
    later(3_600_000);
    charge('item-1', checking, 'hold-2', '-60000', { status: 'pending' });
    evaluate(connection('item-1', true));
    later(DAY);
    charge('item-1', checking, 'hold-2', '-60000', { status: 'removed' });
    charge('item-1', checking, 'posted-2', '-60000');
    evaluate(connection('item-1', true));
    expect(inbox()).toHaveLength(1);
  });

  // Known limit (ALERTS.md): a small hold that posts large (a $1 card check
  // that posts at $800) keeps its first arrival, so it is not new again.
  it.fails('alerts when a small pending hold posts as a large charge', () => {
    const checking = linked();
    later(3_600_000);
    charge('item-1', checking, 'small-hold', '-100', { status: 'pending' });
    evaluate(connection('item-1', true));
    later(3_600_000);
    evaluate(connection('item-1', true));
    later(DAY);
    charge('item-1', checking, 'grown', '-80000', {
      replacesExternalId: 'small-hold',
    });
    evaluate(connection('item-1', true));
    expect(inbox()).toHaveLength(1);
  });

  it('leaves an event open for a week, then resolves it in the sweep', () => {
    const checking = linked();
    later(3_600_000);
    charge('item-1', checking, 'big-1', '-90000');
    evaluate(connection('item-1', true));
    const housekeeping = createAlertHousekeeping(db);

    later(6 * DAY);
    housekeeping.expireEvents(['transaction.large'], now - 7 * DAY, now);
    expect(inbox()[0].state).toBe('open');
    later(2 * DAY);
    housekeeping.expireEvents(['transaction.large'], now - 7 * DAY, now);
    expect(inbox()[0].state).toBe('resolved');
  });

  it('never raises a resolved event again, even when a later evaluation reads it once more', () => {
    const checking = linked();
    later(3_600_000);
    charge('item-1', checking, 'big-2', '-90000');
    evaluate(connection('item-1', true));
    // Resolved at once (the sweep, run with a cutoff in the future here),
    // then read again inside the next evaluation's overlap window.
    createAlertHousekeeping(db).expireEvents(
      ['transaction.large'],
      now + 1,
      now,
    );
    later(60_000);
    evaluate(connection('item-1', true));
    expect(inbox().map(alert => alert.state)).toEqual(['resolved']);
  });

  it('refuses a report of the wrong kind and a payload it could not read back, storing nothing', () => {
    const store = alerts();
    const draft = {
      type: 'transaction.large' as const,
      dedupeKey: 'txn:fixture',
      severity: 'info' as const,
      variant: 'posted',
      payload: {
        kind: 'transaction' as const,
        provider: 'plaid',
        connectionId: 'item-1',
        accountId: 'acct',
        accountName: 'Fixture Checking',
        transactionId: 'fixture',
        amount: { ...usd, minor: '-90000' },
        merchant: 'Fixture Furniture',
        date: '2026-12-10',
        pending: false,
      },
    };
    const event = {
      kind: 'event' as const,
      type: 'transaction.large' as const,
      current: [draft],
      ended: [],
      gone: [],
      marked: [],
      unmarked: [],
    };
    // An event type through the condition path would resolve every event
    // the report did not list.
    expect(() =>
      store.apply(
        { type: 'transaction.large', subjects: [], raised: [], unknown: [] },
        now,
      ),
    ).toThrow('alert-report-kind');
    expect(() =>
      store.applyEvents(
        { ...event, type: 'connection.attention', current: [] },
        now,
      ),
    ).toThrow('alert-report-kind');
    expect(() =>
      store.applyEvents(
        {
          ...event,
          current: [{ ...draft, payload: { ...draft.payload, date: 'soon' } }],
        },
        now,
      ),
    ).toThrow('alert-payload-invalid');
    expect(inbox()).toEqual([]);
    store.applyEvents(event, now);
    expect(inbox().map(alert => payloadOf(alert).merchant)).toEqual([
      'Fixture Furniture',
    ]);
  });

  it('applies event reports from the evaluation job', async () => {
    const checking = linked();
    later(3_600_000);
    charge('item-1', checking, 'job-1', '-90000');
    const job = evaluateJob({
      openAlerts: () => alerts(),
      readReports: (profileId, _signal, evaluatedAt) => [
        readLargeTransactions({
          financial: createFinancialStore(db, vault, profileId),
          alerts: createAlertStore(db, vault, profileId),
          connections: [connection('item-1', true)],
          linkedAt: linkTimes,
          evaluatedAt,
        }),
      ],
      watchedProfiles: () => [],
      housekeeping: createAlertHousekeeping(db),
      resolveJobs: () => null,
      now: () => Date.now(),
    });
    await job.run({
      owner: { kind: 'profile', id: PROFILE },
      payload: {},
      signal: new AbortController().signal,
    } as Parameters<typeof job.run>[0]);
    expect(inbox()).toHaveLength(1);
  });
});

describe('keys that do not show what they stand for', () => {
  it('stores a large transaction under a keyed digest, not its id', () => {
    const checking = linked();
    later(3_600_000);
    const id = charge('item-1', checking, 'secret-1', '-90000');
    evaluate(connection('item-1', true));
    const rows = db
      .prepare<[], { dedupe_key: string }>(
        `SELECT dedupe_key FROM alerts WHERE type = 'transaction.large'`,
      )
      .all();
    expect(rows).toHaveLength(1);
    expect(rows[0].dedupe_key).not.toContain(id);
    expect(rows[0].dedupe_key).not.toContain('txn:');
    // The same transaction gives the same key: raised once.
    later(60_000);
    evaluate(connection('item-1', true));
    expect(inbox()).toHaveLength(1);
  });

  it('keeps an alert raised under a plain key (before M4.2) as one alert, until it ends', () => {
    const checking = linked();
    later(3_600_000);
    const id = charge('item-1', checking, 'legacy-1', '-60000', {
      status: 'pending',
    });
    // As M4.1 stored it: the key names the transaction.
    alerts().applyEvents(
      {
        kind: 'event',
        type: 'transaction.large',
        current: [
          {
            type: 'transaction.large',
            dedupeKey: `txn:${id}`,
            severity: 'info',
            variant: 'event',
            payload: {
              kind: 'transaction',
              provider: 'plaid',
              connectionId: 'item-1',
              accountId: checking.id,
              accountName: 'Fixture Checking',
              transactionId: id,
              amount: { ...usd, minor: '-60000' },
              merchant: 'Fixture purchase legacy-1',
              date: day(now),
              pending: true,
            },
          },
        ],
        ended: [],
        gone: [],
        marked: [],
        unmarked: [],
      },
      now,
    );
    later(60_000);
    evaluate(connection('item-1', true));
    later(DAY);
    charge('item-1', checking, 'legacy-posted', '-61000', {
      replacesExternalId: 'legacy-1',
    });
    evaluate(connection('item-1', true));
    expect(inbox().map(alert => payloadOf(alert).amount.minor)).toEqual([
      '-61000',
    ]);
    later(DAY);
    charge('item-1', checking, 'legacy-posted', '-61000', {
      status: 'removed',
    });
    evaluate(connection('item-1', true));
    expect(inbox().map(alert => alert.state)).toEqual(['resolved']);
  });
});

describe('balance.low', () => {
  function balance(minor: string | null) {
    version += 1;
    financial().ingestBatch({
      source: source('item-1'),
      version,
      observedAt: new Date(now).toISOString(),
      accounts: [
        {
          externalId: 'acct-checking',
          definition: { name: 'Fixture Checking', type: 'bank', currency: usd },
          balance:
            minor === null
              ? null
              : {
                  current: { ...usd, minor },
                  asOf: new Date(now).toISOString(),
                },
        },
      ],
      transactions: [],
      coverage: { kind: 'partial', removed: [] },
      rejected: [],
    });
  }

  // On, watching the checking account at 200.00 (as an evaluation would
  // read it from settings).
  function watchLow(enabled = true) {
    const accountId = account('item-1', 'acct-checking', 'Fixture Checking').id;
    createAlertSettings(db, vault, PROFILE, () =>
      financial().accounts(),
    ).change(
      'user-a',
      {
        profile: {
          'balance.low': {
            enabled,
            accounts: [{ accountId, threshold: { ...usd, minor: '20000' } }],
          },
        },
      },
      Date.now(),
    );
  }
  beforeEach(() => watchLow());

  function states() {
    return alertsOf('balance.low').map(alert => alert.state);
  }

  function evaluateLow(threshold = '20000') {
    const watched = [
      {
        accountId: account('item-1', 'acct-checking', 'Fixture Checking').id,
        threshold: { ...usd, minor: threshold },
      },
    ];
    const evaluatedAt = Date.now();
    return alerts().apply(
      readLowBalances({ financial: financial(), alerts: alerts(), watched }),
      evaluatedAt,
      Date.now(),
    );
  }

  it('alerts below the threshold, keeps one alert while low, and resolves once it clears the margin', () => {
    balance('15000');
    evaluateLow();
    later(3_600_000);
    balance('12000');
    evaluateLow();
    const [low] = alertsOf('balance.low');
    expect(alertsOf('balance.low')).toHaveLength(1);
    expect(low.state).toBe('open');
    expect(low.severity).toBe('warning');
    expect(low.payload).toEqual({
      accountId: account('item-1', 'acct-checking', 'Fixture Checking').id,
      accountName: 'Fixture Checking',
      balance: { ...usd, minor: '12000' },
      threshold: { ...usd, minor: '20000' },
      // 200.00 plus the larger of 5% (10.00) and 25.00.
      recoversAt: { ...usd, minor: '22500' },
      asOf: new Date(now).toISOString(),
    });

    later(3_600_000);
    balance('22500');
    evaluateLow();
    const [resolved] = alertsOf('balance.low');
    expect(states()).toEqual(['resolved']);
    // It resolves with the balance that cleared it, and says why.
    expect(resolved.payload).toMatchObject({
      balance: { ...usd, minor: '22500' },
      ended: 'recovered',
    });
    const keys = JSON.stringify(
      db
        .prepare(`SELECT dedupe_key FROM alerts WHERE type = 'balance.low'`)
        .all(),
    );
    expect(keys).not.toContain(
      account('item-1', 'acct-checking', 'Fixture Checking').id,
    );
  });

  it('leaves an account with no balance as it is', () => {
    balance('15000');
    evaluateLow();
    later(3_600_000);
    // The bank stopped reporting a balance: nothing to judge.
    balance(null);
    evaluateLow();
    expect(states()).toEqual(['open']);
  });

  it('keeps one alert while the balance moves around the threshold', () => {
    const surfaced: string[] = [];
    for (const minor of ['19000', '20500', '19500', '22499']) {
      balance(minor);
      surfaced.push(...evaluateLow().surfaced);
      later(3_600_000);
    }
    // Opened once, never raised again, and still open short of 225.00.
    expect(surfaced).toHaveLength(1);
    expect(states()).toEqual(['open']);

    balance('22500');
    evaluateLow();
    later(3_600_000);
    // Back at the threshold, not below it: nothing opens.
    balance('20000');
    evaluateLow();
    expect(states()).toEqual(['resolved']);
  });

  it('raises the margin to 5% for a large threshold', () => {
    expect(recoversAt({ ...usd, minor: '10000000' })).toEqual({
      ...usd,
      minor: '10500000',
    });
    expect(recoversAt({ ...usd, minor: '20000' })).toEqual({
      ...usd,
      minor: '22500',
    });
  });

  it('cannot be reopened by an evaluation read before it was turned off', () => {
    balance('15000');
    evaluateLow();
    later(3_600_000);
    // An evaluation reads its report while low balances are on...
    const evaluatedAt = Date.now();
    const report = readLowBalances({
      financial: financial(),
      alerts: alerts(),
      watched: [
        {
          accountId: account('item-1', 'acct-checking', 'Fixture Checking').id,
          threshold: { ...usd, minor: '20000' },
        },
      ],
    });
    // ...the person turns them off before it is applied...
    later(1000);
    watchLow(false);
    // ...and it is applied late, and again later, as if newer.
    alerts().apply(report, evaluatedAt, Date.now());
    later(1000);
    alerts().apply(report, Date.now(), Date.now());

    const [low] = alertsOf('balance.low');
    expect(states()).toEqual(['resolved']);
    expect(low.payload).toMatchObject({ ended: 'turned-off' });
  });

  it('drops a report read before it was turned off, even once it is back on', () => {
    balance('15000');
    evaluateLow();
    later(3_600_000);
    const evaluatedAt = Date.now();
    const report = readLowBalances({
      financial: financial(),
      alerts: alerts(),
      watched: [
        {
          accountId: account('item-1', 'acct-checking', 'Fixture Checking').id,
          threshold: { ...usd, minor: '20000' },
        },
      ],
    });
    later(1000);
    watchLow(false);
    later(1000);
    watchLow(true);
    alerts().apply(report, evaluatedAt, Date.now());
    expect(states()).toEqual(['resolved']);
  });

  it('raises nothing for an account without a balance yet', () => {
    account('item-1', 'acct-checking', 'Fixture Checking');
    evaluateLow();
    expect(alertsOf('balance.low')).toEqual([]);
  });

  it('resolves, not deletes, the alert of an account no longer watched, and says so', () => {
    balance('15000');
    evaluateLow();
    later(3_600_000);
    // The last watched account is unwatched: nothing is watched now.
    alerts().apply(
      readLowBalances({
        financial: financial(),
        alerts: alerts(),
        watched: [],
      }),
      Date.now(),
      Date.now(),
    );
    const [low] = alertsOf('balance.low');
    expect(alertsOf('balance.low')).toHaveLength(1);
    expect(low.state).toBe('resolved');
    expect(low.payload).toEqual({
      accountId: account('item-1', 'acct-checking', 'Fixture Checking').id,
      accountName: 'Fixture Checking',
      balance: { ...usd, minor: '15000' },
      threshold: { ...usd, minor: '20000' },
      recoversAt: { ...usd, minor: '22500' },
      asOf: expect.any(String),
      ended: 'unwatched',
    });

    // Watched again and still low: the same alert opens again, without the note.
    later(3_600_000);
    evaluateLow();
    const [again] = alertsOf('balance.low');
    expect(alertsOf('balance.low')).toHaveLength(1);
    expect(again.state).toBe('open');
    expect(again.payload).not.toHaveProperty('ended');
  });
});

describe('settings decide what is evaluated', () => {
  function evaluateProfile(...connections: ConnectionFacts[]) {
    const evaluatedAt = Date.now();
    const store = alerts();
    for (const report of readProfileReports({
      financial: financial(),
      alerts: store,
      settings: createAlertSettings(db, vault, PROFILE, () =>
        financial().accounts(),
      ),
      connections,
      linkedAt: linkTimes,
      evaluatedAt,
    })) {
      if ('kind' in report) store.applyEvents(report, evaluatedAt, Date.now());
      else store.apply(report, evaluatedAt, Date.now());
    }
  }
  function setLarge(change: object) {
    createAlertSettings(db, vault, PROFILE, () =>
      financial().accounts(),
    ).change('user-a', { profile: { 'transaction.large': change } }, now);
  }

  it('uses the threshold the profile set', () => {
    const checking = linked();
    setLarge({ threshold: { ...usd, minor: '100000' } });
    later(3_600_000);
    charge('item-1', checking, 'under-new', '-90000');
    charge('item-1', checking, 'over-new', '-120000');
    evaluateProfile(connection('item-1', true));
    expect(inbox().map(alert => payloadOf(alert).merchant)).toEqual([
      'Fixture purchase over-new',
    ]);
  });

  it('raises nothing while off, and nothing from then once turned back on', () => {
    const checking = linked();
    setLarge({ enabled: false });
    later(3_600_000);
    charge('item-1', checking, 'while-off', '-90000');
    evaluateProfile(connection('item-1', true));
    expect(inbox()).toEqual([]);

    later(60_000);
    setLarge({ enabled: true });
    later(60_000);
    evaluateProfile(connection('item-1', true));
    expect(inbox()).toEqual([]);

    later(3_600_000);
    charge('item-1', checking, 'after-on', '-90000');
    evaluateProfile(connection('item-1', true));
    expect(inbox().map(alert => payloadOf(alert).merchant)).toEqual([
      'Fixture purchase after-on',
    ]);
  });

  it('still raises a connection alert when the stored settings cannot be read', () => {
    const id = account('item-1', 'acct-checking', 'Fixture Checking').id;
    createAlertSettings(db, vault, PROFILE, () =>
      financial().accounts(),
    ).change(
      'user-a',
      {
        profile: {
          'balance.low': {
            enabled: true,
            accounts: [{ accountId: id, threshold: { ...usd, minor: '5000' } }],
          },
        },
      },
      now,
    );
    // Damaged (or sealed under another key).
    db.prepare(`UPDATE alert_profile_settings SET params = 'not-sealed'`).run();
    const warn = vi.spyOn(console, 'warn').mockReturnValue(undefined);
    try {
      const loginExpired = connection('item-2', true);
      loginExpired.health = {
        ...loginExpired.health,
        state: 'action_needed',
        action: 'reauthorize',
        code: 'ITEM_LOGIN_REQUIRED',
      };
      evaluateProfile(loginExpired);
      later(60_000);
      evaluateProfile(loginExpired);
      expect(
        alertsOf('connection.attention').map(alert => alert.state),
      ).toEqual(['open']);
      // One warning, with the type and nothing of what was stored.
      expect(warn.mock.calls).toEqual([
        ['alert-settings-unreadable', { type: 'balance.low' }],
      ]);
    } finally {
      warn.mockRestore();
    }
  });

  it('evaluates low balances only when they are on', () => {
    version += 1;
    financial().ingestBatch({
      source: source('item-1'),
      version,
      observedAt: new Date(now).toISOString(),
      accounts: [
        {
          externalId: 'acct-checking',
          definition: { name: 'Fixture Checking', type: 'bank', currency: usd },
          balance: {
            current: { ...usd, minor: '1000' },
            asOf: new Date(now).toISOString(),
          },
        },
      ],
      transactions: [],
      coverage: { kind: 'partial', removed: [] },
      rejected: [],
    });
    const id = account('item-1', 'acct-checking', 'Fixture Checking').id;
    const watch = (enabled: boolean) =>
      createAlertSettings(db, vault, PROFILE, () =>
        financial().accounts(),
      ).change(
        'user-a',
        {
          profile: {
            'balance.low': {
              enabled,
              accounts: [
                { accountId: id, threshold: { ...usd, minor: '5000' } },
              ],
            },
          },
        },
        now,
      );
    watch(false);
    evaluateProfile(connection('item-1', true));
    expect(alertsOf('balance.low')).toEqual([]);
    watch(true);
    evaluateProfile(connection('item-1', true));
    expect(alertsOf('balance.low').map(alert => alert.state)).toEqual(['open']);
    watch(false);
    expect(alertsOf('balance.low').map(alert => alert.state)).toEqual([
      'resolved',
    ]);
  });
});
