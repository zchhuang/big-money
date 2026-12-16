import { RSchedule } from '#server/util/rschedule';
import * as monthUtils from '#shared/months';
import {
  getDateWithSkippedWeekend,
  getNextDateAfter,
  recurConfigToRSchedule,
} from '#shared/schedules';
import type { RecurConfig } from '#types/models';

export type ScheduleDatesOptions = {
  start: string;
  end?: string;
  count?: number;
};

/**
 * Expands a schedule date (a single date or a recurrence) into the dates it
 * falls on, as `YYYY-MM-DD` strings in ascending order.
 *
 * The result is what `getNextDateAfter`, the step the app advances a schedule
 * with, gives one date at a time, so it matches what the app shows: every
 * recurrence setting is honoured, the window applies to the dates after the
 * weekend move, and a date that several occurrences move onto (a daily
 * schedule's Saturday and Sunday both landing on Monday) is listed once.
 *
 * At least one of `end`, `count`, or an ending recurrence must bound the
 * result; an unbounded request throws.
 */
export function getScheduleDates(
  date: RecurConfig | string,
  { start, end, count }: ScheduleDatesOptions,
): string[] {
  if (count === 0) {
    return [];
  }

  if (typeof date === 'string') {
    return isWithin(date, start, end) ? [date] : [];
  }

  const isOpenEnded = date.endMode == null || date.endMode === 'never';
  if (end == null && count == null && isOpenEnded) {
    throw new Error(
      'An open-ended recurrence needs an `end` date or a `count` to be expanded',
    );
  }

  if (date.skipWeekend && date.weekendSolveMode == null) {
    throw new Error('`weekendSolveMode` is required when `skipWeekend` is set');
  }

  if (end != null && count == null) {
    return expandWindow(date, start, end);
  }

  const dateCond = { op: 'is', field: 'date', value: date };
  const dates: string[] = [];

  let next = getNextDateAfter(dateCond, monthUtils.subDays(start, 1));
  while (next != null && (end == null || next <= end)) {
    dates.push(next);
    if (count != null && dates.length >= count) {
      break;
    }
    next = getNextDateAfter(dateCond, next);
  }

  return dates;
}

/** Far enough to see a weekend date that moves into the window. */
const WEEKEND_MOVE_DAYS = 3;

/** Every date from `start` to `end`, reading the recurrence once. */
function expandWindow(date: RecurConfig, start: string, end: string) {
  if (end < start) {
    return [];
  }
  const { skipWeekend, weekendSolveMode } = date;
  const days = new RSchedule({ rrules: recurConfigToRSchedule(date) })
    .occurrences({
      start: monthUtils.parseDate(monthUtils.subDays(start, WEEKEND_MOVE_DAYS)),
      end: monthUtils.parseDate(monthUtils.addDays(end, WEEKEND_MOVE_DAYS + 1)),
    })
    .toArray()
    .map(occurrence =>
      monthUtils.dayFromDate(
        skipWeekend && weekendSolveMode
          ? getDateWithSkippedWeekend(occurrence.date, weekendSolveMode)
          : occurrence.date,
      ),
    );
  return [...new Set(days)].filter(day => isWithin(day, start, end)).sort();
}

function isWithin(day: string, start: string, end: string | undefined) {
  return day >= start && (end == null || day <= end);
}
