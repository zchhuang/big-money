import { randomBytes } from 'node:crypto';
import { rmSync } from 'node:fs';

import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { connectionHealth } from '#connectors/health';
import type { ConnectionHealth } from '#connectors/health';
import type { ConnectorFailure } from '#connectors/models';
import {
  connectorRefreshJob,
  enqueueRefresh,
  REFRESH_JOB,
  refreshKey,
} from '#connectors/refresh';
import { createJobs } from '#jobs/index';
import type { Jobs } from '#jobs/index';
import { applyJobsSchema } from '#jobs/schema';
import { createVault } from '#plaid/vault';
import { createProfileSchema } from '#profiles/schema';

import {
  enqueueEvaluation,
  EVALUATE_JOB,
  evaluateJob,
  SWEEP_JOB,
  sweepJob,
} from './jobs';
import type { AlertDraft, SourceReport } from './models';
import { addAlertTables } from './schema';
import { RESOLVED_KEPT_MS } from './service';
import { connectionAttention } from './sources/connection-attention';
import type { ConnectionFacts } from './sources/connection-attention';

import { createAlertStore } from './index';

const vault = createVault(randomBytes(32));
const T0 = Date.parse('2026-12-12T12:00:00Z');
// Invented names: no real institution or person.
const INSTITUTION = 'Fixture Credit Union';

let db: Database.Database;
beforeEach(() => {
  db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  db.exec('CREATE TABLE users (id TEXT PRIMARY KEY)');
  createProfileSchema(db);
  addAlertTables(db);
  for (const user of ['ana', 'ben', 'cy']) {
    db.prepare('INSERT INTO users (id) VALUES (?)').run(user);
  }
  for (const profile of ['shared', 'other']) {
    db.prepare('INSERT INTO profiles (id, created_at) VALUES (?, ?)').run(
      profile,
      '2026-12-01',
    );
  }
});
afterEach(() => db.close());

function store(profileId = 'shared') {
  return createAlertStore(db, vault, profileId);
}

function health(overrides: Partial<ConnectionHealth>): ConnectionHealth {
  return {
    state: 'healthy',
    action: null,
    code: null,
    message: null,
    lastSuccessAt: '2026-12-12T11:00:00Z',
    lastFailureAt: null,
    nextRunAt: null,
    ...overrides,
  };
}

function facts(
  connectionId: string,
  overrides: Partial<ConnectionHealth>,
): ConnectionFacts {
  return {
    provider: 'plaid',
    connectionId,
    institution: { name: INSTITUTION },
    health: health(overrides),
  };
}

const loginExpired = {
  state: 'action_needed',
  action: 'reauthorize',
  code: 'ITEM_LOGIN_REQUIRED',
} as const;

function report(...connections: ConnectionFacts[]) {
  return connectionAttention(connections);
}

describe('connection.attention source', () => {
  it('raises what Bank Sync asks the person for, in its own terms', () => {
    const result = report(
      facts('expired', loginExpired),
      facts('soon', { state: 'healthy', action: 'reauthorize_soon' }),
      facts('soon-refreshing', {
        state: 'refreshing',
        action: 'reauthorize_soon',
      }),
      facts('stale', { state: 'stale', code: 'STALE' }),
      facts('fine', { state: 'healthy' }),
    );
    expect(
      result.raised.map(draft => [
        draft.dedupeKey,
        draft.severity,
        draft.variant,
      ]),
    ).toEqual([
      ['plaid:expired', 'action', 'action:reauthorize'],
      ['plaid:soon', 'warning', 'warning:reauthorize_soon'],
      ['plaid:soon-refreshing', 'warning', 'warning:reauthorize_soon'],
      ['plaid:stale', 'warning', 'warning:stale'],
    ]);
    expect(result.raised[0].payload).toEqual({
      provider: 'plaid',
      connectionId: 'expired',
      institutionName: INSTITUTION,
      state: 'action_needed',
      action: 'reauthorize',
      code: 'ITEM_LOGIN_REQUIRED',
    });
    expect(result.unknown).toEqual([]);
  });

  it('raises refreshing that gave up with nothing to do as a warning, not an action', () => {
    const [draft] = report(
      facts('down', {
        state: 'action_needed',
        action: 'wait',
        code: 'INSTITUTION_DOWN',
      }),
    ).raised;
    expect([draft.severity, draft.variant]).toEqual([
      'warning',
      'warning:wait',
    ]);
  });

  it('does not judge a connection that is pending, refreshing or retrying', () => {
    const result = report(
      facts('pending', { state: 'pending', lastSuccessAt: null }),
      facts('refreshing', { state: 'refreshing' }),
      facts('retrying', { state: 'retrying', code: 'INSTITUTION_DOWN' }),
    );
    expect(result.raised).toEqual([]);
    expect(result.unknown).toEqual([
      'plaid:pending',
      'plaid:refreshing',
      'plaid:retrying',
    ]);
  });

  it('never carries the server message, so the app words it as the row does', () => {
    const [draft] = report(
      facts('expired', { ...loginExpired, message: 'Sign in again.' }),
    ).raised;
    expect(JSON.stringify(draft.payload)).not.toContain('Sign in');
  });
});

