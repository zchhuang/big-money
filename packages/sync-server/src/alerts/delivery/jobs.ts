// `alerts.deliver` (W10 M3): sends what is due on one channel. One job per
// channel and due time, so pushes waiting for quiet hours to end get their
// own run. Retries, backoff and the attempt cap come from the framework.
import type { JobDefinition, Jobs } from '#jobs/index';
import { PermanentJobError, RetryableJobError } from '#jobs/index';

import type { DeliveryService } from './service';

export const DELIVER_JOB = 'alerts.deliver';
const MAX_ATTEMPTS = 5;

type DeliverPayload = { channelId: string };

function parseDeliver(raw: unknown): DeliverPayload {
  if (
    typeof raw !== 'object' ||
    raw === null ||
    !('channelId' in raw) ||
    typeof raw.channelId !== 'string' ||
    !/^[0-9a-f-]{36}$/.test(raw.channelId)
  ) {
    throw new Error('invalid-delivery-payload');
  }
  return { channelId: raw.channelId };
}

/** Queues delivery for a channel of `profileId` at `runAt`. */
export function enqueueDelivery(
  jobs: Jobs | null,
  profileId: string,
  channelId: string,
  runAt: number,
) {
  if (!jobs) return;
  jobs.enqueue(DELIVER_JOB, {
    owner: { kind: 'profile', id: profileId },
    payload: { channelId },
    key: `${channelId}@${runAt}`,
    runAt,
  });
}

export function deliverJob(deps: {
  openDelivery: (profileId: string) => DeliveryService;
}): JobDefinition<DeliverPayload> {
  return {
    type: DELIVER_JOB,
    parsePayload: parseDeliver,
    timeoutMs: 60_000,
    maxAttempts: MAX_ATTEMPTS,
    backoff: { baseMs: 60_000, maxMs: 30 * 60_000 },
    async run({ owner, payload, attempt }) {
      if (owner.kind !== 'profile') {
        throw new PermanentJobError({
          code: 'OWNER_INVALID',
          action: 'configuration',
        });
      }
      const { retry } = await deps
        .openDelivery(owner.id)
        .deliver(payload.channelId, attempt >= MAX_ATTEMPTS);
      if (retry) throw new RetryableJobError({ code: retry });
    },
  };
}
