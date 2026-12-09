// A connection's health as the app shows it: one state, the action the user
// can take, and how fresh the data is. Pure: it reads the refresh job's
// status (docs/big-money/JOBS.md) and what the provider itself reported, and
// stores nothing of its own.
import type { JobStatus } from '#jobs/index';

import type { ConnectorAction } from './models';
import { actionMessages } from './refresh';

/**
 * - `pending`: never collected yet; the first refresh is queued or waiting.
 * - `healthy`: the last refresh succeeded.
 * - `refreshing`: a refresh is running now, or queued to run after a
 *   success.
 * - `retrying`: the last attempt failed and another is queued.
 * - `action_needed`: refreshes stopped; `action` says what would fix it.
 */
export type ConnectionHealthState =
  | 'pending'
  | 'healthy'
  | 'refreshing'
  | 'retrying'
  | 'stale'
  | 'action_needed';

export type ConnectionHealth = {
  state: ConnectionHealthState;
  action: ConnectorAction | null;
  /** Our code or the provider's machine code; never a provider message. */
  code: string | null;
  message: string | null;
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
  nextRunAt: string | null;
};

const actions = new Set<string>(Object.keys(actionMessages));
function isAction(value: string | null): value is ConnectorAction {
  return value !== null && actions.has(value);
}

/**
 * @param providerAction what the provider told us outside a refresh (a Plaid
 * webhook saying the login expired), or null when it reported nothing.
 */
export type StaleCheck = { now: number; staleAfterMs: number };

export function connectionHealth(
  job: JobStatus,
  providerAction: ConnectorAction | null,
  stale?: StaleCheck,
): ConnectionHealth {
  const health = currentHealth(job, providerAction);
  // Green only while the data is recent: a schedule that stopped running
  // leaves the last success behind without any failure to report.
  if (
    stale &&
    health.state === 'healthy' &&
    health.lastSuccessAt !== null &&
    stale.now - Date.parse(health.lastSuccessAt) > stale.staleAfterMs
  ) {
    return { ...health, state: 'stale', code: health.code ?? 'STALE' };
  }
  return health;
}

function currentHealth(
  job: JobStatus,
  providerAction: ConnectorAction | null,
): ConnectionHealth {
  // A login that expires soon still works: keep the refresh's own state and
  // add the warning, unless refreshing has already stopped for a reason.
  if (providerAction === 'reauthorize_soon') {
    const health = refreshHealth(job, null);
    return health.state === 'action_needed'
      ? health
      : {
          ...health,
          action: 'reauthorize_soon',
          code: 'PROVIDER_ATTENTION',
          message: actionMessages.reauthorize_soon,
        };
  }
  return refreshHealth(job, providerAction);
}

function refreshHealth(
  job: JobStatus,
  providerAction: ConnectorAction | null,
): ConnectionHealth {
  const times = {
    lastSuccessAt: job.lastSuccessAt,
    lastFailureAt: job.lastFailureAt,
    nextRunAt: job.nextRunAt,
  };
  const quiet = { action: null, code: null, message: null };
  if (job.state === 'running') {
    return { state: 'refreshing', ...quiet, ...times };
  }
  if (providerAction) {
    return {
      state: 'action_needed',
      action: providerAction,
      code: 'PROVIDER_ATTENTION',
      message: actionMessages[providerAction],
      ...times,
    };
  }
  const error = job.lastError;
  if (error && job.state === 'queued') {
    return {
      state: 'retrying',
      action: null,
      code: error.code,
      message: error.message,
      ...times,
    };
  }
  if (error && (job.state === 'failed' || job.state === 'dead')) {
    // A retryable failure that ran out of attempts has no action of its
    // own: the user can only try again later.
    const action = isAction(error.action) ? error.action : 'wait';
    return {
      state: 'action_needed',
      action,
      code: error.code,
      message: error.message ?? actionMessages[action],
      ...times,
    };
  }
  if (!job.lastSuccessAt) return { state: 'pending', ...quiet, ...times };
  // Queued after a success (Refresh now, a webhook, a due schedule): the
  // data is about to change, so the app keeps watching.
  if (job.state === 'queued') {
    return { state: 'refreshing', ...quiet, ...times };
  }
  return { state: 'healthy', ...quiet, ...times };
}