describe('raising and resolving', () => {
  it('does not surface a "sign in soon" alert again while refreshes come and go', () => {
    const alerts = store();
    const soon = (state: ConnectionHealth['state']) =>
      report(facts('a', { state, action: 'reauthorize_soon' }));
    const [id] = alerts.apply(soon('healthy'), T0).surfaced;
    alerts.markRead('ana', [id], T0 + 1);
    alerts.dismiss('ben', [id], T0 + 1);
    const states = ['refreshing', 'retrying', 'stale', 'healthy'] as const;
    states.forEach((state, i) => {
      expect(alerts.apply(soon(state), T0 + 10 + i).surfaced).toEqual([]);
    });
    expect(alerts.list('ana', T0 + 20).alerts[0]).toMatchObject({
      isRead: true,
      changedAt: new Date(T0).toISOString(),
    });
    expect(alerts.list('ben', T0 + 20).alerts[0].isDismissed).toBe(true);
  });

  it('raises once however often the same report is applied', () => {
    const alerts = store();
    const first = alerts.apply(report(facts('a', loginExpired)), T0);
    const second = alerts.apply(report(facts('a', loginExpired)), T0 + 1000);
    expect(first.surfaced).toHaveLength(1);
    expect(second).toEqual({ surfaced: [], resolved: [] });
    const { alerts: listed } = alerts.list('ana', T0 + 2000);
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({
      type: 'connection.attention',
      severity: 'action',
      state: 'open',
      openedAt: new Date(T0).toISOString(),
      lastSeenAt: new Date(T0 + 1000).toISOString(),
      changedAt: new Date(T0).toISOString(),
    });
  });

  it('raises once when a second database connection applies the same report', () => {
    const file = `${process.env.TMPDIR ?? '/tmp'}/alerts-${randomBytes(6).toString('hex')}.sqlite`;
    const a = new Database(file);
    a.exec('CREATE TABLE users (id TEXT PRIMARY KEY)');
    createProfileSchema(a);
    addAlertTables(a);
    a.prepare('INSERT INTO profiles (id, created_at) VALUES (?, ?)').run(
      'shared',
      '2026-12-01',
    );
    const b = new Database(file);
    try {
      createAlertStore(a, vault, 'shared').apply(
        report(facts('a', loginExpired)),
        T0,
      );
      createAlertStore(b, vault, 'shared').apply(
        report(facts('a', loginExpired)),
        T0,
      );
      expect(a.prepare('SELECT COUNT(*) AS n FROM alerts').get()).toEqual({
        n: 1,
      });
    } finally {
      a.close();
      b.close();
      rmSync(file, { force: true });
    }
  });

  it('resolves when the connection is healthy again, and reopens as new', () => {
    const alerts = store();
    const [id] = alerts.apply(report(facts('a', loginExpired)), T0).surfaced;
    alerts.markRead('ana', [id], T0 + 1);
    alerts.dismiss('ana', [id], T0 + 1);

    expect(
      alerts.apply(report(facts('a', { state: 'healthy' })), T0 + 10),
    ).toEqual({ surfaced: [], resolved: [id] });
    expect(alerts.list('ana', T0 + 11).alerts[0]).toMatchObject({
      state: 'resolved',
      resolvedAt: new Date(T0 + 10).toISOString(),
    });

    expect(
      alerts.apply(report(facts('a', loginExpired)), T0 + 20).surfaced,
    ).toEqual([id]);
    expect(alerts.list('ana', T0 + 21)).toMatchObject({
      unread: 1,
      alerts: [
        {
          id,
          state: 'open',
          isRead: false,
          isDismissed: false,
          openedAt: new Date(T0 + 20).toISOString(),
          resolvedAt: null,
        },
      ],
    });
  });

  it('resolves the alert of a connection that is gone', () => {
    const alerts = store();
    const [id] = alerts.apply(report(facts('a', loginExpired)), T0).surfaced;
    expect(alerts.apply(report(), T0 + 10).resolved).toEqual([id]);
  });

  it('keeps an alert open while its connection is refreshing or retrying', () => {
    const alerts = store();
    alerts.apply(report(facts('a', loginExpired)), T0);
    for (const state of ['refreshing', 'retrying', 'pending'] as const) {
      expect(alerts.apply(report(facts('a', { state })), T0 + 10)).toEqual({
        surfaced: [],
        resolved: [],
      });
    }
    expect(alerts.list('ana', T0 + 20).alerts[0].state).toBe('open');
  });

  it('surfaces an open alert again when what it says changes', () => {
    const alerts = store();
    const [id] = alerts.apply(
      report(facts('a', { state: 'healthy', action: 'reauthorize_soon' })),
      T0,
    ).surfaced;
    alerts.markRead('ana', [id], T0 + 1);
    alerts.dismiss('ana', [id], T0 + 1);
    expect(alerts.list('ana', T0 + 2).unread).toBe(0);

    expect(
      alerts.apply(report(facts('a', loginExpired)), T0 + 10).surfaced,
    ).toEqual([id]);
    expect(alerts.list('ana', T0 + 11)).toMatchObject({
      unread: 1,
      alerts: [
        {
          id,
          severity: 'action',
          isRead: false,
          isDismissed: false,
          openedAt: new Date(T0).toISOString(),
          changedAt: new Date(T0 + 10).toISOString(),
        },
      ],
    });
  });

  it('drops resolved alerts from the inbox after 30 days', () => {
    const alerts = store();
    alerts.apply(report(facts('a', loginExpired)), T0);
    alerts.apply(report(), T0 + 10);
    expect(alerts.list('ana', T0 + RESOLVED_KEPT_MS).alerts).toHaveLength(1);
    expect(alerts.list('ana', T0 + RESOLVED_KEPT_MS + 11).alerts).toEqual([]);
  });

  it('refuses a draft of another type, or a key that is not an identifier', () => {
    const alerts = store();
    const [draft] = report(facts('a', loginExpired)).raised;
    const bad: SourceReport[] = [
      {
        type: 'connection.attention',
        raised: [{ ...draft, dedupeKey: 'has space' }],
        unknown: [],
      },
      {
        type: 'connection.attention',
        raised: [
          {
            ...draft,
            payload: { ...draft.payload, state: 'invented' },
          } as unknown as AlertDraft,
        ],
        unknown: [],
      },
    ];
    for (const item of bad) {
      expect(() => alerts.apply(item, T0)).toThrow();
    }
    expect(alerts.list('ana', T0).alerts).toEqual([]);
  });
});

