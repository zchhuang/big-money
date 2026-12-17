// Quiet hours (W10 M3): a push due inside a person's quiet hours waits until
// they end. Nothing breaks through, urgent alerts included (plans/alerts.md
// open question 4, as the owner answered it).

/** `HH:MM` to `HH:MM` in the person's timezone; null is none. */
export type QuietHours = { start: string; end: string } | null;

export const DEFAULT_QUIET_HOURS: QuietHours = { start: '22:00', end: '07:00' };

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isQuietTime(value: string) {
  return TIME.test(value);
}

function minutes(time: string) {
  const [hours, mins] = time.split(':').map(Number);
  return hours * 60 + mins;
}

type WallClock = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

/** The wall clock at `at` in `timeZone` (the server's when null). */
function wallClock(at: number, timeZone: string | null): WallClock {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: timeZone ?? undefined,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(at));
  const value = (type: string) =>
    Number(parts.find(part => part.type === type)?.value ?? 0);
  return {
    year: value('year'),
    month: value('month'),
    day: value('day'),
    hour: value('hour'),
    minute: value('minute'),
    second: value('second'),
  };
}

/** The calendar day at `at` in `timeZone`, as YYYY-MM-DD. */
export function localDay(at: number, timeZone: string | null) {
  const { year, month, day } = wallClock(at, timeZone);
  return new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10);
}

/** How far `timeZone` is ahead of UTC at `at`, in ms. */
function offsetAt(at: number, timeZone: string | null) {
  const clock = wallClock(at, timeZone);
  const asUtc = Date.UTC(
    clock.year,
    clock.month - 1,
    clock.day,
    clock.hour,
    clock.minute,
    clock.second,
  );
  return asUtc - (at - (((at % 1000) + 1000) % 1000));
}

/**
 * The instant the wall clock in `timeZone` shows this date and time. In a
 * daylight-saving gap (a time that does not exist) it is the moment just
 * after the jump.
 */
function instantOf(
  date: { year: number; month: number; day: number },
  minuteOfDay: number,
  timeZone: string | null,
) {
  const naive = Date.UTC(
    date.year,
    date.month - 1,
    date.day,
    Math.floor(minuteOfDay / 60),
    minuteOfDay % 60,
  );
  let guess = naive - offsetAt(naive, timeZone);
  // Once more with the offset at the guess, in case a change lies between.
  guess = naive - offsetAt(guess, timeZone);
  return guess;
}

/**
 * When a push due at `now` may be sent: `now`, or the end of the quiet
 * hours it falls in. A window may cross midnight (22:00 to 07:00). The end
 * is found on the wall clock of `timeZone`, so a daylight-saving change
 * during the night still ends it at 07:00 local.
 */
export function sendableAt(
  now: number,
  quiet: QuietHours,
  timeZone: string | null,
): number {
  if (!quiet || quiet.start === quiet.end) return now;
  const start = minutes(quiet.start);
  const end = minutes(quiet.end);
  const clock = wallClock(now, timeZone);
  const minute = clock.hour * 60 + clock.minute;
  const inside =
    start < end
      ? minute >= start && minute < end
      : minute >= start || minute < end;
  if (!inside) return now;
  // Today's end if it is still ahead on the clock, otherwise tomorrow's.
  const ahead = minute < end ? 0 : 1;
  const day = new Date(
    Date.UTC(clock.year, clock.month - 1, clock.day + ahead),
  );
  return instantOf(
    {
      year: day.getUTCFullYear(),
      month: day.getUTCMonth() + 1,
      day: day.getUTCDate(),
    },
    end,
    timeZone,
  );
}
