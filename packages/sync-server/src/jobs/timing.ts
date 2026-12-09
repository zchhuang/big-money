// When a schedule runs next. Pure: no storage, no timers.
import { Cron } from 'croner';

export type ScheduleTiming =
  | { everyMs: number; cron: null; timezone: null }
  | { everyMs: null; cron: string; timezone: string | null };

const MIN_INTERVAL_MS = 1_000;

function nextCron(cron: string, timezone: string | null, after: number) {
  // Without a callback, croner only evaluates the pattern; it starts no timer.
  const next = new Cron(cron, timezone ? { timezone } : {}).nextRun(
    new Date(after),
  );
  return next ? next.getTime() : null;
}

/** Validates a schedule's timing: an interval or a cron expression, not both. */
export function parseTiming(input: {
  everyMs?: number;
  cron?: string;
  timezone?: string;
}): ScheduleTiming {
  if ((input.everyMs === undefined) === (input.cron === undefined)) {
    throw new Error('A schedule needs either everyMs or cron');
  }
  if (input.everyMs !== undefined) {
    if (
      !Number.isSafeInteger(input.everyMs) ||
      input.everyMs < MIN_INTERVAL_MS
    ) {
      throw new Error('Job schedules run at most once a second');
    }
    return { everyMs: input.everyMs, cron: null, timezone: null };
  }
  const cron = String(input.cron).trim();
  const timezone = input.timezone ?? null;
  let next: number | null;
  try {
    next = nextCron(cron, timezone, Date.now());
  } catch {
    throw new Error('Invalid cron expression or timezone');
  }
  if (next === null) throw new Error('The cron expression never runs');
  return { everyMs: null, cron, timezone };
}

/**
 * The next run strictly after `now`. An interval keeps its rhythm from the
 * previous due time unless whole intervals were missed; then it restarts from
 * now, so downtime produces one catch-up run, not a burst. Null means the
 * cron expression has no future run.
 */
export function nextRunAfter(
  timing: ScheduleTiming,
  now: number,
  previousDueAt: number | null,
): number | null {
  if (timing.everyMs !== null) {
    if (previousDueAt !== null && previousDueAt + timing.everyMs > now) {
      return previousDueAt + timing.everyMs;
    }
    return now + timing.everyMs;
  }
  return nextCron(timing.cron, timing.timezone, now);
}