describe('who sees an alert', () => {
  it('shows a profile alert to each member, with read and dismissed their own', () => {
    const alerts = store();
    const [id] = alerts.apply(report(facts('a', loginExpired)), T0).surfaced;
    expect(alerts.markRead('ana', [id], T0 + 1)).toBe(1);
    expect(alerts.dismiss('ben', [id], T0 + 2)).toBe(1);

    expect(alerts.list('ana', T0 + 3)).toMatchObject({
      unread: 0,
      alerts: [{ id, isRead: true, isDismissed: false }],
    });
    expect(alerts.list('ben', T0 + 3)).toMatchObject({
      unread: 0,
      alerts: [{ id, isRead: false, isDismissed: true }],
    });
    expect(alerts.list('cy', T0 + 3)).toMatchObject({
      unread: 1,
      alerts: [{ id, isRead: false, isDismissed: false }],
    });
  });

  it("never shows or marks another profile's alerts", () => {
    const [id] = store('other').apply(
      report(facts('a', loginExpired)),
      T0,
    ).surfaced;
    expect(store('shared').list('ana', T0).alerts).toEqual([]);
    expect(store('shared').markRead('ana', [id], T0)).toBe(0);
    expect(store('shared').dismiss('ana', [id], T0)).toBe(0);
    expect(
      db.prepare('SELECT COUNT(*) AS n FROM alert_user_state').get(),
    ).toEqual({ n: 0 });
  });
});

