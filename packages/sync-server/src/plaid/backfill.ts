// The `plaid.activity-backfill` job: loads an Item's older investment
// activity, back to the two years Plaid keeps ("Load history"). It reads a
// chunk at a time and commits each, so the covered window is its progress:
// a retry, or a later load, resumes where the last one stopped.
import createDebug from 'debug';

import { actionMessages, toJobError } from '#connectors/refresh';
import { PermanentJobError } from '#jobs/index';
import type { EnqueueResult, JobDefinition, Jobs } from '#jobs/index';

import type { PlaidConfig } from './config';
import { createPlaidConnector } from './connector';
import type { PlaidService } from './service';

export const BACKFILL_JOB = 'plaid.activity-backfill';

type BackfillPayload = { itemId: string };

// Off unless DEBUG enables it: provider errors can carry tokens or amounts.
const debugSensitive = createDebug('actual-sensitive:plaid');
// Printable ASCII only, as for refresh payloads.
const ITEM_ID = /^[\x21-\x7e]{1,200}$/;
// Two years in 180-day chunks is five; more means the window stopped moving.
const MAX_CHUNKS = 10;

function parseBackfillPayload(raw: unknown): BackfillPayload {
  const itemId: unknown =
    typeof raw === 'object' && raw !== null && 'itemId' in raw
      ? raw.itemId
      : undefined;
  if (typeof itemId !== 'string' || !ITEM_ID.test(itemId)) {
    throw new Error('invalid-backfill-payload');
  }
  return { itemId };
}

function owner(profileId: string) {
  return { kind: 'profile', id: profileId } as const;
}

/** Queues a history load, or joins the one queued or running. */
export function enqueueBackfill(
  jobs: Jobs,
  profileId: string,
  itemId: string,
): EnqueueResult {
  return jobs.enqueue(BACKFILL_JOB, {
    owner: owner(profileId),
    payload: { itemId },
    key: itemId,
  });
}

/**
 * The latest history load's state, and the connector action it stopped on
 * (only an action from the fixed set; codes and messages stay on the server).
 */
export function backfillStatus(jobs: Jobs, profileId: string, itemId: string) {
  const status = jobs.status(owner(profileId), BACKFILL_JOB, itemId);
  return {
    state: status.state,
    reason: status.lastError?.action ?? null,
    failedAt: status.lastFailureAt,
  };
}

/** Cancels a queued or running history load, as when the Item is removed. */
export function cancelBackfill(jobs: Jobs, profileId: string, itemId: string) {
  for (const job of jobs.listJobs(owner(profileId), {
    type: BACKFILL_JOB,
    key: itemId,
  })) {
    if (job.state === 'queued' || job.state === 'running') {
      jobs.cancel(job.id, owner(profileId));
    }
  }
}

export function activityBackfillJob(plaid: {
  service: PlaidService;
  config: PlaidConfig;
}): JobDefinition<BackfillPayload> {
  return {
    type: BACKFILL_JOB,
    parsePayload: parseBackfillPayload,
    timeoutMs: 10 * 60_000,
    // Plaid can take a while to prepare history (PRODUCT_NOT_READY).
    maxAttempts: 8,
    backoff: { baseMs: 60_000, maxMs: 30 * 60_000 },
    async run({ payload, owner, signal }) {
      if (owner.kind !== 'profile') {
        throw new PermanentJobError({
          code: 'OWNER_INVALID',
          action: 'configuration',
          message: actionMessages.configuration,
        });
      }
      try {
        for (let chunk = 0; ; chunk++) {
          if (chunk >= MAX_CHUNKS) throw new Error('plaid-backfill-stalled');
          const { done } = await plaid.service.backfillActivity(
            owner.id,
            payload.itemId,
            signal,
          );
          if (done) return;
        }
      } catch (error) {
        debugSensitive('Loading investment history failed: %O', error);
        const message = error instanceof Error ? error.message : '';
        if (
          message === 'plaid-product-not-initialized' ||
          message === 'plaid-product-not-configured'
        ) {
          throw new PermanentJobError({
            code: message.toUpperCase().replaceAll('-', '_'),
            action: 'unsupported',
            message: actionMessages.unsupported,
          });
        }
        if (message === 'plaid-backfill-stalled') {
          // Ours, not the provider's: the window stopped moving. Nothing the
          // person could set would fix it, so no action: the row says only
          // that loading stopped, and Load history can try again.
          throw new PermanentJobError({ code: 'PLAID_BACKFILL_STALLED' });
        }
        const connector = createPlaidConnector({
          service: plaid.service,
          config: plaid.config,
          scope: owner.id,
        });
        throw toJobError(connector.classify(error));
      }
    },
  };
}
