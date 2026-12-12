// The span of dates Plaid's investment activity reads cover, and which dates
// the refresh reads next. Pure date arithmetic on calendar dates (UTC).
import { isCalendarDate } from '#financial/validation';

import type { ActivityWindow } from './models';

const DAY_MS = 86_400_000;
// The refresh re-reads the last month, and Plaid keeps two years.
const TRAILING_DAYS = 30;
const HISTORY_DAYS = 730;
// "Once a day", with slack for a refresh that runs a little early.
const REREAD_AFTER_MS = 20 * 60 * 60_000;

function shift(date: string, days: number) {
  return new Date(Date.parse(date) + days * DAY_MS).toISOString().slice(0, 10);
}
function earlier(a: string, b: string) {
  return a < b ? a : b;
}
function later(a: string, b: string) {
  return a > b ? a : b;
}

export function isActivityWindow(value: unknown): value is ActivityWindow {
  if (typeof value !== 'object' || value === null) return false;
  const { from, to, readAt } = value as Record<string, unknown>;
  return (
    isCalendarDate(from) &&
    isCalendarDate(to) &&
    from <= to &&
    typeof readAt === 'string' &&
    !Number.isNaN(Date.parse(readAt))
  );
}

/**
 * The covered span after a read of `from`..`to`: joined with the stored span
 * when the two overlap or touch, otherwise the read alone (the dates between
 * them were never read, so the span cannot include them).
 */
export function coveredAfterRead(
  stored: ActivityWindow | null,
  read: { from: string; to: string },
  readAt: string,
): ActivityWindow {
  const joins =
    stored !== null &&
    read.from <= shift(stored.to, 1) &&
    stored.from <= shift(read.to, 1);
  return joins
    ? {
        from: earlier(stored.from, read.from),
        to: later(stored.to, read.to),
        readAt,
      }
    : { ...read, readAt };
}

/**
 * The read a refresh makes now, or null when the last one was within a day.
 * It runs to today from a month back, or from where the covered span ends if
 * that is earlier, so the span stays one window; never past Plaid's history.
 */
export function trailingRead(stored: ActivityWindow | null, now: Date) {
  if (stored && now.getTime() - Date.parse(stored.readAt) < REREAD_AFTER_MS) {
    return null;
  }
  const today = now.toISOString().slice(0, 10);
  const trailing = shift(today, -TRAILING_DAYS);
  const from = stored ? earlier(trailing, stored.to) : trailing;
  return { from: later(from, shift(today, -HISTORY_DAYS)), to: today };
}
