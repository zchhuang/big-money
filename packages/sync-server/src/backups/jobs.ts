import type Database from 'better-sqlite3';

import { PermanentJobError, RetryableJobError } from '#jobs/errors';
import type { JobDefinition, JobOwner, Jobs } from '#jobs/models';
import { log as logEvent } from '#logging/logger';

import type { BackupConfig } from './config';
import type { BackupTarget } from './local-target';
import { BackupError } from './models';
import type { ServerLayout } from './models';
import type { OffsiteReport } from './offsite';
import { backupProblem, backupProblemPhrase } from './problems';
import { backupsToKeep } from './retention';
import type { KeepOptions, RetentionPolicy } from './retention';
import type { OffsiteTarget } from './s3-target';
import { createBackup } from './service';
import type { BackupSetup } from './settings';

// Scheduled backups (W8.2 M2): one system job that writes a backup and then
// prunes old ones. Runs through the job framework, like every background task.

export const BACKUP_JOB = 'backups.run';
export const BACKUP_SCHEDULE_ID = 'backups.scheduled';
/** Shared by the schedule and on-demand runs, so they coalesce. */
export const BACKUP_JOB_KEY = 'backups:server';
export const BACKUP_OWNER: JobOwner = { kind: 'system' };

type EmptyPayload = Record<string, never>;

function parseEmpty(raw: unknown): EmptyPayload {
  if (
    typeof raw !== 'object' ||
    raw === null ||
    Array.isArray(raw) ||
    Object.keys(raw).length > 0
  ) {
    throw new Error('backups.run takes no payload');
  }
  return {};
}

export type BackupJobDeps = {
  accountDb: () => Database.Database;
  layout: ServerLayout;
  config: BackupConfig;
  /** Null when BACKUP_DIR is not set: every run then fails, and says so. */
  target: BackupTarget | null;
  appVersion: string;
  retention?: RetentionPolicy;
  now?: () => Date;
  log?: (message: string) => void;
  /** After each attempt's result is recorded: alerts check it (W10). */
  afterOutcome?: () => void;
  /** The off-site bucket, when BACKUP_S3_… is set (M3). */
  offsite?: OffsiteTarget | null;
  /** The backups the off-site copy could not upload (M3), when it is set. */
  offsiteReport?: OffsiteReport;
  /** After a backup is written: queues the off-site copy. */
  onWritten?: () => void;
  /**
   * The owner's current setup (M2.1), read at each run: the key the app
   * sent, and whether backups are on. Without it, `config` is all there is.
   */
  setup?: () => BackupSetup;
};

// What a backup error tells the owner. Our own messages only, never a path,
// a library's text or a key.
const CONFIGURATION_ERRORS = new Set(['no-recipients', 'invalid-recipient']);

function toJobError(error: unknown): Error {
  if (error instanceof BackupError) {
    return CONFIGURATION_ERRORS.has(error.code)
      ? new PermanentJobError({
          code: `backup.${error.code}`,
          action: 'configuration',
          message: 'Set BACKUP_RECIPIENTS to your backup public key (age1…).',
        })
      : new RetryableJobError({ code: `backup.${error.code}` });
  }
  const errno =
    error instanceof Error &&
    'code' in error &&
    typeof error.code === 'string' &&
    /^E[A-Z]+$/.test(error.code)
      ? error.code
      : null;
  return new RetryableJobError({
    code: errno ? `backup.${errno}` : 'backup.failed',
    message: errno
      ? `The backup could not be written (${errno}).`
      : 'The backup could not be written.',
  });
}

/**
 * The time zone the schedule runs in: `BACKUP_TIMEZONE`, or the server's own
 * (UTC in the Docker image).
 */
