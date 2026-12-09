import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createJobs } from '#jobs/index';
import type { JobOwner, Jobs } from '#jobs/index';
import { applyJobsSchema } from '#jobs/schema';

import type { Connector, ConnectorFailure } from './models';
import {
  connectorRefreshJob,
  enqueueRefresh,
  REFRESH_JOB,
  refreshKey,
  scheduleRefresh,
  stopRefreshing,
  unscheduleRefresh,
} from './refresh';

const profile = { kind: 'profile', id: 'profile-a' } as const;
const otherProfile = { kind: 'profile', id: 'profile-b' } as const;

// A second connector, so the job is exercised without Plaid. It records each
// collection per owner and fails as the test tells it to.
function fixtureConnector(
  profileId: string,
  log: string[],
  behavior: { fail?: { error: unknown; failure: ConnectorFailure } } = {},
): Connector {
  return {
    provider: 'fixture',
    async collect(connectionId) {
      log.push(`${profileId}:${connectionId}`);
      if (behavior.fail) throw behavior.fail.error;
      return {
        collected: [{ product: 'records', updated: 1 }],
        skipped: [],
      };
    },
    classify: () => {
      if (!behavior.fail) throw new Error('classify called without failure');
      return behavior.fail.failure;
    },
  };
}

let db: Database.Database;
let jobs: Jobs | null;
beforeEach(() => {
  db = new Database(':memory:');
  applyJobsSchema(db);
  jobs = null;
});
afterEach(async () => {
  await jobs?.stop({ graceMs: 100 });
  db.close();
});

function start(
  connectors: Record<string, (profileId: string) => Connector | null>,
) {
  jobs = createJobs({
    db,
    pollMs: 5,
    definitions: [
      connectorRefreshJob(
        (profileId, provider) => connectors[provider]?.(profileId) ?? null,
      ),
    ],
  });
  return jobs;
}

async function finish(system: Jobs, jobId: string, owner: JobOwner) {
  system.start();
  const { timedOut, job } = await system.waitFor(jobId, owner, {
    timeoutMs: 5_000,
  });
  expect(timedOut).toBe(false);
  return job;
}

