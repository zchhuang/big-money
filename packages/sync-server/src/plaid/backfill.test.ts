import { describe, expect, it } from 'vitest';

import { PermanentJobError } from '#jobs/index';

import { activityBackfillJob } from './backfill';
import type { PlaidConfig } from './config';
import type { PlaidService } from './service';

describe('the history load job', () => {
  it('gives no action when its own guard stops a load that is not moving', async () => {
    // A load whose window never reaches its target: the job's own guard
    // stops it. That is not a server setting the person could fix, so it
    // carries no action and the row says only that loading stopped.
    let reads = 0;
    const service = {
      async backfillActivity() {
        reads++;
        return { done: false };
      },
    } as unknown as PlaidService;
    const job = activityBackfillJob({
      service,
      config: {} as PlaidConfig,
    });
    const run = job.run({
      jobId: 'job-1',
      payload: job.parsePayload({ itemId: 'item-1' }),
      owner: { kind: 'profile', id: 'profile-a' },
      attempt: 1,
      signal: new AbortController().signal,
    });
    await expect(run).rejects.toBeInstanceOf(PermanentJobError);
    await expect(run).rejects.toMatchObject({
      code: 'PLAID_BACKFILL_STALLED',
      action: null,
    });
    expect(reads).toBe(10);
  });
});
