import type Database from 'better-sqlite3';

import { PermanentJobError, RetryableJobError } from '#jobs/errors';
import type { JobDefinition, JobOwner, Jobs } from '#jobs/models';

import type { BackupConfig } from './config';
import type { BackupTarget } from './local-target';
import { BackupError } from './models';
import type { ServerLayout } from './models';
import { backupProblem, backupProblemPhrase } from './problems';
import { backupsToKeep } from './retention';
import type { RetentionPolicy } from './retention';
import { createBackup } from './service';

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

/** Deletes the backups retention no longer keeps; never another file. */
export async function pruneBackups(
  target: BackupTarget,
  retention?: RetentionPolicy,
): Promise<{ removed: number; failed: number }> {
  const names = await target.list();
  const keep = backupsToKeep(names, retention);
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
      let name: string;
      try {
        if (!target) {
          throw new PermanentJobError({
            code: 'backup.no-directory',
            action: 'configuration',
            message: 'Set BACKUP_DIR to the folder backups go to.',
          });
        }
        try {
          ({ name } = await createBackup({
            accountDb: deps.accountDb(),
            layout: deps.layout,
            recipients: deps.config.recipients,
            target,
            appVersion: deps.appVersion,
            now: now(),
          }));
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
      // A failed prune leaves extra backups, never fewer: the backup itself
      // succeeded, so the run does too, and the next run prunes again.
      try {
        const { removed, failed } = await pruneBackups(target, deps.retention);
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
export function scheduleBackups(jobs: Jobs, config: BackupConfig) {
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
export function unscheduleBackups(jobs: Jobs) {
  for (const { id, owner } of jobs.listSchedules(BACKUP_JOB)) {
    jobs.unschedule(id, owner);
  }
}