export function scheduleTimeZone(config: BackupConfig): string {
  return config.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/** Deletes the backups retention no longer keeps; never another file. */
export async function pruneBackups(
  target: BackupTarget,
  options: KeepOptions = {},
): Promise<{ removed: number; failed: number }> {
  const names = await target.list();
  const keep = backupsToKeep(names, options);
  let removed = 0;
  let failed = 0;
  for (const name of names) {
    if (keep.has(name)) continue;
    try {
      await target.remove(name);
      removed++;
    } catch {
      failed++;
    }
  }
  return { removed, failed };
}

export function backupJob(deps: BackupJobDeps): JobDefinition<EmptyPayload> {
  const now = deps.now ?? (() => new Date());
  const log = deps.log ?? ((message: string) => console.log(message));
  return {
    type: BACKUP_JOB,
    parsePayload: parseEmpty,
    // A large server can take a while; a run past this is abandoned and
    // retried, with its staging removed by the next run.
    timeoutMs: 30 * 60_000,
    maxAttempts: 3,
    backoff: { baseMs: 5 * 60_000, maxMs: 30 * 60_000 },
    ...(deps.afterOutcome ? { afterOutcome: deps.afterOutcome } : {}),
    async run({ owner }) {
      if (owner.kind !== 'system') {
        throw new PermanentJobError({
          code: 'OWNER_INVALID',
          action: 'configuration',
        });
      }
      const target = deps.target;
      const setup = deps.setup?.();
      // Changing the setup unschedules the job, so this is only a run that
      // was already queued when the owner turned backups off.
      if (setup && setup.state !== 'on') {
        log(
          setup.state === 'off'
            ? 'Backups are off; nothing was backed up.'
            : 'Backups are not set up (no backup key); nothing was backed up.',
        );
        return;
      }
      let name: string;
      const start = performance.now();
      log(
        `Backup starting (schedule ${deps.config.schedule}, time zone ${scheduleTimeZone(deps.config)})`,
      );
      try {
        if (!target) {
          throw new PermanentJobError({
            code: 'backup.no-directory',
            action: 'configuration',
            message: 'Set BACKUP_DIR to the folder backups go to.',
          });
        }
        // A run that stopped mid-write leaves a hidden partial file.
        try {
          await target.removeStalePartials(now());
        } catch {
          console.warn('Removing old partial backup files failed');
        }
        try {
          const written = await createBackup({
            accountDb: deps.accountDb(),
            layout: deps.layout,
            recipients: setup?.config.recipients ?? deps.config.recipients,
            target,
            appVersion: deps.appVersion,
            now: now(),
          });
          name = written.name;
          logEvent.info('backup.written', {
            when: 'scheduled',
            bytes: written.size,
            ms: Math.round(performance.now() - start),
          });
        } catch (error) {
          throw toJobError(error);
        }
      } catch (error) {
        // Every failed run says so here, alerts or not: without Plaid there
        // is no alert, and this line and `/health` are what the owner has.
        const code =
          error instanceof PermanentJobError ||
          error instanceof RetryableJobError
            ? error.code
            : null;
        const next =
          error instanceof PermanentJobError
            ? 'Fix the setting and restart the server.'
            : 'It will be tried again.';
        log(
          `Backup failed (${code ?? 'backup.failed'}): ${backupProblemPhrase(backupProblem(code))} ${next}`,
        );
        throw error;
      }
      log(`Backup written: ${name}`);
      // The off-site copy is a job of its own, so a slow bucket never holds
      // this one; it also prunes the bucket.
      deps.onWritten?.();
      // A failed prune leaves extra backups, never fewer: the backup itself
      // succeeded, so the run does too, and the next run prunes again.
      try {
        const { removed, failed } = await pruneBackups(target, {
          ...(deps.retention ? { policy: deps.retention } : {}),
          now: now(),
          justWritten: name,
        });
        logEvent[failed ? 'warn' : 'info']('backup.pruned', {
          removed,
          failed,
        });
        if (removed) log(`Removed ${removed} old backups`);
        if (failed) console.warn(`Removing ${failed} old backups failed`);
      } catch {
        console.warn('Listing backups to prune failed');
      }
    },
  };
}

/**
 * Schedules backups, or updates the schedule. With no backup ever made, one
 * also runs now, so the owner sees the setup work without waiting a day.
 */
export function scheduleBackups(
  jobs: Jobs,
  config: BackupConfig,
  log: (message: string) => void = message => console.log(message),
) {
  log(
    `Backups scheduled: ${config.schedule} in time zone ${scheduleTimeZone(config)}`,
  );
  jobs.schedule({
    id: BACKUP_SCHEDULE_ID,
    type: BACKUP_JOB,
    owner: BACKUP_OWNER,
    payload: {},
    key: BACKUP_JOB_KEY,
    cron: config.schedule,
    ...(config.timezone ? { timezone: config.timezone } : {}),
  });
  // Joins a run already queued or running, so a restart adds none.
  const status = jobs.status(BACKUP_OWNER, BACKUP_JOB, BACKUP_JOB_KEY);
  if (!status.lastSuccessAt) {
    jobs.enqueue(BACKUP_JOB, {
      owner: BACKUP_OWNER,
      payload: {},
      key: BACKUP_JOB_KEY,
    });
  }
}

/** Removes the schedule when backups are no longer configured. */
/**
 * Matches the schedule to the owner's setup (M2.1): scheduled while backups
 * are on and have a key, removed otherwise. Run at start and after every
 * change in the app, so neither needs a restart.
 */
export function reconcileBackups(
  jobs: Jobs,
  setup: BackupSetup,
  log: (message: string) => void = console.log,
) {
  if (setup.state === 'on') {
    scheduleBackups(jobs, setup.config, log);
    return;
  }
  unscheduleBackups(jobs);
  log(
    setup.state === 'off'
      ? `Backups are off (${setup.offBy === 'env' ? 'BACKUP=off' : 'turned off in the app'}).`
      : 'Backups are not set up: the server owner saves a backup key in Settings.',
  );
}

export function unscheduleBackups(jobs: Jobs) {
  for (const { id, owner } of jobs.listSchedules(BACKUP_JOB)) {
    jobs.unschedule(id, owner);
  }
}
