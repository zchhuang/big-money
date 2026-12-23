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
import { readStoredBackupSettings } from '#backups/settings';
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
import { logUnexpected } from '#logging/errors';
import { activityBackfillJob } from '#plaid/backfill';
import { plaidConnections } from '#plaid/connections';
import { createPlaidConnector } from '#plaid/connector';
import { linkFinishJob } from '#plaid/link-finish';
import { getPlaidRuntime } from '#plaid/router';
import type { PlaidRuntime } from '#plaid/router';
import type { PlaidStore } from '#plaid/store';
import { createVault } from '#plaid/vault';

import {
  backupAttention,
  backupKeyChanged,
  channelAttention,
  connectionKey,
  createAlertDelivery,
  createAlertHousekeeping,
  createAlertSettings,
  createAlertStore,
  deliverJob,
  enqueueDelivery,
  enqueueEvaluation,
  evaluateJob,
  readAlertChannels,
  readEndedBudgetMonths,
  readProfileReports,
  scheduleSweep,
  sweepJob,
} from './alerts/index';
import type { EventReport, SourceReport } from './alerts/models';
import { alertsVaultKey } from './alerts/vault-key';
import { createPortfolioRepository } from './financial/portfolio/repository';
import { createFinancialStore } from './financial/store';
import {
  enqueueMarketDataBackfill,
  heldInstruments,
  marketDataBackfillJob,
  marketDataRefreshJob,
  profilesWithTiingoKey,
  reconcileMarketDataRefreshes,
  tiingoKeyChanged,
} from './market-data/index';
import { getMarketDataRuntime } from './market-data/server';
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

/** Call before the job system starts. */
export function registerBackgroundJobs(
  db: Database.Database,
  plaid: PlaidRuntime | null,
  backups: BackupJobDeps | null = null,
): { alertsOn: boolean } {
  // A profile's jobs run only while it has an enabled owner.
  const profiles = createProfileService(db);
  // Alerts need the vault key, and something to watch: Plaid or backups.
  const alertsKey =
    plaid || backups ? (plaid?.config.encryptionKey ?? alertsVaultKey()) : null;
  onBackupSetupChange = () => {
    const jobs = getServerJobs();
    if (!jobs) return;
    if (backups?.setup) reconcileBackups(jobs, backups.setup());
    const owner = alertsKey ? profiles.serverOwnerProfile() : null;
    if (owner) enqueueEvaluation(jobs, owner.id);
  };
  let announcedOwner: string | undefined;
  registerOwnerCheck('profile', profileId => profiles.isActive(profileId));
  // Backups (W8.2) need no Plaid: they run whenever they are configured.
  // With alerts on, each attempt's result is checked for the owner's alert.
  if (backups) {
    const checkAlert = alertsKey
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
    const { offsite, setup, target } = backups;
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
          ...(setup ? { isOff: () => setup().state === 'off' } : {}),
          afterOutcome: checkAlert,
        }),
      );
    }
  }
  if (alertsKey) {
    registerAlertJobs({ db, vaultKey: alertsKey, plaid, backups });
  }
  registerMarketDataJob(db);
  if (!plaid) return { alertsOn: alertsKey !== null };
  registerJob(activityBackfillJob(plaid));
  registerJob(linkFinishJob({ service: plaid.service, jobs: getServerJobs }));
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
  return { alertsOn: alertsKey !== null };
}

/**
 * Market data (W5.8) needs the server key, which keeps each profile's
 * provider key sealed; no bank. Held securities are read only with it too.
 */
function registerMarketDataJob(db: Database.Database) {
  const runtime = getMarketDataRuntime();
  const vaultKey = alertsVaultKey();
  if (!runtime || !vaultKey) return;
  const vault = createVault(vaultKey);
  registerJob(
    marketDataRefreshJob({
      open: profileId => runtime.open(profileId),
      storedSymbols: () => runtime.repository.symbolsWithHistory(),
      enqueueBackfill: profileId => {
        const jobs = getServerJobs();
        if (jobs) enqueueMarketDataBackfill(jobs, profileId);
      },
    }),
  );
  registerJob(
    marketDataBackfillJob({
      open: profileId => runtime.open(profileId),
      held: profileId =>
        heldInstruments(
          createPortfolioRepository(db, vault, profileId).securities(),
        ),
      stored: symbol => runtime.repository.instrument(symbol),
    }),
  );
}

/**
 * A profile's Tiingo key was saved or removed: its nightly refresh starts or
 * stops, and a saved key starts the backfill of what the profile holds.
 * Nothing to do before jobs start; startup reconciles. Never fails the save.
 */
export function marketDataKeyChanged(profileId: string, hasKey: boolean) {
  const jobs = getServerJobs();
  if (!jobs || !getMarketDataRuntime()) return;
  try {
    tiingoKeyChanged(jobs, profileId, hasKey);
  } catch (error) {
    logUnexpected('market-data', error);
  }
}