describe('connectors.refresh job', () => {
  it('coalesces repeated requests for one connection and collects it once', async () => {
    const log: string[] = [];
    const system = start({ fixture: id => fixtureConnector(id, log) });
    const payload = { provider: 'fixture', connectionId: 'conn-1' };
    const first = enqueueRefresh(system, profile.id, payload);
    // A webhook and a scheduled refresh arriving before the first run.
    const second = enqueueRefresh(system, profile.id, payload, {
      rerunIfRunning: true,
    });
    const other = enqueueRefresh(system, otherProfile.id, payload);
    expect(second).toEqual({ jobId: first.jobId, joined: true });
    expect(other.joined).toBe(false);

    const job = await finish(system, first.jobId, profile);
    await system.waitFor(other.jobId, otherProfile, { timeoutMs: 5_000 });
    expect(job?.state).toBe('succeeded');
    expect(log.sort()).toEqual(['profile-a:conn-1', 'profile-b:conn-1']);
    expect(
      system.status(profile, REFRESH_JOB, refreshKey(payload)),
    ).toMatchObject({ state: 'succeeded', lastError: null });
  });

  it.each([
    {
      name: 'a permanent failure stops with its action',
      failure: {
        code: 'ITEM_LOGIN_REQUIRED',
        action: 'reauthorize',
        retryable: false,
      },
      state: 'failed',
      action: 'reauthorize',
    },
    {
      name: 'a retryable failure is queued again after its delay',
      failure: {
        code: 'INSTITUTION_DOWN',
        action: 'wait',
        retryable: true,
        retryAfterMs: 3_600_000,
      },
      state: 'queued',
      action: null,
    },
  ] satisfies {
    name: string;
    failure: ConnectorFailure;
    state: string;
    action: string | null;
  }[])('$name', async ({ failure, state, action }) => {
    const log: string[] = [];
    const error = Object.assign(new Error('provider said private-detail'), {
      config: { secret: 'private-secret' },
    });
    const system = start({
      fixture: id => fixtureConnector(id, log, { fail: { error, failure } }),
    });
    const { jobId } = enqueueRefresh(system, profile.id, {
      provider: 'fixture',
      connectionId: 'conn-1',
    });
    system.start();
    // The retryable case never finishes, so wait for its first attempt.
    for (
      let i = 0;
      i < 200 && system.getJob(jobId, profile)?.attempts !== 1;
      i++
    ) {
      await new Promise(resolve => setTimeout(resolve, 5));
    }
    await new Promise(resolve => setTimeout(resolve, 20));
    const job = system.getJob(jobId, profile);
    expect(job).toMatchObject({
      state,
      attempts: 1,
      lastError: { code: failure.code, action },
    });
    expect(JSON.stringify(job)).not.toMatch(/private-(detail|secret)/);
    expect(job?.lastError?.message).toEqual(expect.any(String));
    if (state === 'queued') {
      expect(Date.parse(job?.runAt ?? '')).toBeGreaterThan(
        Date.now() + 3_000_000,
      );
    }
  });

  it('does not blame the provider for our own failures', async () => {
    async function messageFor(code: string) {
      const system = start({
        fixture: id =>
          fixtureConnector(id, [], {
            fail: {
              error: new Error('failed'),
              failure: { code, action: 'wait', retryable: true },
            },
          }),
      });
      const { jobId } = enqueueRefresh(system, profile.id, {
        provider: 'fixture',
        connectionId: `conn-${code}`,
      });
      system.start();
      for (
        let i = 0;
        i < 200 && system.getJob(jobId, profile)?.attempts !== 1;
        i++
      ) {
        await new Promise(resolve => setTimeout(resolve, 5));
      }
      await new Promise(resolve => setTimeout(resolve, 20));
      await system.stop({ graceMs: 100 });
      return system.getJob(jobId, profile)?.lastError?.message;
    }
    const provider = await messageFor('INSTITUTION_DOWN');
    const ingestion = await messageFor('INGESTION_FAILED');
    const conflict = await messageFor('COLLECTION_CONFLICT');
    expect(provider).toEqual(expect.any(String));
    expect(ingestion).toEqual(expect.any(String));
    expect(conflict).toEqual(expect.any(String));
    expect(new Set([provider, ingestion, conflict]).size).toBe(3);
  });

  it('refuses owners that are not profiles without collecting', async () => {
    const log: string[] = [];
    const system = start({ fixture: id => fixtureConnector(id, log) });
    const owner = { kind: 'file', id: 'file-a' } as const;
    const { jobId } = system.enqueue(REFRESH_JOB, {
      owner,
      payload: { provider: 'fixture', connectionId: 'conn-1' },
      key: 'fixture:conn-1',
    });
    const job = await finish(system, jobId, owner);
    expect(job).toMatchObject({
      state: 'failed',
      lastError: { code: 'OWNER_INVALID' },
    });
    expect(log).toEqual([]);
  });

  it('fails without retrying when the provider is not available to the profile', async () => {
    const log: string[] = [];
    const system = start({
      fixture: id => (id === profile.id ? fixtureConnector(id, log) : null),
    });
    const { jobId } = enqueueRefresh(system, otherProfile.id, {
      provider: 'fixture',
      connectionId: 'conn-1',
    });
    const job = await finish(system, jobId, otherProfile);
    expect(job).toMatchObject({
      state: 'failed',
      attempts: 1,
      lastError: { code: 'CONNECTOR_UNAVAILABLE', action: 'configuration' },
    });
    expect(log).toEqual([]);
  });

  it('schedules one refresh per connection that on-demand requests join', () => {
    const system = start({});
    const payload = { provider: 'fixture', connectionId: 'conn-1' };
    const key = refreshKey(payload);
    scheduleRefresh(system, profile.id, payload, 60_000);
    // Scheduling again happens at every startup and every Link.
    scheduleRefresh(system, profile.id, payload, 60_000);
    expect(system.status(profile, REFRESH_JOB, key).nextRunAt).toEqual(
      expect.any(String),
    );
    expect(system.status(otherProfile, REFRESH_JOB, key).nextRunAt).toBeNull();

    expect(unscheduleRefresh(system, otherProfile.id, payload)).toBe(false);
    expect(unscheduleRefresh(system, profile.id, payload)).toBe(true);
    expect(system.status(profile, REFRESH_JOB, key).nextRunAt).toBeNull();
  });

  it('stops a removed connection: no schedule and no queued refresh', () => {
    const system = start({});
    const payload = { provider: 'fixture', connectionId: 'conn-1' };
    const other = enqueueRefresh(system, otherProfile.id, payload);
    scheduleRefresh(system, profile.id, payload, 60_000);
    const { jobId } = enqueueRefresh(system, profile.id, payload);
    stopRefreshing(system, profile.id, payload);
    expect(system.getJob(jobId, profile)?.state).toBe('cancelled');
    expect(
      system.status(profile, REFRESH_JOB, refreshKey(payload)).nextRunAt,
    ).toBeNull();
    // Another profile's refresh of the same connection id is untouched.
    expect(system.getJob(other.jobId, otherProfile)?.state).toBe('queued');
  });

  it.each([
    { provider: 'Fixture', connectionId: 'conn-1' },
    { provider: 'fixture', connectionId: '' },
    { provider: 'fixture', connectionId: 'x'.repeat(201) },
    { provider: 'fixture', connectionId: 'conn\n1' },
    { provider: 'fixture' },
    null,
  ])('rejects the payload %j at enqueue time', payload => {
    const system = start({});
    expect(() =>
      system.enqueue(REFRESH_JOB, { owner: profile, payload, key: 'k' }),
    ).toThrow();
    expect(system.listJobs(profile)).toEqual([]);
  });
});
