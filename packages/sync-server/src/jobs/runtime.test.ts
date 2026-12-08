import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  getServerJobs,
  registerJob,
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
    expect(serverJobsHealth()).toEqual({
      enabled: false,
      error: 'not-started',
    });
    startServerJobs(db);

    expect(serverJobsHealth()).toMatchObject({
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
});
