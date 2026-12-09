import { randomBytes, randomUUID } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { getAccountDb } from '#account-db';
import { enqueueRefresh } from '#connectors/refresh';
import {
  hasRegisteredJobs,
  resetServerJobsForTests,
  startServerJobs,
  stopServerJobs,
} from '#jobs/runtime';
import { createPlaidRuntime } from '#plaid/router';

import { registerBackgroundJobs } from './background-jobs';

beforeEach(() => resetServerJobsForTests());
afterEach(async () => {
  await stopServerJobs(100);
  resetServerJobsForTests();
});

function plaidRuntime() {
  return createPlaidRuntime({
    PLAID_ENABLED: 'true',
    PLAID_CLIENT_ID: 'test-id',
    PLAID_SECRET: 'test-secret',
    PLAID_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
  });
}

describe('background job registration at startup', () => {
  it('refuses a refresh for a profile that is not active, before collecting', async () => {
    const db = getAccountDb().db;
    registerBackgroundJobs(db, plaidRuntime());
    const jobs = startServerJobs(db);
    const owner = { kind: 'profile', id: randomUUID() } as const;
    const { jobId } = enqueueRefresh(jobs, owner.id, {
      provider: 'plaid',
      connectionId: 'item-unknown',
    });
    const { timedOut, job } = await jobs.waitFor(jobId, owner, {
      timeoutMs: 5_000,
    });
    expect(timedOut).toBe(false);
    // Without the owner check the Plaid connector would run and fail as
    // PLAID_ITEM_NOT_FOUND instead.
    expect(job).toMatchObject({
      state: 'failed',
      lastError: { code: 'OWNER_INACTIVE' },
    });
  });

  it('registers no job type when Plaid is off, so the server runs as stock Actual', () => {
    registerBackgroundJobs(getAccountDb().db, null);
    expect(hasRegisteredJobs()).toBe(false);
  });
});
