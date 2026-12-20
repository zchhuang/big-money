// The days markets are open, for comparing a price with the close before it
// (W5.1). Pure.

const DAY_MS = 86_400_000;
const SUNDAY = 0;
const MONDAY = 1;
const THURSDAY = 4;
const SATURDAY = 6;

function toDate(time: number) {
  return new Date(time).toISOString().slice(0, 10);
}
export function dayBefore(date: string) {
  return toDate(Date.parse(date) - DAY_MS);
}
export function dayAfter(date: string) {
  return toDate(Date.parse(date) + DAY_MS);
}
export function addDays(date: string, days: number) {
  return toDate(Date.parse(date) + days * DAY_MS);
}
function weekday(time: number) {
  return new Date(time).getUTCDay();
}
// The nth of a weekday in a month (1 is January).
function nth(n: number, day: number, year: number, month: number) {
  const first = Date.UTC(year, month - 1, 1);
  return first + (((day - weekday(first) + 7) % 7) + (n - 1) * 7) * DAY_MS;
}
function lastMonday(year: number, month: number) {
  const last = Date.UTC(year, month, 0);
  return last - ((weekday(last) - MONDAY + 7) % 7) * DAY_MS;
}
// Easter Sunday in the Gregorian calendar (the anonymous algorithm).
function easter(year: number) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d =
    (19 * a +
      b -
      Math.floor(b / 4) -
      Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) +
      15) %
    30;
  const e = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - d - (c % 4)) % 7;
  const f = d + e - 7 * Math.floor((a + 11 * d + 22 * e) / 451) + 114;
  return Date.UTC(year, Math.floor(f / 31) - 1, (f % 31) + 1);
}
// A holiday on a fixed date: the Friday before when it is a Saturday, the
// Monday after when it is a Sunday.
function observed(year: number, month: number, day: number) {
  const time = Date.UTC(year, month - 1, day);
  if (weekday(time) === SATURDAY) return time - DAY_MS;
  return weekday(time) === SUNDAY ? time + DAY_MS : time;
}

/**
 * Whether the New York Stock Exchange keeps a holiday on `date`
 * (YYYY-MM-DD), by its standing rules. A one-off closing, such as a day of
 * mourning, is not known here.
 */
export function isMarketHoliday(date: string): boolean {
  const year = Number(date.slice(0, 4));
  const newYear = Date.UTC(year, 0, 1);
  return [
    // On a Saturday it is not moved to the Friday: the old year's books
    // close that day.
    ...(weekday(newYear) === SATURDAY ? [] : [observed(year, 1, 1)]),
    nth(3, MONDAY, year, 1), // Martin Luther King Jr. Day
    nth(3, MONDAY, year, 2), // Washington's Birthday
    easter(year) - 2 * DAY_MS, // Good Friday
    lastMonday(year, 5), // Memorial Day
    ...(year >= 2022 ? [observed(year, 6, 19)] : []), // Juneteenth
    observed(year, 7, 4), // Independence Day
    nth(1, MONDAY, year, 9), // Labor Day
    nth(4, THURSDAY, year, 11), // Thanksgiving
    observed(year, 12, 25), // Christmas
  ].some(time => toDate(time) === date);
}

// Only the US calendar is known: a price in another currency counts every
// weekday as open.
function isOpen(date: string, currencyCode: string) {
  const day = weekday(Date.parse(date));
  if (day === SUNDAY || day === SATURDAY) return false;
  return currencyCode !== 'USD' || !isMarketHoliday(date);
}

/** The trading day before `date` for a price in this currency. */
export function previousTradingDay(date: string, currencyCode: string): string {
  let day = dayBefore(date);
  while (!isOpen(day, currencyCode)) day = dayBefore(day);
  return day;
}

/**
 * The trading day a price dated `date` is from: a price dated on a weekend
 * or a holiday is the last close, dated again.
 */
export function tradingDayOf(date: string, currencyCode: string): string {
  return isOpen(date, currencyCode)
    ? date
    : previousTradingDay(date, currencyCode);
}

/**
 * How many trading days a change from the close of `since` to a price on
 * `on` covers: 1 for the trading day after.
 */
export function tradingDaysBetween(
  since: string,
  on: string,
  currencyCode: string,
): number {
  let count = 0;
  for (let day = on; day > since; day = previousTradingDay(day, currencyCode)) {
    count++;
  }
  return count;
}

// The New York Stock Exchange opens at 9:30 in New York.
const OPENS_AT = '09:30';
const NEW_YORK = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/New_York',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function newYorkClock(time: string) {
  const parts = Object.fromEntries(
    NEW_YORK.formatToParts(new Date(time)).map(({ type, value }) => [
      type,
      value,
    ]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    clock: `${parts.hour}:${parts.minute}`,
  };
}

/**
 * The date in New York at `time` (an ISO time): the US market's day. A read
 * on a Friday evening in America is still Friday, though in UTC it is
 * Saturday.
 */
export function marketDate(time: string): string {
  return newYorkClock(time).date;
}

/**
 * The latest US trading day that had opened by `time` (an ISO time): a price
 * read then can be from no later day.
 */
export function sessionOpenedBy(time: string): string {
  const { date, clock } = newYorkClock(time);
  return isOpen(date, 'USD') && clock >= OPENS_AT
    ? date
    : previousTradingDay(date, 'USD');
}
