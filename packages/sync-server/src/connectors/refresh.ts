// The `connectors.refresh` job: collects one connection for one profile.
// Scheduling, retries, coalescing and leases belong to the job framework
// (docs/big-money/JOBS.md); this file maps a connector's outcome onto it.
import createDebug from 'debug';

import { PermanentJobError, RetryableJobError } from '#jobs/index';
import type { EnqueueResult, JobDefinition, Jobs } from '#jobs/index';
import { describeError } from '#logging/errors';
import { log, logIdOf, withLogContext } from '#logging/logger';

import { COLLECTION_CONFLICT, INGESTION_FAILED } from './models';
import type {
  Connector,
  ConnectorAction,
  ConnectorFailure,
  RefreshPayload,
} from './models';

export const REFRESH_JOB = 'connectors.refresh';

// Off unless DEBUG enables it: provider errors can carry tokens or amounts.
const debugSensitive = createDebug('actual-sensitive:connectors');

/**
 * Returns the connector for a provider bound to one profile's stores, or
 * null when that provider is not configured for it.
 */
export type ResolveConnector = (
  profileId: string,
  provider: string,
) => Connector | null;

const PROVIDER = /^[a-z][a-z0-9_-]{0,31}$/;
// Printable ASCII only: connection ids are provider identifiers.
const CONNECTION_ID = /^[\x21-\x7e]{1,200}$/;

/** Validates a queued or stored payload. Extra fields are ignored. */
export function parseRefreshPayload(raw: unknown): RefreshPayload {
  if (typeof raw !== 'object' || raw === null) {
    throw new Error('invalid-refresh-payload');
  }
  const provider: unknown = 'provider' in raw ? raw.provider : undefined;
  const connectionId: unknown =
    'connectionId' in raw ? raw.connectionId : undefined;
  if (
    typeof provider !== 'string' ||
    !PROVIDER.test(provider) ||
    typeof connectionId !== 'string' ||
    !CONNECTION_ID.test(connectionId)
  ) {
    throw new Error('invalid-refresh-payload');
  }
  return { provider, connectionId };
}

/** One key per connection, shared by schedules, webhooks and "Sync now". */
export function refreshKey(payload: RefreshPayload) {
  return `${payload.provider}:${payload.connectionId}`;
}

/**
 * Queues a refresh, or joins the one already queued or running for this
 * connection. The caller must have authorized `profileId`.
 */
export function enqueueRefresh(
  jobs: Jobs,
  profileId: string,
  payload: RefreshPayload,
  options: { rerunIfRunning?: boolean; runAt?: number } = {},
): EnqueueResult {
  return jobs.enqueue(REFRESH_JOB, {
    owner: { kind: 'profile', id: profileId },
    payload,
    key: refreshKey(payload),
    ...options,
  });
}

// Our own words for each action: provider messages are never stored. Each
// stays true whether the job retries or has given up.
export const actionMessages: Record<ConnectorAction, string> = {
  wait: 'The provider could not be reached.',
  reauthorize: 'Sign in to this connection again.',
  reauthorize_soon: 'This connection needs you to sign in again soon.',
  reconnect: 'This connection was removed. Connect the account again.',
  fix_input: 'The data from this source could not be read.',
  unsupported: 'This institution or product cannot be collected.',
  configuration: 'The server is not set up for this connection.',
  user_input: 'This connection is waiting for you to finish a step.',
};

// Codes for our own failures, which must not read as a provider outage.
const ownFailures: Record<string, string> = {
  [INGESTION_FAILED]: 'The collected data could not be added to your records.',
  [COLLECTION_CONFLICT]:
    'Another refresh of this connection saved its data first.',
};

/** The job error for a classified connector failure. */
export function toJobError(failure: ConnectorFailure) {
  const message = ownFailures[failure.code] ?? actionMessages[failure.action];
  return failure.retryable
    ? new RetryableJobError({
        code: failure.code,
        message,
        retryAfterMs: failure.retryAfterMs,
      })
    : new PermanentJobError({
        code: failure.code,
        action: failure.action,
        message,
      });
}

