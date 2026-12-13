import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PermanentJobError, RetryableJobError } from './errors';
import type { JobContext, JobDefinition, JobOwner, Jobs } from './models';
import { createJobRepository } from './repository';
import { applyJobsSchema, dropJobsSchema } from './schema';

import { createJobs } from './index';

const here = path.dirname(fileURLToPath(import.meta.url));
const alice: JobOwner = { kind: 'profile', id: 'profile-alice' };
const bob: JobOwner = { kind: 'profile', id: 'profile-bob' };
const start = Date.parse('2026-12-08T12:00:00Z');

let dir: string;
let dbPath: string;
const connections: Database.Database[] = [];
const started: Jobs[] = [];

function open() {
  const db = new Database(dbPath);
  connections.push(db);
  return db;
}

type Payload = { connectionId: string };
function parse(raw: unknown): Payload {
  if (
    raw &&
    typeof raw === 'object' &&
    'connectionId' in raw &&
    typeof raw.connectionId === 'string'
  ) {
    return { connectionId: raw.connectionId };
  }
  throw new Error('bad payload');
}

function definition(
  run: (ctx: JobContext<Payload>) => Promise<void>,
  patch: Partial<JobDefinition<Payload>> = {},
): JobDefinition<Payload> {
  return {
    type: 'test.refresh',
    parsePayload: parse,
    run,
    timeoutMs: 60_000,
    maxAttempts: 3,
    backoff: { baseMs: 30_000, maxMs: 600_000 },
    ...patch,
  };
}

function jobs(
  definitions: JobDefinition<Payload>[],
  options: { workerId?: string; db?: Database.Database; pollMs?: number } = {},
) {
  const created = createJobs({
    db: options.db ?? open(),
    definitions,
    workerId: options.workerId ?? 'worker-a',
    pollMs: options.pollMs ?? 1_000,
    leaseMs: 30_000,
    concurrency: 4,
    random: () => 1,
  });
  started.push(created);
  return created;
}

function rows(table: string) {
  return open().prepare(`SELECT * FROM ${table} ORDER BY rowid`).all();
}

// Lets awaited handlers and the store's microtasks settle without moving time.
async function settle() {
  await vi.advanceTimersByTimeAsync(0);
}

beforeEach(() => {
  vi.useFakeTimers({ now: start });
  dir = mkdtempSync(path.join(tmpdir(), 'jobs-test-'));
  dbPath = path.join(dir, 'account.sqlite');
  applyJobsSchema(open());
});

afterEach(async () => {
  for (const instance of started.splice(0)) {
    await instance.stop({ graceMs: 0 });
  }
  for (const db of connections.splice(0)) db.close();
  vi.useRealTimers();
  rmSync(dir, { recursive: true, force: true });
});

