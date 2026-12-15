import * as monthUtils from '@actual-app/core/shared/months';

/** 0 for Sunday to 6 for Saturday. */
function getWeekday(date: string) {
  return Number(monthUtils.format(date, 'i')) % 7;
}

/** The month in whole weeks; null before its first day and after its last. */
export function getCalendarWeeks(
  month: string,
  firstDayOfWeek: number,
): Array<Array<string | null>> {
  const first = monthUtils.firstDayOfMonth(month);
  const last = monthUtils.lastDayOfMonth(month);
  const lead = (getWeekday(first) - firstDayOfWeek + 7) % 7;
  const days: Array<string | null> = [
    ...Array<null>(lead).fill(null),
    ...monthUtils.dayRangeInclusive(first, last),
  ];
  const weekCount = Math.ceil(days.length / 7);
  return Array.from({ length: weekCount }, (_, week) =>
    Array.from({ length: 7 }, (_, day) => days[week * 7 + day] ?? null),
  );
}

/** Where a key takes the calendar from a day; null for any other key. */
export function moveByKey(
  day: string,
  key: string,
  firstDayOfWeek: number,
): string | null {
  const sinceWeekStart = (getWeekday(day) - firstDayOfWeek + 7) % 7;
  switch (key) {
    case 'ArrowLeft':
      return monthUtils.subDays(day, 1);
    case 'ArrowRight':
      return monthUtils.addDays(day, 1);
    case 'ArrowUp':
      return monthUtils.subDays(day, 7);
    case 'ArrowDown':
      return monthUtils.addDays(day, 7);
    case 'Home':
      return monthUtils.subDays(day, sinceWeekStart);
    case 'End':
      return monthUtils.addDays(day, 6 - sinceWeekStart);
    case 'PageUp':
      return moveToMonth(day, monthUtils.subMonths(day, 1));
    case 'PageDown':
      return moveToMonth(day, monthUtils.addMonths(day, 1));
    default:
      return null;
  }
}

/** The same day of another month, or its last when it is shorter. */
export function moveToMonth(day: string, month: string): string {
  const last = monthUtils.lastDayOfMonth(month);
  const same = `${month}-${day.slice(8)}`;
  return same < last ? same : last;
}
