// Registers the server's background jobs and their owner checks. The one place
// that knows which providers the provider-neutral refresh job can run.
import type Database from 'better-sqlite3';

import { connectorRefreshJob, scheduleRefresh } from '#connectors/refresh';
import type { Jobs } from '#jobs/index';
import { registerJob, registerOwnerCheck } from '#jobs/runtime';
import { createPlaidConnector } from '#plaid/connector';
import { getPlaidRuntime } from '#plaid/router';
import type { PlaidRuntime } from '#plaid/router';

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
 * Schedules a refresh for every existing connection. Idempotent, so it runs
 * at every start and repairs a schedule a failed Link completion missed.
 */
export function scheduleConnectionRefreshes(
  jobs: Jobs,
  plaid: PlaidRuntime | null,
) {
  for (const { profileId, itemId } of plaid?.store.connections() ?? []) {
    scheduleRefresh(jobs, profileId, {
      provider: 'plaid',
      connectionId: itemId,
    });
  }
}