describe('jobs', () => {
  it('runs a queued job after a restart, with the owner it was queued for', async () => {
    const before = jobs([definition(async () => undefined)]);
    const { jobId } = before.enqueue('test.refresh', {
      owner: alice,
      payload: { connectionId: 'conn-1' },
      key: 'conn-1',
    });
    await before.stop({ graceMs: 0 });

    const seen: Array<{ owner: JobOwner; payload: Payload; attempt: number }> =
      [];
    const after = jobs([
      definition(async ctx => {
        seen.push({
          owner: ctx.owner,
          payload: ctx.payload,
          attempt: ctx.attempt,
        });
      }),
    ]);
    after.start();
    await settle();

    expect(seen).toEqual([
      { owner: alice, payload: { connectionId: 'conn-1' }, attempt: 1 },
    ]);
    expect(after.getJob(jobId, alice)).toMatchObject({
      state: 'succeeded',
      attempts: 1,
      lastError: null,
    });
  });

  it('joins a live job with the same key and starts a new one after it finishes', async () => {
    const runner = jobs([definition(async () => undefined)]);
    const first = runner.enqueue('test.refresh', {
      owner: alice,
      payload: { connectionId: 'conn-1' },
      key: 'conn-1',
    });
    const second = runner.enqueue('test.refresh', {
      owner: alice,
      payload: { connectionId: 'conn-1' },
      key: 'conn-1',
    });
    const otherOwner = runner.enqueue('test.refresh', {
      owner: bob,
      payload: { connectionId: 'conn-1' },
      key: 'conn-1',
    });

    expect(second).toEqual({ jobId: first.jobId, joined: true });
    expect(first.joined).toBe(false);
    expect(otherOwner.jobId).not.toBe(first.jobId);

    runner.start();
    await settle();
    const third = runner.enqueue('test.refresh', {
      owner: alice,
      payload: { connectionId: 'conn-1' },
      key: 'conn-1',
    });
    expect(third.joined).toBe(false);
    expect(third.jobId).not.toBe(first.jobId);
    expect(rows('jobs')).toHaveLength(3);
  });

  it('re-runs once after the current run when asked to while it is running', async () => {
    let release = (): void => undefined;
    const calls: number[] = [];
    const runner = jobs([
      definition(async () => {
        calls.push(Date.now());
        if (calls.length === 1) {
          await new Promise<void>(resolve => (release = resolve));
        }
      }),
    ]);
    const { jobId } = runner.enqueue('test.refresh', {
      owner: alice,
      payload: { connectionId: 'conn-1' },
      key: 'conn-1',
    });
    runner.start();
    await settle();
    expect(calls).toHaveLength(1);

    for (let i = 0; i < 3; i++) {
      expect(
        runner.enqueue('test.refresh', {
          owner: alice,
          payload: { connectionId: 'conn-1' },
          key: 'conn-1',
          rerunIfRunning: true,
        }),
      ).toEqual({ jobId, joined: true });
    }
    release();
    await settle();
    await vi.advanceTimersByTimeAsync(1_000);

    expect(calls).toHaveLength(2);
    expect(runner.getJob(jobId, alice)?.state).toBe('succeeded');
  });

  it('drops a pending rerun when the running job is then cancelled', async () => {
    let runs = 0;
    const runner = jobs([
      definition(
        ctx =>
          new Promise<void>((_resolve, reject) => {
            runs++;
            ctx.signal.addEventListener('abort', () =>
              reject(ctx.signal.reason),
            );
          }),
      ),
    ]);
    const input = (owner: JobOwner) => ({
      owner,
      payload: { connectionId: 'conn-1' },
      key: 'conn-1',
    });
    const byCancel = runner.enqueue('test.refresh', input(alice));
    const byOwner = runner.enqueue('test.refresh', input(bob));
    runner.start();
    await settle();
    for (const owner of [alice, bob]) {
      runner.enqueue('test.refresh', { ...input(owner), rerunIfRunning: true });
    }
    // The cancel comes after the rerun request, so it wins.
    expect(runner.cancel(byCancel.jobId, alice)).toBe(true);
    runner.cancelOwner(bob);
    await vi.advanceTimersByTimeAsync(12_000);

    expect(runs).toBe(2);
    expect(runner.getJob(byCancel.jobId, alice)?.state).toBe('cancelled');
    expect(runner.getJob(byOwner.jobId, bob)?.state).toBe('cancelled');
    expect(rows('job_runs')).toMatchObject([
      { outcome: 'cancelled' },
      { outcome: 'cancelled' },
    ]);
  });

  it('never runs a job twice when two workers on separate connections race', async () => {
    const runs: Record<string, string[]> = {};
    function track(workerId: string) {
      return definition(async ctx => {
        (runs[ctx.payload.connectionId] ??= []).push(workerId);
        await Promise.resolve();
      });
    }
    const a = jobs([track('a')], { workerId: 'worker-a' });
    const b = jobs([track('b')], { workerId: 'worker-b' });
    for (let i = 0; i < 40; i++) {
      (i % 2 ? a : b).enqueue('test.refresh', {
        owner: alice,
        payload: { connectionId: `conn-${i}` },
        key: `conn-${i}`,
      });
    }
    a.start();
    b.start();
    for (let i = 0; i < 20; i++) await vi.advanceTimersByTimeAsync(1_000);

    expect(Object.keys(runs)).toHaveLength(40);
    expect(Object.values(runs).every(list => list.length === 1)).toBe(true);
    expect(new Set(Object.values(runs).flat())).toEqual(new Set(['a', 'b']));
    expect(rows('job_runs')).toHaveLength(40);
  });

  it('lets only one of two processes claim each job', async () => {
    const setup = jobs([definition(async () => undefined)]);
    for (let i = 0; i < 200; i++) {
      setup.enqueue('test.refresh', {
        owner: alice,
        payload: { connectionId: `conn-${i}` },
        key: `conn-${i}`,
      });
    }
    vi.useRealTimers();
    const repository = pathToFileURL(path.join(here, 'repository.ts')).href;
    const script = `
      import Database from 'better-sqlite3';
      const { createJobRepository } = await import(${JSON.stringify(repository)});
      const db = new Database(process.argv[1]);
      db.pragma('busy_timeout = 10000');
      const repo = createJobRepository(db);
      const claimed = [];
      // Both processes start claiming at the same instant.
      while (Date.now() < Number(process.argv[3])) {}
      for (;;) {
        const batch = repo.claimDue({
          workerId: process.argv[2], now: 4102444800000, leaseMs: 60000,
          types: ['test.refresh'], limit: 1,
        });
        if (batch.length === 0) break;
        claimed.push(...batch.map(job => job.id));
        // Stand-in for running the job, so the other process gets the lock.
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2);
      }
      process.stdout.write(JSON.stringify(claimed));
    `;
    const startAt = Date.now() + 1_500;
    function worker(id: string) {
      return new Promise<string[]>((resolve, reject) => {
        const child = spawn(
          process.execPath,
          ['--input-type=module', '-e', script, dbPath, id, String(startAt)],
          { cwd: path.resolve(here, '../..') },
        );
        let out = '';
        let err = '';
        child.stdout.on('data', chunk => (out += chunk));
        child.stderr.on('data', chunk => (err += chunk));
        child.on('close', code =>
          code === 0
            ? resolve(JSON.parse(out))
            : reject(new Error(`worker ${id} exited ${code}: ${err}`)),
        );
      });
    }
    const [one, two] = await Promise.all([worker('p1'), worker('p2')]);

    const all = [...one, ...two];
    expect(all).toHaveLength(200);
    expect(new Set(all).size).toBe(200);
    expect(one.length).toBeGreaterThan(0);
    expect(two.length).toBeGreaterThan(0);
  }, 30_000);

  it('keeps a long run leased past its lease length and runs it once', async () => {
    const attempts: number[] = [];
    const runner = jobs([
      definition(
        async ctx => {
          attempts.push(ctx.attempt);
          await new Promise<void>(resolve => setTimeout(resolve, 100_000));
        },
        { timeoutMs: 300_000 },
      ),
    ]);
    const { jobId } = runner.enqueue('test.refresh', {
      owner: alice,
      payload: { connectionId: 'conn-1' },
    });
    runner.start();
    await vi.advanceTimersByTimeAsync(101_000);

    expect(attempts).toEqual([1]);
    expect(runner.getJob(jobId, alice)?.state).toBe('succeeded');
    expect(rows('job_runs')).toHaveLength(1);
  });

  it('does not reclaim its own job after the process stalls past the lease', async () => {
    let release = (): void => undefined;
    let calls = 0;
    const runner = jobs([
      definition(async () => {
        calls++;
        await new Promise<void>(resolve => (release = resolve));
      }),
    ]);
    const { jobId } = runner.enqueue('test.refresh', {
      owner: alice,
      payload: { connectionId: 'conn-1' },
    });
    runner.start();
    await settle();
    // As if the laptop slept: the lease ran out while nothing could renew it.
    open().prepare('UPDATE jobs SET lease_expires_at = 0').run();
    await vi.advanceTimersByTimeAsync(1_000);

    expect(calls).toBe(1);
    expect(runner.getJob(jobId, alice)?.state).toBe('running');
    release();
    await settle();
    expect(runner.getJob(jobId, alice)?.state).toBe('succeeded');
    expect(
      rows('job_runs').map(run => (run as { outcome: string }).outcome),
    ).toEqual(['succeeded']);
  });

  it('aborts a run whose job another worker took over, and drops its result', async () => {
    const reasons: string[] = [];
    let finishStale = (): void => undefined;
    const stale = jobs(
      [
        definition(
          ctx =>
            new Promise<void>(resolve => {
              finishStale = resolve;
              ctx.signal.addEventListener('abort', () =>
                reasons.push(String(ctx.signal.reason)),
              );
            }),
        ),
      ],
      { workerId: 'stale' },
    );
    const { jobId } = stale.enqueue('test.refresh', {
      owner: alice,
      payload: { connectionId: 'conn-1' },
    });
    stale.start();
    await settle();
    // The stale worker froze long enough for another worker to recover it.
    open().prepare('UPDATE jobs SET lease_expires_at = 0').run();
    let fresh = 0;
    const other = jobs(
      [
        definition(async () => {
          fresh++;
        }),
      ],
      { workerId: 'fresh' },
    );
    other.start();
    await settle();
    expect(fresh).toBe(1);

    await vi.advanceTimersByTimeAsync(11_000);
    expect(reasons).toEqual(['JobAborted: Job aborted: lost']);
    finishStale();
    await settle();

    expect(other.getJob(jobId, alice)).toMatchObject({
      state: 'succeeded',
      attempts: 2,
    });
    expect(
      rows('job_runs').map(run => [
        (run as { worker_id: string }).worker_id,
        (run as { outcome: string }).outcome,
      ]),
    ).toEqual([
      ['stale', 'lost'],
      ['fresh', 'succeeded'],
    ]);
  });

  it('fails a stored payload that no longer parses without retrying', async () => {
    const runner = jobs([definition(async () => undefined)]);
    const { jobId } = runner.enqueue('test.refresh', {
      owner: alice,
      payload: { connectionId: 'conn-1' },
    });
    open().prepare(`UPDATE jobs SET payload = '{"old":1}'`).run();
    runner.start();
    await settle();

    expect(runner.getJob(jobId, alice)).toMatchObject({
      state: 'failed',
      attempts: 1,
      lastError: { code: 'INVALID_PAYLOAD', action: null },
    });
  });

  it('recovers a job whose worker crashed once its lease expires', async () => {
    const { jobId } = jobs([definition(async () => undefined)]).enqueue(
      'test.refresh',
      { owner: alice, payload: { connectionId: 'conn-1' }, key: 'conn-1' },
    );
    // A worker claims the job and dies: no heartbeat, no result.
    const claimed = createJobRepository(open()).claimDue({
      workerId: 'crashed',
      now: Date.now(),
      leaseMs: 30_000,
      types: ['test.refresh'],
      limit: 1,
    });
    expect(claimed.map(job => job.id)).toEqual([jobId]);

    const attempts: number[] = [];
    const survivor = jobs(
      [
        definition(async ctx => {
          attempts.push(ctx.attempt);
        }),
      ],
      { workerId: 'survivor' },
    );
    survivor.start();
    await vi.advanceTimersByTimeAsync(29_000);
    expect(attempts).toEqual([]);
    await vi.advanceTimersByTimeAsync(2_000 + 30_000);

    expect(attempts).toEqual([2]);
    expect(survivor.getJob(jobId, alice)?.state).toBe('succeeded');
    expect(
      rows('job_runs').map(run => (run as { outcome: string }).outcome),
    ).toEqual(['lost', 'succeeded']);
  });

  it('retries with exponential backoff and goes dead at the cap', async () => {
    const times: number[] = [];
    const runner = jobs([
      definition(async () => {
        times.push(Date.now() - start);
        throw new RetryableJobError({
          code: 'INSTITUTION_DOWN',
          message: 'The bank is not responding.',
        });
      }),
    ]);
    const { jobId } = runner.enqueue('test.refresh', {
      owner: alice,
      payload: { connectionId: 'conn-1' },
    });
    runner.start();
    await vi.advanceTimersByTimeAsync(200_000);

    // 30 s after the first failure, then 60 s after the second.
    expect(times).toEqual([0, 30_000, 90_000]);
    expect(runner.getJob(jobId, alice)).toMatchObject({
      state: 'dead',
      attempts: 3,
      lastError: {
        code: 'INSTITUTION_DOWN',
        action: null,
        message: 'The bank is not responding.',
      },
    });
  });

  it('uses a retry delay the handler asks for', async () => {
    const times: number[] = [];
    const runner = jobs([
      definition(async () => {
        times.push(Date.now() - start);
        if (times.length === 1) {
          throw new RetryableJobError({
            code: 'RATE_LIMIT',
            retryAfterMs: 300_000,
          });
        }
      }),
    ]);
    runner.enqueue('test.refresh', {
      owner: alice,
      payload: { connectionId: 'conn-1' },
    });
    runner.start();
    await vi.advanceTimersByTimeAsync(400_000);

    expect(times).toEqual([0, 300_000]);
  });

  it('caps a retry delay the handler asks for, so the job stays readable', async () => {
    const runner = jobs([
      definition(async () => {
        throw new RetryableJobError({ code: 'RATE_LIMIT', retryAfterMs: 1e16 });
      }),
    ]);
    const { jobId } = runner.enqueue('test.refresh', {
      owner: alice,
      payload: { connectionId: 'conn-1' },
    });
    runner.start();
    await settle();

    expect(runner.listJobs(alice)).toHaveLength(1);
    expect(runner.getJob(jobId, alice)?.runAt).toBe(
      new Date(start + 7 * 24 * 60 * 60_000).toISOString(),
    );
  });

  it('rejects run times that are not a valid date', () => {
    const runner = jobs([definition(async () => undefined)]);
    const base = { owner: alice, payload: { connectionId: 'conn-1' } };
    for (const runAt of [Number.NaN, Infinity, 1.5, -1, 1e16]) {
      expect(() => runner.enqueue('test.refresh', { ...base, runAt })).toThrow(
        /runAt/,
      );
      expect(() =>
        runner.schedule({
          ...base,
          id: 'daily',
          type: 'test.refresh',
          everyMs: 60_000,
          firstRunAt: runAt,
        }),
      ).toThrow(/firstRunAt/);
    }
    expect(rows('jobs')).toHaveLength(0);
    expect(rows('job_schedules')).toHaveLength(0);
  });

  it('reports a handler that ignores its timeout in health', async () => {
    const runner = jobs([
      definition(() => new Promise<void>(() => undefined), {
        timeoutMs: 1_000,
      }),
    ]);
    runner.enqueue('test.refresh', {
      owner: alice,
      payload: { connectionId: 'conn-1' },
    });
    runner.start();
    await settle();
    expect(runner.health().overrunning).toBe(0);
    await vi.advanceTimersByTimeAsync(1_000);

    expect(runner.health()).toMatchObject({ runningJobs: 1, overrunning: 1 });
  });

  it('stops at a permanent error with its action, and stores no message from other errors', async () => {
    const runner = jobs([
      definition(async ctx => {
        if (ctx.payload.connectionId === 'login') {
          throw new PermanentJobError({
            code: 'ITEM_LOGIN_REQUIRED',
            action: 'reauthorize',
            message: 'Sign in to the bank again.',
          });
        }
        // Not hex: a random job ID can never contain the account number.
        throw new Error(
          'access-sandbox-secret-token for account q-1234 $99.10',
        );
      }),
    ]);
    const login = runner.enqueue('test.refresh', {
      owner: alice,
      payload: { connectionId: 'login' },
    });
    const crash = runner.enqueue('test.refresh', {
      owner: alice,
      payload: { connectionId: 'crash' },
    });
    runner.start();
    await vi.advanceTimersByTimeAsync(600_000);

    expect(runner.getJob(login.jobId, alice)).toMatchObject({
      state: 'failed',
      attempts: 1,
      lastError: {
        code: 'ITEM_LOGIN_REQUIRED',
        action: 'reauthorize',
        message: 'Sign in to the bank again.',
      },
    });
    expect(runner.getJob(crash.jobId, alice)).toMatchObject({
      state: 'dead',
      attempts: 3,
      lastError: { code: 'JOB_FAILED', action: null },
    });
    const stored = JSON.stringify([rows('jobs'), rows('job_runs')]);
    expect(stored).not.toContain('secret');
    expect(stored).not.toContain('q-1234');
    expect(stored).not.toContain('99.10');
  });

  it('calls afterOutcome once the attempt is recorded, and not for a dropped result', async () => {
    const seen: Array<[string, string, string | undefined]> = [];
    const runner = jobs([
      definition(
        async ctx => {
          if (ctx.payload.connectionId === 'bad') {
            throw new PermanentJobError({ code: 'BAD' });
          }
        },
        {
          afterOutcome: ({ jobId, owner, outcome }) => {
            // Recorded first: the job is no longer running when this fires.
            seen.push([
              outcome,
              runner.getJob(jobId, owner)?.state ?? 'missing',
              owner.kind === 'profile' ? owner.id : undefined,
            ]);
            throw new Error('a broken hook does not break the worker');
          },
        },
      ),
    ]);
    runner.enqueue('test.refresh', {
      owner: alice,
      payload: { connectionId: 'ok' },
    });
    runner.enqueue('test.refresh', {
      owner: alice,
      payload: { connectionId: 'bad' },
    });
    runner.start();
    await vi.advanceTimersByTimeAsync(1_000);

    expect(seen).toEqual([
      ['succeeded', 'succeeded', 'profile-alice'],
      ['error', 'failed', 'profile-alice'],
    ]);
  });

  it('aborts a run that passes its timeout and retries it', async () => {
    const attempts: number[] = [];
    const runner = jobs([
      definition(
        ctx =>
          new Promise<void>((resolve, reject) => {
            attempts.push(ctx.attempt);
            if (ctx.attempt === 2) return resolve();
            ctx.signal.addEventListener('abort', () =>
              reject(ctx.signal.reason),
            );
          }),
        { timeoutMs: 10_000 },
      ),
    ]);
    const { jobId } = runner.enqueue('test.refresh', {
      owner: alice,
      payload: { connectionId: 'conn-1' },
    });
    runner.start();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(runner.getJob(jobId, alice)).toMatchObject({
      state: 'queued',
      lastError: { code: 'TIMED_OUT' },
    });
    await vi.advanceTimersByTimeAsync(31_000);

    expect(attempts).toEqual([1, 2]);
    expect(runner.getJob(jobId, alice)?.state).toBe('succeeded');
  });

  it('cancels a queued job and aborts a running one, only for its owner', async () => {
    const aborted: string[] = [];
    const runner = jobs([
      definition(
        ctx =>
          new Promise<void>((_resolve, reject) => {
            ctx.signal.addEventListener('abort', () => {
              aborted.push(ctx.payload.connectionId);
              reject(ctx.signal.reason);
            });
          }),
      ),
    ]);
    const running = runner.enqueue('test.refresh', {
      owner: alice,
      payload: { connectionId: 'running' },
    });
    runner.start();
    await settle();
    const queued = runner.enqueue('test.refresh', {
      owner: alice,
      payload: { connectionId: 'queued' },
      runAt: start + 3_600_000,
    });

    expect(runner.cancel(queued.jobId, bob)).toBe(false);
    expect(runner.getJob(queued.jobId, alice)?.state).toBe('queued');
    expect(runner.cancel(queued.jobId, alice)).toBe(true);
    expect(runner.cancel(running.jobId, alice)).toBe(true);
    await vi.advanceTimersByTimeAsync(11_000);

    expect(aborted).toEqual(['running']);
    expect(runner.getJob(running.jobId, alice)?.state).toBe('cancelled');
    expect(runner.getJob(queued.jobId, alice)?.state).toBe('cancelled');
  });

  it('runs again when a running job whose cancel was requested is enqueued again', async () => {
    const started: number[] = [];
    const runner = jobs([
      definition(
        ctx =>
          new Promise<void>((resolve, reject) => {
            started.push(ctx.attempt);
            if (started.length > 1) return resolve();
            ctx.signal.addEventListener('abort', () =>
              reject(ctx.signal.reason),
            );
          }),
      ),
    ]);
    const input = {
      owner: alice,
      payload: { connectionId: 'conn-1' },
      key: 'conn-1',
    };
    const first = runner.enqueue('test.refresh', input);
    runner.start();
    await settle();
    expect(runner.cancel(first.jobId, alice)).toBe(true);
    // The user presses "Sync now" while the cancelled run is winding down.
    const again = runner.enqueue('test.refresh', input);
    expect(again).toEqual({ jobId: first.jobId, joined: true });
    await vi.advanceTimersByTimeAsync(12_000);

    expect(started).toEqual([1, 1]);
    expect(runner.getJob(first.jobId, alice)?.state).toBe('succeeded');
    expect(rows('job_runs')).toMatchObject([
      { outcome: 'cancelled' },
      { outcome: 'succeeded' },
    ]);
  });

  it('requeues a cancelled job that was enqueued again when its worker is lost', () => {
    const db = open();
    const repository = createJobRepository(db);
    const job = {
      id: 'job-1',
      type: 'test.refresh',
      owner: { kind: 'profile' as const, id: 'profile-alice' },
      key: 'k',
      payload: '{"connectionId":"c"}',
      maxAttempts: 3,
      runAt: start,
      rerunIfRunning: false,
    };
    repository.insertOrJoin(job, start);
    repository.claimDue({
      workerId: 'gone',
      now: start,
      leaseMs: 1_000,
      types: ['test.refresh'],
      limit: 1,
    });
    repository.cancel('job-1', job.owner, start);
    repository.insertOrJoin({ ...job, id: 'job-2' }, start);
    repository.recoverExpired(start + 2_000);

    expect(repository.getJob('job-1', job.owner)).toMatchObject({
      state: 'queued',
      attempts: 0,
      cancel_requested: 0,
      rerun_requested: 0,
      error_code: null,
    });
  });

  it('hands running work back on shutdown without spending an attempt', async () => {
    const before = jobs([
      definition(
        ctx =>
          new Promise<void>((_resolve, reject) => {
            ctx.signal.addEventListener('abort', () =>
              reject(ctx.signal.reason),
            );
          }),
      ),
    ]);
    const { jobId } = before.enqueue('test.refresh', {
      owner: alice,
      payload: { connectionId: 'conn-1' },
    });
    before.start();
    await settle();
    await before.stop({ graceMs: 1_000 });
    expect(before.getJob(jobId, alice)).toMatchObject({
      state: 'queued',
      attempts: 0,
    });

    const attempts: number[] = [];
    const after = jobs([
      definition(async ctx => {
        attempts.push(ctx.attempt);
      }),
    ]);
    after.start();
    await settle();
    expect(attempts).toEqual([1]);
  });

  it('does not call afterOutcome for a run that ends while the worker stops', async () => {
    const hooked: string[] = [];
    const before = jobs([
      definition(
        ctx =>
          new Promise<void>((_resolve, reject) => {
            ctx.signal.addEventListener('abort', () =>
              reject(ctx.signal.reason),
            );
          }),
        { afterOutcome: ({ outcome }) => hooked.push(outcome) },
      ),
    ]);
    const { jobId } = before.enqueue('test.refresh', {
      owner: alice,
      payload: { connectionId: 'conn-1' },
    });
    before.start();
    await settle();
    // The run ends inside the grace period, and its result is recorded.
    await before.stop({ graceMs: 1_000 });
    expect(before.getJob(jobId, alice)).toMatchObject({ state: 'queued' });
    expect(hooked).toEqual([]);
  });

  it('survives an async afterOutcome that rejects, and keeps the result', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on('unhandledRejection', onUnhandled);
    try {
      const runner = jobs([
        definition(async () => undefined, {
          afterOutcome: async () => {
            throw new Error('async hook failed');
          },
        }),
      ]);
      const { jobId } = runner.enqueue('test.refresh', {
        owner: alice,
        payload: { connectionId: 'conn-1' },
      });
      runner.start();
      await vi.advanceTimersByTimeAsync(1_000);
      await vi.advanceTimersByTimeAsync(10);
      expect(runner.getJob(jobId, alice)).toMatchObject({ state: 'succeeded' });
      expect(unhandled).toEqual([]);
      expect(warn.mock.calls.flat().join(' ')).toContain(
        'after-outcome hook failed',
      );
    } finally {
      process.off('unhandledRejection', onUnhandled);
      warn.mockRestore();
    }
  });

  it('runs schedules on their interval across a restart without piling up missed runs', async () => {
    const times: number[] = [];
    const record = definition(async () => {
      times.push(Date.now() - start);
    });
    const before = jobs([record]);
    before.schedule({
      id: 'refresh-conn-1',
      type: 'test.refresh',
      owner: alice,
      payload: { connectionId: 'conn-1' },
      key: 'conn-1',
      everyMs: 3_600_000,
    });
    before.start();
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(times).toEqual([0, 3_600_000]);
    await before.stop({ graceMs: 0 });

    // Down for five intervals: one catch-up run, then back on the interval.
    await vi.advanceTimersByTimeAsync(5 * 3_600_000);
    const after = jobs([record]);
    after.start();
    await vi.advanceTimersByTimeAsync(3_600_000);

    expect(times).toEqual([0, 3_600_000, 6 * 3_600_000, 7 * 3_600_000]);
    expect(after.status(alice, 'test.refresh', 'conn-1')).toMatchObject({
      state: 'succeeded',
      lastSuccessAt: new Date(start + 7 * 3_600_000).toISOString(),
      nextRunAt: new Date(start + 8 * 3_600_000).toISOString(),
    });
  });

  it('runs cron schedules in their timezone, catching up once after downtime', async () => {
    const day = 24 * 3_600_000;
    // 12:00 UTC is 07:00 in New York, so 06:00 New York is tomorrow 11:00 UTC.
    const firstRun = Date.parse('2026-12-09T11:00:00Z');
    const times: string[] = [];
    const record = definition(async () => {
      times.push(new Date(Date.now()).toISOString());
    });
    const before = jobs([record], { pollMs: 60_000 });
    before.schedule({
      id: 'morning-refresh',
      type: 'test.refresh',
      owner: alice,
      payload: { connectionId: 'conn-1' },
      key: 'conn-1',
      cron: '0 6 * * *',
      timezone: 'America/New_York',
    });
    expect(before.status(alice, 'test.refresh', 'conn-1').nextRunAt).toBe(
      new Date(firstRun).toISOString(),
    );
    before.start();
    await vi.advanceTimersByTimeAsync(firstRun - start + 60_000);
    expect(times).toEqual(['2026-12-09T11:00:00.000Z']);
    await before.stop({ graceMs: 0 });

    // Down for three mornings: one catch-up run, then the next 06:00.
    await vi.advanceTimersByTimeAsync(3 * day);
    const after = jobs([record], { pollMs: 60_000 });
    after.start();
    await settle();

    expect(times).toHaveLength(2);
    expect(after.status(alice, 'test.refresh', 'conn-1')).toMatchObject({
      state: 'succeeded',
      nextRunAt: '2026-12-13T11:00:00.000Z',
    });
  });

  it('rejects a schedule with a bad cron expression or two timings', () => {
    const runner = jobs([definition(async () => undefined)]);
    const base = {
      id: 'bad',
      type: 'test.refresh',
      owner: alice,
      payload: { connectionId: 'conn-1' },
    };
    expect(() => runner.schedule({ ...base, cron: 'every morning' })).toThrow(
      /cron/i,
    );
    expect(() =>
      runner.schedule({ ...base, cron: '0 6 * * *', timezone: 'Mars/Base' }),
    ).toThrow(/cron/i);
    expect(() =>
      runner.schedule({
        ...base,
        cron: '0 6 * * *',
        everyMs: 60_000,
      } as never),
    ).toThrow(/either/);
    expect(rows('job_schedules')).toHaveLength(0);
  });

  it('keeps running queued jobs when a schedule cannot be queued', async () => {
    let ran = 0;
    const runner = jobs([
      definition(async () => {
        ran++;
      }),
    ]);
    // A schedule row this version cannot evaluate.
    open()
      .prepare(
        `INSERT INTO job_schedules (owner_kind, owner_id, id, type, job_key,
           payload, cron, next_run_at, created_at, updated_at)
         VALUES ('profile', 'profile-alice', 'broken', 'test.refresh', 'k',
           '{"connectionId":"c"}', 'not a cron', 0, 0, 0)`,
      )
      .run();
    runner.enqueue('test.refresh', {
      owner: alice,
      payload: { connectionId: 'conn-1' },
    });
    // A healthy schedule of another owner, due in the same tick.
    runner.schedule({
      id: 'healthy',
      type: 'test.refresh',
      owner: bob,
      payload: { connectionId: 'conn-2' },
      everyMs: 60_000,
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    runner.start();
    await vi.advanceTimersByTimeAsync(2_000);
    const logged = warn.mock.calls.flat().join('\n');
    warn.mockRestore();

    expect(ran).toBe(2);
    // Names the type and owner kind, never the caller-chosen schedule id.
    expect(logged).toContain('test.refresh schedule (owner kind profile)');
    expect(logged).not.toContain('broken');
    expect(runner.listJobs(bob)).toMatchObject([
      { key: 'schedule:healthy', state: 'succeeded' },
    ]);
    // The broken row is pushed out instead of failing every tick.
    const broken = open()
      .prepare("SELECT next_run_at FROM job_schedules WHERE id = 'broken'")
      .pluck()
      .get();
    expect(broken).toBeGreaterThan(start + 2_000);
  });

  it('keeps the attempt cap a job was queued with when its definition changes', async () => {
    const before = jobs([
      definition(async () => undefined, { maxAttempts: 1 }),
    ]);
    const { jobId } = before.enqueue('test.refresh', {
      owner: alice,
      payload: { connectionId: 'conn-1' },
    });
    const after = jobs([
      definition(
        async () => {
          throw new RetryableJobError({ code: 'FLAKY' });
        },
        { maxAttempts: 5 },
      ),
    ]);
    after.start();
    await settle();

    expect(after.getJob(jobId, alice)).toMatchObject({
      state: 'dead',
      attempts: 1,
      maxAttempts: 1,
    });
  });

  it('scopes reads to the owner', async () => {
    const runner = jobs([definition(async () => undefined)]);
    const mine = runner.enqueue('test.refresh', {
      owner: alice,
      payload: { connectionId: 'conn-1' },
      key: 'conn-1',
    });
    runner.enqueue('test.refresh', {
      owner: bob,
      payload: { connectionId: 'conn-2' },
      key: 'conn-2',
    });

    expect(runner.getJob(mine.jobId, bob)).toBeNull();
    expect(runner.listJobs(bob).map(job => job.key)).toEqual(['conn-2']);
    expect(runner.listJobs(alice).map(job => job.key)).toEqual(['conn-1']);
    expect(runner.status(bob, 'test.refresh', 'conn-1')).toMatchObject({
      state: null,
      lastSuccessAt: null,
    });
  });

  it('waits for a job to finish, or gives up without stopping it', async () => {
    let release = (): void => undefined;
    const runner = jobs([
      definition(() => new Promise<void>(resolve => (release = resolve))),
    ]);
    const { jobId } = runner.enqueue('test.refresh', {
      owner: alice,
      payload: { connectionId: 'conn-1' },
    });
    runner.start();
    await settle();

    const early = runner.waitFor(jobId, alice, { timeoutMs: 5_000 });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await early).toMatchObject({ timedOut: true });
    expect(runner.getJob(jobId, alice)?.state).toBe('running');

    const done = runner.waitFor(jobId, alice, { timeoutMs: 60_000 });
    release();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await done).toMatchObject({
      timedOut: false,
      job: { state: 'succeeded' },
    });
    expect(
      await runner.waitFor(jobId, bob, { timeoutMs: 1_000 }),
    ).toMatchObject({ timedOut: false, job: null });
  });

  it('leaves job types it does not know to workers that do', async () => {
    const other: JobDefinition<Payload> = definition(async () => undefined, {
      type: 'test.other',
    });
    const producer = jobs([definition(async () => undefined), other]);
    const { jobId } = producer.enqueue('test.other', {
      owner: alice,
      payload: { connectionId: 'conn-1' },
    });
    const worker = jobs([definition(async () => undefined)], {
      workerId: 'narrow',
    });
    worker.start();
    await vi.advanceTimersByTimeAsync(5_000);

    expect(producer.getJob(jobId, alice)?.state).toBe('queued');
    expect(() =>
      worker.enqueue('test.other', {
        owner: alice,
        payload: { connectionId: 'conn-1' },
      }),
    ).toThrow(/Unknown job type/);
  });

  it('rejects a payload the job cannot parse at enqueue time', () => {
    const runner = jobs([definition(async () => undefined)]);
    expect(() =>
      runner.enqueue('test.refresh', { owner: alice, payload: { nope: 1 } }),
    ).toThrow(/bad payload/);
    expect(rows('jobs')).toHaveLength(0);
  });

  it('starts nothing and reports disabled when no jobs are registered', async () => {
    const idle = jobs([]);
    idle.start();
    await vi.advanceTimersByTimeAsync(10_000);

    expect(vi.getTimerCount()).toBe(0);
    expect(idle.health()).toEqual({
      enabled: false,
      running: false,
      types: [],
      queued: 0,
      runningJobs: 0,
      overdue: 0,
      overrunning: 0,
      dead: 0,
      failed: 0,
      lastTickAt: null,
    });
  });

  it('reports aggregate health without owners or errors', async () => {
    const runner = jobs([
      definition(async () => {
        throw new PermanentJobError({ code: 'BROKEN', action: 'reconnect' });
      }),
    ]);
    runner.enqueue('test.refresh', {
      owner: alice,
      payload: { connectionId: 'conn-1' },
    });
    runner.start();
    await settle();

    expect(runner.health()).toEqual({
      enabled: true,
      running: true,
      types: ['test.refresh'],
      queued: 0,
      runningJobs: 0,
      overdue: 0,
      overrunning: 0,
      dead: 0,
      failed: 1,
      lastTickAt: new Date(start).toISOString(),
    });
  });
});

describe('jobs schema', () => {
  it('round-trips down and up', () => {
    const db = open();
    dropJobsSchema(db);
    applyJobsSchema(db);
    const tables = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'job%' ORDER BY name",
      )
      .pluck()
      .all();
    expect(tables).toEqual(['job_runs', 'job_schedules', 'jobs']);
  });
});
