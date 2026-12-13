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
  jobs: Jobs,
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

export function backupHealth(jobs: Jobs, now = Date.now()): BackupHealth {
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

/** What /health says of backups (M2.1): their state first, fixed text only. */
export type BackupStatusHealth =
  | { state: 'off' | 'no-key'; note: string }
  | (BackupHealth & {
      state: 'on';
      offsite?: OffsiteHealth;
      /** Only in the data folder's own disk: no BACKUP_DIR, no bucket. */
      sameDiskOnly: boolean;
      note?: string;
    });

export const BACKUP_NOTES = {
  off: 'Backups are off.',
  'no-key':
    'Backups are not set up: the server owner saves a backup key in Settings.',
  sameDisk:
    "Backups are on this server's own disk only. They cover a damaged database or a bad upgrade, not losing the disk: add an external disk (BACKUP_DIR) or an off-site bucket.",
} as const;

export function backupStatusHealth(
  setup: BackupSetup | null,
  jobs: Jobs | null,
  /** The off-site copy's report when BACKUP_S3_… is set, else null. */
  offsite: OffsiteReport | null,
  now = Date.now(),
): BackupStatusHealth {
  if (!setup || setup.state === 'off') {
    return { state: 'off', note: BACKUP_NOTES.off };
  }
  if (setup.state === 'no-key') {
    return { state: 'no-key', note: BACKUP_NOTES['no-key'] };
  }
  const sameDiskOnly = setup.defaultFolder && !offsite;
  return {
    state: 'on',
    ...(jobs
      ? backupHealth(jobs, now)
      : {
          lastSuccessAt: null,
          lastFailureAt: null,
          failing: false,
          stale: true,
        }),
    ...(offsite && jobs ? { offsite: offsiteHealth(jobs, offsite) } : {}),
    sameDiskOnly,
    ...(sameDiskOnly ? { note: BACKUP_NOTES.sameDisk } : {}),
  };
}
