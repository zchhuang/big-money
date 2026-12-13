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

/** The minute of the day at `at` in `timeZone` (the server's when null). */
function localMinute(at: number, timeZone: string | null) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: timeZone ?? undefined,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(at));
  const value = (type: string) =>
    Number(parts.find(part => part.type === type)?.value ?? 0);
  return value('hour') * 60 + value('minute');
}

/**
 * When a push due at `now` may be sent: `now`, or the end of the quiet
 * hours it falls in. A window may cross midnight (22:00 to 07:00). Counted
 * in minutes of the local clock, so on a daylight-saving night the end can
 * be an hour off.
 */
export function sendableAt(
  now: number,
  quiet: QuietHours,
  timeZone: string | null,
): number {
  if (!quiet || quiet.start === quiet.end) return now;
  const start = minutes(quiet.start);
  const end = minutes(quiet.end);
  const minute = localMinute(now, timeZone);
  const inside =
    start < end
      ? minute >= start && minute < end
      : minute >= start || minute < end;
  if (!inside) return now;
  const wait = (end - minute + 1440) % 1440;
  return now - (now % 60_000) + wait * 60_000;
}
