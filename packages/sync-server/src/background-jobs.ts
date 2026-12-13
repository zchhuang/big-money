// Registers the server's background jobs and their owner checks. The one place
// that knows which providers the provider-neutral refresh job can run.
import type Database from 'better-sqlite3';

import {
  connectorRefreshJob,
  REFRESH_JOB,
  scheduleRefresh,
  stopRefreshing,
} from '#connectors/refresh';
import type { Jobs } from '#jobs/index';
import {
  getServerJobs,
  hasRegisteredJobs,
  registerJob,
  registerOwnerCheck,
  startServerJobs,
} from '#jobs/runtime';
import { activityBackfillJob } from '#plaid/backfill';
import { plaidConnections } from '#plaid/connections';
import { createPlaidConnector } from '#plaid/connector';
import { getPlaidRuntime } from '#plaid/router';
import type { PlaidRuntime } from '#plaid/router';
import type { PlaidStore } from '#plaid/store';
import { createVault } from '#plaid/vault';

import {
  connectionKey,
  createAlertHousekeeping,
  createAlertSettings,
  createAlertStore,
  enqueueEvaluation,
  evaluateJob,
  readProfileReports,
  scheduleSweep,
  sweepJob,
} from './alerts/index';
import { createFinancialStore } from './financial/store';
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
  registerJob(activityBackfillJob(plaid));
  registerJob(
    connectorRefreshJob(
      (profileId, provider) =>
        provider === 'plaid'
          ? createPlaidConnector({
              service: plaid.service,
              config: plaid.config,
              scope: profileId,
            })
          : null,
      // A refresh changes the connection's health: check it for alerts.
      {
        afterOutcome: ({ owner }) => {
          if (owner.kind === 'profile') {
            enqueueEvaluation(getServerJobs(), owner.id);
          }
        },
      },
    ),
  );
  registerAlertJobs(db, plaid);
}

/**
 * Alerts (W10) watch what Plaid collects, so they run exactly when Plaid is
 * configured. Their payloads are sealed with Plaid's key, like the financial
 * records they describe.
 */
function registerAlertJobs(db: Database.Database, plaid: PlaidRuntime) {
  const vault = createVault(plaid.config.encryptionKey);
  const deps = {
    openAlerts: (profileId: string) => createAlertStore(db, vault, profileId),
    readReports: (
      profileId: string,
      _signal: AbortSignal,
      evaluatedAt: number,
    ) => {
      // The same connection list and health Bank Sync shows.
      const items = plaid.service.list(profileId);
      const connections = plaidConnections(items, getServerJobs(), profileId);
      const financial = createFinancialStore(db, vault, profileId);
      return readProfileReports({
        financial,
        alerts: createAlertStore(db, vault, profileId),
        settings: createAlertSettings(db, vault, profileId, () =>
          financial.accounts(),
        ),
        connections,
        linkedAt: new Map(
          items.map(item => [connectionKey('plaid', item.id), item.createdAt]),
        ),
        evaluatedAt,
      });
    },
    watchedProfiles: () =>
      plaid.store.connections().current.map(c => c.profileId),
    housekeeping: createAlertHousekeeping(db),
    resolveJobs: getServerJobs,
  };
  registerJob(evaluateJob(deps));
  registerJob(sweepJob(deps));
}

/**
 * Reconciles Plaid refreshes with the stored Items at every start: schedules
 * each Item of this Plaid environment, and stops (unschedules and cancels) the
 * refreshes of anything else, an Item of the other environment (left from a
 * switch between Sandbox and Production, which this server cannot read) or
 * one no longer stored. Idempotent; it also repairs a schedule a failed Link
 * completion missed. One failing connection does not stop the rest.
 */
export function scheduleConnectionRefreshes(
  jobs: Jobs,
  store: Pick<PlaidStore, 'connections'> | null,
) {
  if (!store) return;
  const { current, other } = store.connections();
  const live = new Set(current.map(c => `${c.profileId}\n${c.itemId}`));
  const stale = [...other];
  for (const { owner, key } of jobs.listSchedules(REFRESH_JOB)) {
    const itemId = key.startsWith('plaid:') ? key.slice('plaid:'.length) : null;
    if (owner.kind !== 'profile' || itemId === null) continue;
    if (!live.has(`${owner.id}\n${itemId}`)) {
      stale.push({ profileId: owner.id, itemId });
    }
  }
  let failed = 0;
  for (const [connections, apply] of [
    [current, scheduleRefresh],
    [stale, stopRefreshing],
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

/**
 * Starts the server's background jobs: registers job types and owner checks,
 * starts the worker, and reconciles connection schedules. The one startup
 * entry, so no job type can run without its owner check. Returns null when no
 * job type is registered (Plaid off), as stock Actual.
 */
export function startBackgroundJobs(
  db: Database.Database,
  plaid: PlaidRuntime | null,
) {
  registerBackgroundJobs(db, plaid);
  const jobs = startServerJobs(db);
  if (!hasRegisteredJobs()) return null;
  try {
    scheduleConnectionRefreshes(jobs, plaid?.store ?? null);
  } catch {
    console.warn('Scheduling connection refreshes failed');
  }
  if (plaid) {
    try {
      scheduleSweep(jobs);
    } catch {
      console.warn('Scheduling the alerts sweep failed');
    }
  }
  return jobs;
}
