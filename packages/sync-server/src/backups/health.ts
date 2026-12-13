import type { Jobs } from '#jobs/models';

import { BACKUP_JOB, BACKUP_JOB_KEY, BACKUP_OWNER } from './jobs';
import { OFFSITE_JOB, OFFSITE_JOB_KEY, OFFSITE_OWNER } from './offsite';
import type { OffsiteReport } from './offsite';
import type { BackupSetup } from './settings';

/** No successful backup for this long is a problem: `/health` and alerts. */
export const BACKUP_STALE_AFTER_MS = 48 * 60 * 60 * 1000;

/** For the unauthenticated `/health`: times and flags only, never a path. */
export type BackupHealth = {
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
  /** The most recent attempt failed (a retry may still be pending). */
  failing: boolean;
  /** No successful backup in the last 48 hours. */
  stale: boolean;
};

/** The off-site copy (M3), when configured: times and a flag only. */
export type OffsiteHealth = {
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
  failing: boolean;
  /**
   * Backups the last run could not upload (too large, damaged, …); null
   * until the first run since the server started.
   */
  skipped: number | null;
};

export function offsiteHealth(
  jobs: Pick<Jobs, 'status'>,
  report: OffsiteReport = { skipped: null },
): OffsiteHealth {
  const status = jobs.status(OFFSITE_OWNER, OFFSITE_JOB, OFFSITE_JOB_KEY);
  const lastSuccess = status.lastSuccessAt
    ? Date.parse(status.lastSuccessAt)
    : null;
  const lastFailure = status.lastFailureAt
    ? Date.parse(status.lastFailureAt)
    : null;
  return {
    lastSuccessAt: status.lastSuccessAt,
    lastFailureAt: status.lastFailureAt,
    failing:
      lastFailure !== null &&
      (lastSuccess === null || lastFailure > lastSuccess),
    skipped: report.skipped?.length ?? null,
  };
}

export function backupHealth(
  jobs: Pick<Jobs, 'status'>,
  now = Date.now(),
): BackupHealth {
  const status = jobs.status(BACKUP_OWNER, BACKUP_JOB, BACKUP_JOB_KEY);
  const lastSuccess = status.lastSuccessAt
    ? Date.parse(status.lastSuccessAt)
    : null;
  const lastFailure = status.lastFailureAt
    ? Date.parse(status.lastFailureAt)
    : null;
  return {
    lastSuccessAt: status.lastSuccessAt,
    lastFailureAt: status.lastFailureAt,
    failing:
      lastFailure !== null &&
      (lastSuccess === null || lastFailure > lastSuccess),
    stale: lastSuccess === null || now - lastSuccess > BACKUP_STALE_AFTER_MS,
  };
}

/**
 * What the unauthenticated /health says of backups (M2.1): `ok` or
 * `attention`, with the times and flags it has always shown. Why they need
 * attention (no key yet, same disk only) is for the owner, in Settings and
 * the alert; turned off, backups are left out entirely.
 */
export type BackupStatusHealth =
  | { status: 'attention' }
  | (BackupHealth & {
      status: 'ok' | 'attention';
      offsite?: OffsiteHealth;
    });

export function backupStatusHealth(
  setup: BackupSetup | null,
  jobs: Pick<Jobs, 'status'> | null,
  /** The off-site copy's report when BACKUP_S3_… is set, else null. */
  offsite: OffsiteReport | null,
  now = Date.now(),
): BackupStatusHealth | null {
  if (!setup || setup.state === 'off') return null;
  if (setup.state === 'no-key') return { status: 'attention' };
  const local = jobs
    ? backupHealth(jobs, now)
    : {
        lastSuccessAt: null,
        lastFailureAt: null,
        failing: false,
        stale: true,
      };
  const copy = offsite && jobs ? offsiteHealth(jobs, offsite) : null;
  const attention =
    local.failing ||
    local.stale ||
    Boolean(copy && (copy.failing || (copy.skipped ?? 0) > 0));
  return {
    status: attention ? 'attention' : 'ok',
    ...local,
    ...(copy ? { offsite: copy } : {}),
  };
}
