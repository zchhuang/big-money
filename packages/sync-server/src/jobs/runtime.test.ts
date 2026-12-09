import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  getServerJobs,
  registerJob,
  registerOwnerCheck,
  resetServerJobsForTests,
  serverJobsHealth,
  startServerJobs,
  stopServerJobs,
} from './runtime';
import { applyJobsSchema } from './schema';

let db: Database.Database;

beforeEach(() => {
  resetServerJobsForTests();
  db = new Database(':memory:');
  applyJobsSchema(db);
});

afterEach(async () => {
  await stopServerJobs(0);
  resetServerJobsForTests();
  db.close();
});

describe('server jobs', () => {
  it('stays off with no registered job types', () => {
    expect(serverJobsHealth()).toBeNull();
    const jobs = startServerJobs(db);

    expect(serverJobsHealth()).toBeNull();
    expect(jobs.health()).toMatchObject({
      enabled: false,
      running: false,
      types: [],
    });
  });

  it('runs registered job types and refuses late registrations', async () => {
    const seen: string[] = [];
    registerJob({
      type: 'test.ping',
      parsePayload: raw => String(raw),
      run: async ctx => {
        seen.push(ctx.payload);
      },
    });
    startServerJobs(db);
    const queued = getServerJobs()?.enqueue('test.ping', {
      owner: { kind: 'system' },
      payload: 'hello',
    });
    const result = await getServerJobs()?.waitFor(
      queued?.jobId ?? '',
      { kind: 'system' },
      { timeoutMs: 5_000 },
    );

    expect(seen).toEqual(['hello']);
    expect(result).toMatchObject({ job: { state: 'succeeded' } });
    expect(serverJobsHealth()).toMatchObject({
      enabled: true,
      running: true,
      types: ['test.ping'],
    });
    expect(() =>
      registerJob({
        type: 'test.late',
        parsePayload: raw => raw,
        run: async () => undefined,
      }),
    ).toThrow(/before the server starts/);
  });

  it('fails a job without running it when its owner is no longer active', async () => {
    const ran: string[] = [];
    registerJob({
      type: 'test.ping',
      parsePayload: raw => String(raw),
      run: async ctx => {
        ran.push(ctx.payload);
      },
    });
    registerOwnerCheck('profile', id => id === 'profile-active');
    const jobs = startServerJobs(db);
    const active = jobs.enqueue('test.ping', {
      owner: { kind: 'profile', id: 'profile-active' },
      payload: 'kept',
    });
    const gone = jobs.enqueue('test.ping', {
      owner: { kind: 'profile', id: 'profile-gone' },
      payload: 'skipped',
    });
    const system = jobs.enqueue('test.ping', {
      owner: { kind: 'system' },
      payload: 'system',
    });
    for (const [jobId, owner] of [
      [active.jobId, { kind: 'profile', id: 'profile-active' }],
      [gone.jobId, { kind: 'profile', id: 'profile-gone' }],
      [system.jobId, { kind: 'system' }],
    ] as const) {
      await jobs.waitFor(jobId, owner, { timeoutMs: 5_000 });
    }

    expect(ran.sort()).toEqual(['kept', 'system']);
    expect(
      jobs.getJob(gone.jobId, { kind: 'profile', id: 'profile-gone' }),
    ).toMatchObject({
      state: 'failed',
      attempts: 1,
      lastError: { code: 'OWNER_INACTIVE' },
    });
    // Cancelling everything of an owner that has nothing is a no-op.
    expect(() =>
      jobs.cancelOwner({ kind: 'profile', id: 'profile-unknown' }),
    ).not.toThrow();
  });

  it('retries, without running, a job whose owner check throws', async () => {
    let ran = 0;
    registerJob({
      type: 'test.ping',
      parsePayload: raw => String(raw),
      run: async () => {
        ran++;
      },
    });
    registerOwnerCheck('profile', () => {
      throw new Error('database is locked');
    });
    const jobs = startServerJobs(db);
    const owner = { kind: 'profile', id: 'profile-busy' } as const;
    const { jobId } = jobs.enqueue('test.ping', { owner, payload: 'x' });
    await jobs.waitFor(jobId, owner, { timeoutMs: 1_500 });

    expect(ran).toBe(0);
    expect(jobs.getJob(jobId, owner)).toMatchObject({
      state: 'queued',
      attempts: 1,
      lastError: { code: 'OWNER_CHECK_FAILED' },
    });
  });

  it('skips the schedules of an inactive owner without queueing jobs', async () => {
    registerJob({
      type: 'test.ping',
      parsePayload: raw => String(raw),
      run: async () => undefined,
    });
    registerOwnerCheck('profile', id => id === 'profile-active');
    const jobs = startServerJobs(db);
    for (const id of ['profile-active', 'profile-gone']) {
      jobs.schedule({
        id: 'hourly',
        type: 'test.ping',
        owner: { kind: 'profile', id },
        payload: id,
        everyMs: 3_600_000,
      });
    }
    await new Promise(resolve => setTimeout(resolve, 1_500));

    expect(
      db.prepare('SELECT owner_id FROM jobs ORDER BY owner_id').pluck().all(),
    ).toEqual(['profile-active']);
    expect(
      jobs.status(
        { kind: 'profile', id: 'profile-gone' },
        'test.ping',
        'schedule:hourly',
      ).nextRunAt,
    ).not.toBeNull();
  });

  it('still queues a schedule whose owner check throws, for the job to retry', async () => {
    let ran = 0;
    registerJob({
      type: 'test.ping',
      parsePayload: raw => String(raw),
      run: async () => {
        ran++;
      },
    });
    registerOwnerCheck('profile', () => {
      throw new Error('database is locked');
    });
    const jobs = startServerJobs(db);
    const owner = { kind: 'profile', id: 'profile-busy' } as const;
    jobs.schedule({
      id: 'daily',
      type: 'test.ping',
      owner,
      payload: 'x',
      cron: '0 6 * * *',
      firstRunAt: Date.now(),
    });
    await new Promise(resolve => setTimeout(resolve, 1_500));

    expect(ran).toBe(0);
    expect(jobs.status(owner, 'test.ping', 'schedule:daily')).toMatchObject({
      state: 'queued',
      lastError: { code: 'OWNER_CHECK_FAILED' },
    });
  });
});