describe('storage', () => {
  it('seals the payload: no name or code is stored in plain text', () => {
    store().apply(report(facts('connection-a', loginExpired)), T0);
    const text = JSON.stringify(db.prepare('SELECT * FROM alerts').all());
    expect(text).not.toContain(INSTITUTION);
    expect(text).not.toContain('ITEM_LOGIN_REQUIRED');
  });

  it('cannot open an alert moved to another profile', () => {
    store('other').apply(report(facts('a', loginExpired)), T0);
    db.prepare("UPDATE alerts SET profile_id = 'shared'").run();
    expect(() => store('shared').list('ana', T0)).toThrow();
  });

  it('goes with its profile', () => {
    const [id] = store().apply(report(facts('a', loginExpired)), T0).surfaced;
    store().markRead('ana', [id], T0);
    db.prepare("DELETE FROM profiles WHERE id = 'shared'").run();
    expect(db.prepare('SELECT COUNT(*) AS n FROM alerts').get()).toEqual({
      n: 0,
    });
    expect(
      db.prepare('SELECT COUNT(*) AS n FROM alert_user_state').get(),
    ).toEqual({ n: 0 });
  });
});

describe('alert jobs', () => {
  let jobs: Jobs | null = null;
  afterEach(async () => {
    await jobs?.stop({ graceMs: 100 });
    jobs = null;
  });

  const owner = { kind: 'profile', id: 'shared' } as const;
  const payload = { provider: 'fixture', connectionId: 'conn-1' };
  // The connection state each evaluation read, in order.
  let seen: string[] = [];
  beforeEach(() => {
    seen = [];
  });

  // The refresh job with a connector that fails as told, and evaluation
  // reading health exactly as Bank Sync does: from the refresh job's status.
  function start(
    failure: ConnectorFailure | null,
    hooks: {
      // Runs inside the refresh's after-outcome hook, before evaluation is queued.
      onOutcome?: () => void;
      // Runs after evaluation read health, before it applies the report.
      beforeApply?: () => Promise<void>;
    } = {},
  ) {
    applyJobsSchema(db);
    const system: Jobs = createJobs({
      db,
      pollMs: 5,
      concurrency: 4,
      definitions: [
        connectorRefreshJob(
          () => ({
            provider: 'fixture',
            async collect() {
              // Long enough for an evaluation queued without a delay to run
              // while the refresh is still running.
              await new Promise(resolve => setTimeout(resolve, 50));
              if (failure) throw new Error('provider detail');
              return { collected: [], skipped: [] };
            },
            classify: () =>
              failure ?? { code: 'X', action: 'wait', retryable: true },
          }),
          {
            afterOutcome: ({ owner: refreshOwner }) => {
              hooks.onOutcome?.();
              if (refreshOwner.kind === 'profile') {
                enqueueEvaluation(system, refreshOwner.id);
              }
            },
          },
        ),
        evaluateJob({
          openAlerts: profileId => createAlertStore(db, vault, profileId),
          readReports: async profileId => {
            const health = connectionHealth(
              system.status(
                { kind: 'profile', id: profileId },
                REFRESH_JOB,
                refreshKey(payload),
              ),
              null,
            );
            seen.push(health.state);
            await hooks.beforeApply?.();
            return [
              connectionAttention([
                { ...payload, institution: { name: INSTITUTION }, health },
              ]),
            ];
          },
          watchedProfiles: () => ['shared', 'shared', 'other'],
          resolveJobs: () => system,
        }),
        sweepJob({
          openAlerts: profileId => createAlertStore(db, vault, profileId),
          readReports: () => [],
          watchedProfiles: () => ['shared', 'shared', 'other'],
          resolveJobs: () => system,
        }),
      ],
    });
    jobs = system;
    return system;
  }

  async function settle(system: Jobs) {
    system.start();
    const { jobId } = enqueueRefresh(system, owner.id, payload);
    await system.waitFor(jobId, owner, { timeoutMs: 5_000 });
    const [evaluation] = system.listJobs(owner, { type: EVALUATE_JOB });
    expect(evaluation).toBeDefined();
    const done = await system.waitFor(evaluation.id, owner, {
      timeoutMs: 5_000,
    });
    expect(done.job?.state).toBe('succeeded');
  }

  it('raises an alert after a refresh fails for a login', async () => {
    const system = start({
      code: 'ITEM_LOGIN_REQUIRED',
      action: 'reauthorize',
      retryable: false,
    });
    await settle(system);
    expect(store().list('ana', Date.now()).alerts).toMatchObject([
      {
        type: 'connection.attention',
        severity: 'action',
        payload: {
          connectionId: 'conn-1',
          state: 'action_needed',
          action: 'reauthorize',
          code: 'ITEM_LOGIN_REQUIRED',
        },
      },
    ]);
  });

  it('resolves it after a refresh succeeds', async () => {
    store().apply(
      report({ ...facts('conn-1', loginExpired), provider: 'fixture' }),
      T0,
    );
    const system = start(null);
    await settle(system);
    expect(store().list('ana', Date.now()).alerts[0].state).toBe('resolved');
  });

  it('evaluates after the refresh result is recorded, even with an evaluation already running', async () => {
    let refreshStateAtOutcome: string | undefined;
    let release = (): void => undefined;
    const held = new Promise<void>(resolve => {
      release = resolve;
    });
    let first = true;
    const system = start(
      { code: 'ITEM_LOGIN_REQUIRED', action: 'reauthorize', retryable: false },
      {
        onOutcome: () => {
          refreshStateAtOutcome = system.status(
            owner,
            REFRESH_JOB,
            refreshKey(payload),
          )?.state;
        },
        // The first evaluation (a webhook's) read health mid-refresh and is
        // still running when the refresh ends.
        beforeApply: async () => {
          if (first) {
            first = false;
            await held;
          }
        },
      },
    );
    system.start();
    const refresh = enqueueRefresh(system, owner.id, payload);
    enqueueEvaluation(system, owner.id);
    await system.waitFor(refresh.jobId, owner, { timeoutMs: 5_000 });
    release();
    const [evaluation] = system.listJobs(owner, { type: EVALUATE_JOB });
    await system.waitFor(evaluation.id, owner, { timeoutMs: 5_000 });

    expect(refreshStateAtOutcome).toBe('failed');
    expect(seen[0]).toBe('refreshing');
    expect(seen.at(-1)).toBe('action_needed');
    expect(store().list('ana', Date.now()).alerts).toMatchObject([
      { state: 'open', severity: 'action' },
    ]);
  });

  it('sweeps each watched profile once', async () => {
    const system = start(null);
    system.start();
    const { jobId } = system.enqueue(SWEEP_JOB, {
      owner: { kind: 'system' },
      payload: {},
    });
    await system.waitFor(jobId, { kind: 'system' }, { timeoutMs: 5_000 });
    expect(system.listJobs(owner, { type: EVALUATE_JOB })).toHaveLength(1);
    expect(
      system.listJobs({ kind: 'profile', id: 'other' }, { type: EVALUATE_JOB }),
    ).toHaveLength(1);
  });
});
