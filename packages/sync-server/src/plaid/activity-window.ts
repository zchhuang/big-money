// The span of dates Plaid's investment activity reads cover, and which dates
// the refresh reads next. Pure date arithmetic on calendar dates (UTC).
import { isCalendarDate } from '#financial/validation';

import type { ActivityWindow } from './models';

const DAY_MS = 86_400_000;
// The refresh re-reads the last month, and Plaid keeps two years.
const TRAILING_DAYS = 30;
const HISTORY_DAYS = 730;
// A history load reads this many days at a time, newest first, so each
// chunk is committed and a retry resumes where the last one stopped.
const BACKFILL_DAYS = 180;
// A record Plaid re-dates by a day or two can fall just before a read's
// start; absence that close to the start is not taken as removal.
const REMOVAL_MARGIN_DAYS = 2;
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
 * The read a refresh makes now, or null when the last one was within a day
 * and the holdings have not changed since.
 * It runs to today from a month back, or from where the covered span ends if
 * that is earlier, so the span stays one window; never past Plaid's history.
 */
export function trailingRead(stored: ActivityWindow | null, now: Date) {
  if (
    stored &&
    !stored.isBehindHoldings &&
    now.getTime() - Date.parse(stored.readAt) < REREAD_AFTER_MS
  ) {
    return null;
  }
  const today = calendarToday(now);
  const trailing = shift(today, -TRAILING_DAYS);
  const from = stored ? earlier(trailing, stored.to) : trailing;
  return { from: later(from, shift(today, -HISTORY_DAYS)), to: today };
}

export function calendarToday(now: Date) {
  return now.toISOString().slice(0, 10);
}

/**
 * The dates within a read where a stored record Plaid did not return counts
 * as removed, or null for none. Only recent dates: the trailing month, past
 * a margin inside the read's start. Older history can age out of what an
 * institution serves, and absence there says nothing about removal.
 */
export function removalRange(read: { from: string; to: string }, now: Date) {
  const today = calendarToday(now);
  const from = shift(
    later(read.from, shift(today, -TRAILING_DAYS)),
    REMOVAL_MARGIN_DAYS,
  );
  const to = earlier(read.to, today);
  return from <= to ? { from, to } : null;
}

/** The earliest date of activity worth reading: Plaid keeps two years. */
export function historyTarget(now: Date) {
  return shift(calendarToday(now), -HISTORY_DAYS);
}

/**
 * The next chunk a history load reads: the days just before the covered
 * span (or up to today when nothing is covered), newest first, never before
 * Plaid's two years. Null once the covered span reaches back that far.
 */
export function backfillRead(stored: ActivityWindow | null, now: Date) {
  const target = historyTarget(now);
  const to = stored ? shift(stored.from, -1) : calendarToday(now);
  if (to < target) return null;
  return { from: later(target, shift(to, -(BACKFILL_DAYS - 1))), to };
}