export function connectorRefreshJob(
  resolve: ResolveConnector,
  options: {
    /**
     * Called once each attempt's result is recorded, whether it succeeded or
     * failed: the connection's health may have changed. Health read from
     * here already reflects the attempt.
     */
    afterOutcome?: JobDefinition<RefreshPayload>['afterOutcome'];
  } = {},
): JobDefinition<RefreshPayload> {
  return {
    type: REFRESH_JOB,
    parsePayload: parseRefreshPayload,
    timeoutMs: 5 * 60_000,
    maxAttempts: 5,
    afterOutcome: options.afterOutcome,
    async run({ payload, owner, signal }) {
      // Stores come from the owner only; the payload names a connection
      // inside that owner's scope.
      if (owner.kind !== 'profile') {
        throw new PermanentJobError({
          code: 'OWNER_INVALID',
          action: 'configuration',
          message: actionMessages.configuration,
        });
      }
      const conn = logIdOf(payload.connectionId);
      const connector = resolve(owner.id, payload.provider);
      if (!connector) {
        throw new PermanentJobError({
          code: 'CONNECTOR_UNAVAILABLE',
          action: 'configuration',
          message: actionMessages.configuration,
        });
      }
      const start = performance.now();
      const ms = () => Math.round(performance.now() - start);
      try {
        await withLogContext({ conn }, async () => {
          const outcome = await connector.collect(payload.connectionId, signal);
          log.info('bank.refresh', {
            outcome: 'collected',
            collected: Object.fromEntries(
              outcome.collected.map(one => [one.product, one.updated]),
            ),
            skipped: Object.fromEntries(
              outcome.skipped.map(one => [one.product, one.reason]),
            ),
            ms: ms(),
          });
        });
      } catch (error) {
        // After an abort (timeout, cancel, takeover, shutdown) the framework
        // records the outcome from the abort reason, whatever is thrown here.
        // The job stores only the classified code, so keep the original
        // where a developer can find it.
        debugSensitive('Collecting %s failed: %O', payload.provider, error);
        const failure = connector.classify(error);
        withLogContext({ conn }, () => {
          if (signal.aborted) {
            log.info('bank.refresh', { outcome: 'stopped', ms: ms() });
            return;
          }
          log.warn('bank.refresh', {
            outcome: 'failed',
            code: failure.code,
            action: failure.action,
            retryable: failure.retryable,
            ...describeError(error),
            ms: ms(),
          });
        });
        throw toJobError(failure);
      }
    },
  };
}

/** How often a connection is refreshed when nothing else asks for it. */
export const REFRESH_EVERY_MS = 6 * 60 * 60_000;

function scheduleId(payload: RefreshPayload) {
  return `refresh:${refreshKey(payload)}`;
}

/**
 * Refreshes a connection periodically. Idempotent: scheduling again keeps
 * one schedule and its next run. Uses the same key as on-demand refreshes,
 * so a due schedule joins a refresh that is already queued or running.
 */
export function scheduleRefresh(
  jobs: Jobs,
  profileId: string,
  payload: RefreshPayload,
  everyMs = REFRESH_EVERY_MS,
) {
  jobs.schedule({
    id: scheduleId(payload),
    type: REFRESH_JOB,
    owner: { kind: 'profile', id: profileId },
    payload,
    key: refreshKey(payload),
    everyMs,
  });
}

/** Stops the periodic refresh. False when the profile had none. */
export function unscheduleRefresh(
  jobs: Jobs,
  profileId: string,
  payload: RefreshPayload,
) {
  return jobs.unschedule(scheduleId(payload), {
    kind: 'profile',
    id: profileId,
  });
}

/**
 * For a removed connection: drops its schedule and cancels a queued or
 * running refresh, so nothing runs against a connection that is gone.
 */
export function stopRefreshing(
  jobs: Jobs,
  profileId: string,
  payload: RefreshPayload,
) {
  unscheduleRefresh(jobs, profileId, payload);
  cancelRefreshes(jobs, profileId, payload);
}

/** Cancels a queued or running refresh of the connection. */
export function cancelRefreshes(
  jobs: Jobs,
  profileId: string,
  payload: RefreshPayload,
) {
  const owner = { kind: 'profile', id: profileId } as const;
  for (const job of jobs.listJobs(owner, {
    type: REFRESH_JOB,
    key: refreshKey(payload),
  })) {
    if (job.state === 'queued' || job.state === 'running') {
      jobs.cancel(job.id, owner);
    }
  }
}