/**
 * Alerts (W10) watch what Plaid collects and, for the server owner, backups
 * (W8.2). They run whenever the server has its vault key, with or without
 * Plaid: their payloads are sealed with it, like the financial records they
 * describe.
 */
type AlertJobsOptions = {
  db: Database.Database;
  vaultKey: Buffer;
  plaid: PlaidRuntime | null;
  backups: BackupJobDeps | null;
};

function registerAlertJobs({ db, vaultKey, plaid, backups }: AlertJobsOptions) {
  const vault = createVault(vaultKey);
  const profiles = createProfileService(db);
  const openDelivery = (profileId: string) =>
    createAlertDelivery(db, vault, profileId, {
      enqueue: (channelId, runAt) =>
        enqueueDelivery(getServerJobs(), profileId, channelId, runAt),
      onChannelGone: () => enqueueEvaluation(getServerJobs(), profileId),
    });
  const offsiteOn = Boolean(backups?.offsite && backups.target);
  const backupState = (): BackupState =>
    backups?.setup ? backups.setup().state : backups ? 'on' : 'off';
  const offsiteSkipped = () =>
    backups?.offsiteReport
      ? (backups.offsiteReport.skipped?.length ?? null)
      : 0;
  const deps = {
    openAlerts: (profileId: string) => createAlertStore(db, vault, profileId),
    fanOut: (profileId: string, surfaced: string[]) =>
      openDelivery(profileId).fanOut(
        createAlertStore(db, vault, profileId).occurrences(surfaced),
      ),
    readReports: (
      profileId: string,
      _signal: AbortSignal,
      evaluatedAt: number,
    ) => {
      // Phones need no Plaid either: one that stopped is always told.
      const reports: (SourceReport | EventReport)[] = [
        channelAttention(readAlertChannels(db, vault, profileId)),
        // Budgets are the app's to read; only their months end here.
        ...readEndedBudgetMonths(
          createAlertStore(db, vault, profileId),
          evaluatedAt,
        ),
      ];
      if (plaid) {
        // The same connection list and health Bank Sync shows.
        const items = plaid.service.list(profileId);
        const connections = plaidConnections(items, getServerJobs(), profileId);
        const financial = createFinancialStore(db, vault, profileId);
        reports.push(
          ...readProfileReports({
            financial,
            alerts: createAlertStore(db, vault, profileId),
            settings: createAlertSettings(db, vault, profileId, () =>
              financial.accounts(),
            ),
            connections,
            linkedAt: new Map(
              items.map(item => [
                connectionKey('plaid', item.id),
                item.createdAt,
              ]),
            ),
            evaluatedAt,
          }),
        );
      }
      // Backups are the server's, so only its owner is told (W8.2). Turned
      // off, the report watches the subject and raises nothing: an open
      // alert resolves (M2.1).
      if (profileId === profiles.serverOwnerProfileId()) {
        const jobs = getServerJobs();
        reports.push(
          backupAttention(
            backups && jobs
              ? jobs.status(BACKUP_OWNER, BACKUP_JOB, BACKUP_JOB_KEY)
              : null,
            Date.now(),
            offsiteOn && jobs
              ? jobs.status(OFFSITE_OWNER, OFFSITE_JOB, OFFSITE_JOB_KEY)
              : null,
            backupState(),
            offsiteOn ? offsiteSkipped() : 0,
          ),
          backupKeyChanged(
            readStoredBackupSettings(db).keyChangedAt,
            evaluatedAt,
          ),
        );
      }
      return reports;
    },
    watchedProfiles: () => {
      const watched = plaid
        ? plaid.store.connections().current.map(c => c.profileId)
        : [];
      // Always, so an alert from before backups were turned off resolves.
      const owner = profiles.serverOwnerProfileId();
      return owner ? [...watched, owner] : watched;
    },
    housekeeping: createAlertHousekeeping(db),
    resolveJobs: getServerJobs,
  };
  registerJob(evaluateJob(deps));
  registerJob(sweepJob(deps));
  registerJob(deliverJob({ openDelivery }));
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
  const { alertsOn } = registerBackgroundJobs(db, plaid, backups);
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
      const isOff = backups.setup?.().state === 'off';
      if (backups.offsite && backups.target && !isOff) enqueueOffsite(jobs);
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
  if (getMarketDataRuntime()) {
    try {
      reconcileMarketDataRefreshes(jobs, profilesWithTiingoKey(db));
    } catch {
      console.warn('Scheduling market-data refreshes failed');
    }
  }
  if (alertsOn) {
    try {
      scheduleSweep(jobs);
    } catch {
      console.warn('Scheduling the alerts sweep failed');
    }
  }
  return jobs;
}
