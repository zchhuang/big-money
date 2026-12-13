import type { AlertDraft, SourceReport } from '#alerts/models';
// `backup.attention`: the server's scheduled backups need its owner. Pure:
// it reads the backup job's status, the same one `/health` reports.
import { BACKUP_STALE_AFTER_MS } from '#backups/health';
import { backupProblem } from '#backups/problems';
import type { JobStatus } from '#jobs/models';

/** One server, one subject. */
export const BACKUP_ALERT_KEY = 'backup:server';

/**
 * - The latest run failed for good (`failed` or `dead`): an `action` alert.
 * - Otherwise, the off-site copy (M3) failed for good: an `action` alert
 *   with the `offsite` problem; the local backups are fine.
 * - Otherwise, the last off-site run could not upload some backups (too
 *   large, damaged): an `action` alert with the `offsite-skipped` problem
 *   and how many.
 * - Otherwise, no successful backup in 48 hours: a `warning`.
 * - A run queued or running (the first one, or a retry after a failure):
 *   not judged yet, so an open alert stays as it is until the run ends.
 * - Otherwise: nothing; an open alert resolves.
 * With backups not configured (`status` null) there is no subject, and an
 * alert left from when they were is deleted.
 */
export function backupAttention(
  status: JobStatus | null,
  now: number,
  offsite: JobStatus | null = null,
  /** Null until the first off-site run since start: not judged yet. */
  offsiteSkipped: number | null = 0,
): SourceReport<'backup.attention'> {
  const report: SourceReport<'backup.attention'> = {
    type: 'backup.attention',
    subjects: [],
    raised: [],
    unknown: [],
  };
  if (!status) return report;
  report.subjects.push(BACKUP_ALERT_KEY);
  if (status.state === 'queued' || status.state === 'running') {
    report.unknown.push(BACKUP_ALERT_KEY);
    return report;
  }
  const failed = status.state === 'failed' || status.state === 'dead';
  const stale =
    !status.lastSuccessAt ||
    now - Date.parse(status.lastSuccessAt) > BACKUP_STALE_AFTER_MS;
  // A copy still being tried leaves the alert as it is, like a backup run.
  const offsitePending =
    offsite?.state === 'queued' || offsite?.state === 'running';
  const offsiteFailed =
    offsite?.state === 'failed' || offsite?.state === 'dead';
  if (!failed && !stale && offsitePending) {
    report.unknown.push(BACKUP_ALERT_KEY);
    return report;
  }
  if (!failed && !stale && offsiteFailed) {
    report.raised.push({
      type: 'backup.attention',
      dedupeKey: BACKUP_ALERT_KEY,
      severity: 'action',
      variant: 'action:failed',
      payload: {
        reason: 'failed',
        lastSuccessAt: status.lastSuccessAt,
        lastFailureAt: offsite.lastFailureAt,
        code: backupProblem(offsite.lastError?.code ?? null),
      },
    });
    return report;
  }
  // Not counted yet since the server started: leave the alert as it is.
  if (!failed && !stale && offsiteSkipped === null) {
    report.unknown.push(BACKUP_ALERT_KEY);
    return report;
  }
  if (!failed && !stale && offsiteSkipped) {
    report.raised.push({
      type: 'backup.attention',
      dedupeKey: BACKUP_ALERT_KEY,
      severity: 'action',
      variant: 'action:offsite-skipped',
      payload: {
        reason: 'failed',
        lastSuccessAt: status.lastSuccessAt,
        lastFailureAt: null,
        code: 'offsite-skipped',
        skipped: offsiteSkipped,
      },
    });
    return report;
  }
  if (!failed && !stale) return report;
  const draft: AlertDraft<'backup.attention'> = {
    type: 'backup.attention',
    dedupeKey: BACKUP_ALERT_KEY,
    severity: failed ? 'action' : 'warning',
    variant: failed ? 'action:failed' : 'warning:stale',
    payload: {
      reason: failed ? 'failed' : 'stale',
      lastSuccessAt: status.lastSuccessAt,
      lastFailureAt: status.lastFailureAt,
      code: failed ? backupProblem(status.lastError?.code ?? null) : null,
    },
  };
  report.raised.push(draft);
  return report;
}
