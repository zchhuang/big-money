// Registers the server's background jobs and their owner checks. The one place
// that knows which providers the provider-neutral refresh job can run.
import type Database from 'better-sqlite3';

import {
  BACKUP_JOB,
  BACKUP_JOB_KEY,
  BACKUP_OWNER,
  backupJob,
  reconcileBackups,
  scheduleBackups,
  unscheduleBackups,
} from '#backups/jobs';
import type { BackupJobDeps } from '#backups/jobs';
import {
  enqueueOffsite,
  OFFSITE_JOB,
  OFFSITE_JOB_KEY,
  OFFSITE_OWNER,
  offsiteJob,
} from '#backups/offsite';
import type { BackupState } from '#backups/settings';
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
  backupAttention,
  connectionAttention,
  connectionKey,
  createAlertHousekeeping,
  createAlertStore,
  enqueueEvaluation,
  evaluateJob,
  readLargeTransactions,
  scheduleSweep,
  sweepJob,
} from './alerts/index';
import type { EventReport, SourceReport } from './alerts/models';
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
// Set by registerBackgroundJobs: what a change to the owner's backup setup
// sets off (M2.1).
let onBackupSetupChange: (() => void) | null = null;

/**
 * The owner changed the backup setup in the app: reschedule backups (on, off,
 * a first backup with a new key) and re-check the owner's alert now rather
 * than at the next sweep. Nothing to do before jobs start.
 */
export function backupSetupChanged() {
  onBackupSetupChange?.();
}

export function registerBackgroundJobs(
  db: Database.Database,
  plaid: PlaidRuntime | null,
  backups: BackupJobDeps | null = null,
) {
  // A profile's jobs run only while it has an enabled owner.
  const profiles = createProfileService(db);
  onBackupSetupChange = () => {
    const jobs = getServerJobs();
    if (!jobs) return;
    if (backups?.setup) reconcileBackups(jobs, backups.setup());
    const owner = plaid ? profiles.serverOwnerProfile() : null;
    if (owner) enqueueEvaluation(jobs, owner.id);
  };
  let announcedOwner: string | undefined;
  registerOwnerCheck('profile', profileId => profiles.isActive(profileId));
  // Backups (W8.2) need no Plaid: they run whenever they are configured.
  // With alerts on, each attempt's result is checked for the owner's alert.
  if (backups) {
    const checkAlert = plaid
      ? () => {
          const owner = profiles.serverOwnerProfile();
          if (owner) {
            // Once per server start, and again if it changes, so the
            // owner can see where backup alerts go.
            if (owner.id !== announcedOwner) {
              announcedOwner = owner.id;
              console.log(
                owner.hasAccount
                  ? `Backup alerts go to the server owner's personal profile (${owner.id}).`
                  : `Backup alerts go to the personal profile (${owner.id}) of the owner from shared-password days, because no owner with an account has a personal profile.`,
              );
            }
            enqueueEvaluation(getServerJobs(), owner.id);
          } else {
            console.warn(
              'Backup alerts: the server owner has no personal profile yet, so no backup alert was raised.',
            );
          }
        }
      : undefined;
    const { offsite, target } = backups;
    registerJob(
      backupJob({
        ...backups,
        afterOutcome: checkAlert,
        // The off-site copy (M3) follows each backup, as its own job.
        onWritten:
          offsite && target
            ? () => {
                const jobs = getServerJobs();
                if (jobs) enqueueOffsite(jobs);
              }
            : undefined,
      }),
    );
    if (offsite && target) {
      registerJob(
        offsiteJob({
          local: target,
          offsite,
          ...(backups.retention ? { retention: backups.retention } : {}),
          ...(backups.now ? { now: backups.now } : {}),
          ...(backups.log ? { log: backups.log } : {}),
          ...(backups.offsiteReport ? { report: backups.offsiteReport } : {}),
          afterOutcome: checkAlert,
        }),
      );
    }
  }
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
  registerAlertJobs(
    db,
    plaid,
    backups !== null,
    Boolean(backups?.offsite && backups.target),
    () => (backups?.setup ? backups.setup().state : backups ? 'on' : 'off'),
    () =>
      backups?.offsiteReport
        ? (backups.offsiteReport.skipped?.length ?? null)
        : 0,
  );
}

/**
 * Alerts (W10) watch what Plaid collects, so they run exactly when Plaid is
 * configured. Their payloads are sealed with Plaid's key, like the financial
 * records they describe.
 */
function registerAlertJobs(
  db: Database.Database,
  plaid: PlaidRuntime,
  backupsOn: boolean,
  offsiteOn = false,
  backupState: () => BackupState = () => (backupsOn ? 'on' : 'off'),
  offsiteSkipped: () => number | null = () => 0,
) {
  const vault = createVault(plaid.config.encryptionKey);
  const profiles = createProfileService(db);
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
      const reports: (SourceReport | EventReport)[] = [
        connectionAttention(connections),
        readLargeTransactions({
          financial: createFinancialStore(db, vault, profileId),
          alerts: createAlertStore(db, vault, profileId),
          connections,
          linkedAt: new Map(
            items.map(item => [
              connectionKey('plaid', item.id),
              item.createdAt,
            ]),
          ),
          evaluatedAt,
        }),
      ];
      // Backups are the server's, so only its owner is told (W8.2). Turned
      // off, the report watches the subject and raises nothing: an open
      // alert resolves (M2.1).
      if (profileId === profiles.serverOwnerProfileId()) {
        const jobs = getServerJobs();
        reports.push(
          backupAttention(
            backupsOn && jobs
              ? jobs.status(BACKUP_OWNER, BACKUP_JOB, BACKUP_JOB_KEY)
              : null,
            Date.now(),
            offsiteOn && jobs
              ? jobs.status(OFFSITE_OWNER, OFFSITE_JOB, OFFSITE_JOB_KEY)
              : null,
            backupState(),
            offsiteOn ? offsiteSkipped() : 0,
          ),
        );
      }
      return reports;
    },
    watchedProfiles: () => {
      const watched = plaid.store.connections().current.map(c => c.profileId);
      // Always, so an alert from before backups were turned off resolves.
      const owner = profiles.serverOwnerProfileId();
      return owner ? [...watched, owner] : watched;
    },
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
 * job type is registered (Plaid and backups off), as stock Actual.
 */
export function startBackgroundJobs(
  db: Database.Database,
  plaid: PlaidRuntime | null,
  backups: BackupJobDeps | null = null,
) {
  registerBackgroundJobs(db, plaid, backups);
  const jobs = startServerJobs(db);
  if (!hasRegisteredJobs()) return null;
  try {
    if (backups) {
      if (backups.setup) {
        reconcileBackups(jobs, backups.setup());
      } else {
        scheduleBackups(jobs, backups.config);
      }
      // Catches up on start: the backup before an upgrade, and any copy a
      // stopped server did not finish. Never awaited, so a slow bucket
      // holds nothing up.
      if (backups.offsite && backups.target) enqueueOffsite(jobs);
    } else {
      unscheduleBackups(jobs);
    }
  } catch (error) {
    // Our own text: an invalid BACKUP_SCHEDULE or BACKUP_TIMEZONE.
    console.warn(
      `Scheduling backups failed: ${error instanceof Error ? error.message : 'unexpected error'}`,
    );
  }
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
