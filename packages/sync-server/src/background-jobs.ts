// Registers the server's background jobs and their owner checks. The one place
// that knows which providers the provider-neutral refresh job can run.
import type Database from 'better-sqlite3';

import {
  connectorRefreshJob,
  scheduleRefresh,
  unscheduleRefresh,
} from '#connectors/refresh';
import type { Jobs } from '#jobs/index';
import { registerJob, registerOwnerCheck } from '#jobs/runtime';
import { createPlaidConnector } from '#plaid/connector';
import { getPlaidRuntime } from '#plaid/router';
import type { PlaidRuntime } from '#plaid/router';
import type { PlaidStore } from '#plaid/store';

import { createProfileService } from './profiles/service';

/** Plaid's runtime, or null when it is off or its configuration is invalid. */
export function plaidRuntimeForJobs(): PlaidRuntime | null {
  try {
    return getPlaidRuntime();
  } catch {
    // The /plaid/status route reports the invalid configuration.
    console.warn('Plaid configuration is invalid; refresh jobs are off');
    return null;
  }
}

/** Call before the job system starts. */
export function registerBackgroundJobs(
  db: Database.Database,
  plaid: PlaidRuntime | null,
) {
  // A profile's jobs run only while it has an enabled owner.
  const profiles = createProfileService(db);
  registerOwnerCheck('profile', profileId => profiles.isActive(profileId));
  if (!plaid) return;
  registerJob(
    connectorRefreshJob((profileId, provider) =>
      provider === 'plaid'
        ? createPlaidConnector({
            service: plaid.service,
            config: plaid.config,
            scope: profileId,
          })
        : null,
    ),
  );
}

/**
 * Schedules a refresh for every connection in this Plaid environment and
 * removes the schedules of the others (left from a switch between Sandbox
 * and Production, whose Items this server cannot read). Idempotent, so it
 * runs at every start and repairs a schedule a failed Link missed. One
 * failing connection does not stop the rest.
 */
export function scheduleConnectionRefreshes(
  jobs: Jobs,
  store: Pick<PlaidStore, 'connections'> | null,
) {
  if (!store) return;
  const { current, other } = store.connections();
  let failed = 0;
  for (const [connections, apply] of [
    [current, scheduleRefresh],
    [other, unscheduleRefresh],
  ] as const) {
    for (const { profileId, itemId } of connections) {
      try {
        apply(jobs, profileId, { provider: 'plaid', connectionId: itemId });
      } catch {
        failed++;
      }
    }
  }
  if (failed) console.warn(`Scheduling ${failed} connection refreshes failed`);
}
