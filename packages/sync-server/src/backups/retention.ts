import { BACKUP_NAME_PATTERN } from './models';

// Which backups to keep: grandfather-father-son. Pure: names in, names out.
//
// For each period, the newest backup of each of the most recent N periods
// that have a backup is kept, as restic's --keep-daily does. Counting periods
// that have a backup, not calendar periods back from today, means a server
// that was off for a month still keeps its last backups instead of pruning
// everything. Periods are in UTC, like the names.
//
// Outside those periods:
// - Backups made before an upgrade's migrations (`-pre-upgrade-` names): the
//   newest 3 are kept, whatever their day, so a later backup the same day
//   never replaces the last one before an upgrade.
// - A name dated in the future (a clock that was wrong) takes no period's
//   slot, and is never deleted automatically either.
// - The backup just written, whatever its name says.

export type RetentionPolicy = {
  daily: number;
  weekly: number;
  monthly: number;
};

export const DEFAULT_RETENTION: RetentionPolicy = {
  daily: 7,
  weekly: 4,
  monthly: 12,
};

/** Pre-upgrade backups kept, newest first, outside the periods. */
export const PRE_UPGRADE_KEPT = 3;

/** How far past now a name may be dated before it counts as the future. */
export const FUTURE_MARGIN_MS = 24 * 60 * 60 * 1000;

export type KeepOptions = {
  policy?: RetentionPolicy;
  /** Names dated after this plus the margin are kept, outside the periods. */
  now?: Date;
  /** Always kept: the backup just written. */
  justWritten?: string;
};

export function isPreUpgradeBackup(name: string): boolean {
  return !!BACKUP_NAME_PATTERN.exec(name)?.[2];
}

/** The time in a backup's name, or null for a name that is not ours. */
export function backupTime(name: string): Date | null {
  const match = BACKUP_NAME_PATTERN.exec(name);
  if (!match) return null;
  const stamp = match[1];
  const iso =
    `${stamp.slice(0, 4)}-${stamp.slice(4, 6)}-${stamp.slice(6, 8)}` +
    `T${stamp.slice(9, 11)}:${stamp.slice(11, 13)}:${stamp.slice(13, 15)}` +
    `.${stamp.length > 16 ? stamp.slice(15, 18) : '000'}Z`;
  const time = new Date(iso);
  return Number.isNaN(time.getTime()) ? null : time;
}

function day(time: Date): string {
  return time.toISOString().slice(0, 10);
}

function month(time: Date): string {
  return time.toISOString().slice(0, 7);
}

// ISO 8601 week: weeks start on Monday, and week 1 holds the year's first
// Thursday. The week's Thursday names its year.
function isoWeek(time: Date): string {
  const thursday = new Date(
    Date.UTC(time.getUTCFullYear(), time.getUTCMonth(), time.getUTCDate()),
  );
  thursday.setUTCDate(thursday.getUTCDate() + 3 - ((time.getUTCDay() + 6) % 7));
  const year = thursday.getUTCFullYear();
  const week =
    Math.floor(
      (thursday.getTime() - Date.UTC(year, 0, 1)) / (7 * 24 * 60 * 60 * 1000),
    ) + 1;
  return `${year}-W${String(week).padStart(2, '0')}`;
}

/**
 * The backups to keep among `names`. Names that are not backups are never in
 * the result, and are never the caller's to delete either.
 */
export function backupsToKeep(
  names: readonly string[],
  {
    policy = DEFAULT_RETENTION,
    now = new Date(),
    justWritten,
  }: KeepOptions = {},
): Set<string> {
  const backups = names
    .map(name => ({ name, time: backupTime(name) }))
    .filter((backup): backup is { name: string; time: Date } => !!backup.time)
    .sort((a, b) => b.time.getTime() - a.time.getTime());

  const keep = new Set<string>();
  if (justWritten && backups.some(({ name }) => name === justWritten)) {
    keep.add(justWritten);
  }
  const future = now.getTime() + FUTURE_MARGIN_MS;
  for (const { name, time } of backups) {
    if (time.getTime() > future) keep.add(name);
  }
  const current = backups.filter(({ time }) => time.getTime() <= future);
  for (const { name } of current
    .filter(({ name }) => isPreUpgradeBackup(name))
    .slice(0, PRE_UPGRADE_KEPT)) {
    keep.add(name);
  }

  const newestFirst = current.filter(({ name }) => !isPreUpgradeBackup(name));
  for (const [count, period] of [
    [policy.daily, day],
    [policy.weekly, isoWeek],
    [policy.monthly, month],
  ] as const) {
    const seen = new Set<string>();
    for (const { name, time } of newestFirst) {
      if (seen.size >= count) break;
      const bucket = period(time);
      if (seen.has(bucket)) continue;
      seen.add(bucket);
      keep.add(name);
    }
  }
  return keep;
}
