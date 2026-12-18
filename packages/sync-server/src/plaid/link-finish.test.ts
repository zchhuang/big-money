import { describe, expect, it } from 'vitest';

import { PermanentJobError, RetryableJobError } from '#jobs/index';

import {
  LINK_CHECK_MS,
  LINK_CHECK_SLOW_MS,
  linkFinishJob,
} from './link-finish';
import type { PlaidService } from './service';

const sessionId = '00000000-0000-4000-8000-000000000001';
const owner = { kind: 'profile', id: 'profile-a' } as const;

function job(failure: string, now = 1_000) {
  const service = {
    async complete() {
      throw new Error(failure);
    },
  } as unknown as PlaidService;
  return linkFinishJob({ service, jobs: () => null, now: () => now });
}

function run(
  definition: ReturnType<typeof linkFinishJob>,
  attempt = 1,
  expiresAt = 60_000,
) {
  return definition.run({
    jobId: 'job-1',
    payload: definition.parsePayload({ sessionId, expiresAt }),
    owner,
    attempt,
    signal: new AbortController().signal,
  });
}

describe('the sign-in finishing job', () => {
  it('checks again soon while the person is still at their bank', async () => {
    const result = run(job('plaid-link-pending'));
    await expect(result).rejects.toBeInstanceOf(RetryableJobError);
    await expect(result).rejects.toMatchObject({
      code: 'PLAID_LINK_PENDING',
      retryAfterMs: LINK_CHECK_MS,
    });
  });

  it('checks less often after the first ten minutes', async () => {
    await expect(run(job('plaid-link-pending'), 40)).rejects.toMatchObject({
      retryAfterMs: LINK_CHECK_SLOW_MS,
    });
  });

  it('stops once the session has expired', async () => {
    const result = run(job('plaid-link-pending', 60_000));
    await expect(result).rejects.toBeInstanceOf(PermanentJobError);
    await expect(result).rejects.toMatchObject({ code: 'PLAID_LINK_EXPIRED' });
  });

  it.each(['plaid-link-exited', 'plaid-session-not-found'])(
    'stops quietly when nothing will finish (%s)',
    async failure => {
      await expect(run(job(failure))).resolves.toBeUndefined();
    },
  );

  it('keeps checking after a failed request to Plaid', async () => {
    await expect(run(job('plaid-provider-error'))).rejects.toMatchObject({
      code: 'PLAID_LINK_CHECK_FAILED',
    });
  });

  it('refuses a payload it did not write', () => {
    const definition = job('plaid-link-pending');
    expect(() =>
      definition.parsePayload({ sessionId: 'x', expiresAt: 1 }),
    ).toThrow('invalid-link-finish-payload');
  });
});
