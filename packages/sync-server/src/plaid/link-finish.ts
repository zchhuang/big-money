// The `plaid.link-finish` job: finishes a bank sign-in on the server, so a
// connection no longer depends on the app staying open while the person is
// at their bank. On an iPhone the app sleeps as soon as Safari or the bank's
// own app takes over, and its own checks stop until it is opened again.
import { enqueueRefresh, scheduleRefresh } from '#connectors/refresh';
import { PermanentJobError, RetryableJobError } from '#jobs/index';
import type { EnqueueResult, JobDefinition, Jobs } from '#jobs/index';
import { logUnexpected } from '#logging/errors';
import { log, logIdOf, withLogContext } from '#logging/logger';

import type { PlaidService } from './service';

export const LINK_FINISH_JOB = 'plaid.link-finish';

// How often Plaid is asked: often while a sign-in is likely under way, then
// slower, until the session expires or the person leaves Plaid's page.
export const LINK_CHECK_MS = 20_000;
export const LINK_CHECK_SLOW_MS = 60_000;
const FAST_CHECKS = 30;
// Plaid's Link tokens last four hours unless it says otherwise.
const FALLBACK_LIFETIME_MS = 4 * 60 * 60_000;
// Enough checks to cover a day, far past any Link token's life.
const MAX_CHECKS = 2_000;

type LinkFinishPayload = { sessionId: string; expiresAt: number };

const SESSION_ID = /^[0-9a-f-]{36}$/;

function parseLinkFinishPayload(raw: unknown): LinkFinishPayload {
  if (typeof raw !== 'object' || raw === null) {
    throw new Error('invalid-link-finish-payload');
  }
  const sessionId: unknown = 'sessionId' in raw ? raw.sessionId : undefined;
  const expiresAt: unknown = 'expiresAt' in raw ? raw.expiresAt : undefined;
  if (
    typeof sessionId !== 'string' ||
    !SESSION_ID.test(sessionId) ||
    typeof expiresAt !== 'number' ||
    !Number.isFinite(expiresAt)
  ) {
    throw new Error('invalid-link-finish-payload');
  }
  return { sessionId, expiresAt };
}

function owner(profileId: string) {
  return { kind: 'profile', id: profileId } as const;
}

function plaidPayload(itemId: string) {
  return { provider: 'plaid', connectionId: itemId };
}

/** Starts checking a new Link session on the server, from its expiration. */
export function enqueueLinkFinish(
  jobs: Jobs,
  profileId: string,
  sessionId: string,
  expiration: string,
  now = Date.now(),
): EnqueueResult {
  const parsed = Date.parse(expiration);
  return jobs.enqueue(LINK_FINISH_JOB, {
    owner: owner(profileId),
    payload: {
      sessionId,
      expiresAt: Number.isNaN(parsed) ? now + FALLBACK_LIFETIME_MS : parsed,
    },
    key: sessionId,
    runAt: now + LINK_CHECK_MS,
  });
}

/** Stops the server's checks once a session is finished some other way. */
function cancelLinkFinish(jobs: Jobs, profileId: string, sessionId: string) {
  for (const job of jobs.listJobs(owner(profileId), {
    type: LINK_FINISH_JOB,
    key: sessionId,
  })) {
    if (job.state === 'queued') jobs.cancel(job.id, owner(profileId));
  }
}

/**
 * Finishes a Link session and starts collecting from its Item: the one way
 * a connection is made, whether the app asks or the server's own check does.
 */
export async function completeLink(
  service: PlaidService,
  jobs: Jobs | null,
  profileId: string,
  sessionId: string,
) {
  const result = await service.complete(profileId, sessionId);
  withLogContext({ conn: logIdOf(result.itemId) }, () =>
    log.info('bank.linked', {}),
  );
  if (jobs) {
    // Link already succeeded: a scheduling failure must not undo that.
    // Startup schedules every Item again.
    try {
      cancelLinkFinish(jobs, profileId, sessionId);
      const payload = plaidPayload(result.itemId);
      scheduleRefresh(jobs, profileId, payload);
      // Collect now rather than at the next run. After re-authorization a
      // run that started before it must run again, not be joined.
      enqueueRefresh(jobs, profileId, payload, { rerunIfRunning: true });
    } catch (error) {
      logUnexpected('plaid', error);
    }
  }
  return result;
}

export function linkFinishJob(plaid: {
  service: PlaidService;
  jobs: () => Jobs | null;
  now?: () => number;
}): JobDefinition<LinkFinishPayload> {
  const now = plaid.now ?? (() => Date.now());
  return {
    type: LINK_FINISH_JOB,
    parsePayload: parseLinkFinishPayload,
    timeoutMs: 2 * 60_000,
    maxAttempts: MAX_CHECKS,
    async run({ payload, owner, attempt }) {
      if (owner.kind !== 'profile') {
        throw new PermanentJobError({ code: 'OWNER_INVALID' });
      }
      try {
        await completeLink(
          plaid.service,
          plaid.jobs(),
          owner.id,
          payload.sessionId,
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : '';
        // The person left Plaid's page, or the session is gone: nothing
        // will finish, and there is nothing to report.
        if (
          message === 'plaid-link-exited' ||
          message === 'plaid-session-not-found'
        ) {
          return;
        }
        if (now() >= payload.expiresAt) {
          throw new PermanentJobError({ code: 'PLAID_LINK_EXPIRED' });
        }
        throw new RetryableJobError({
          code:
            message === 'plaid-link-pending'
              ? 'PLAID_LINK_PENDING'
              : 'PLAID_LINK_CHECK_FAILED',
          retryAfterMs:
            attempt < FAST_CHECKS ? LINK_CHECK_MS : LINK_CHECK_SLOW_MS,
        });
      }
    },
  };
}
