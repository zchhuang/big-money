import * as monthUtils from '@actual-app/core/shared/months';
import type { Locale } from 'date-fns';
import type { TFunction } from 'i18next';

const NEAR_DAYS = 180;

/** "Tue Dec 15", with the year when that could be mistaken. */
export function shortDay(date: string, locale?: Locale): string {
  const today = monthUtils.currentDay();
  const isClear =
    monthUtils.getYear(date) === monthUtils.getYear(today) ||
    Math.abs(monthUtils.differenceInCalendarDays(date, today)) < NEAR_DAYS;
  return monthUtils.format(
    date,
    isClear ? 'EEE MMM d' : 'EEE MMM d, yyyy',
    locale,
  );
}

/** A day heading: "Today, Tue Dec 15". */
export function dayLabel(t: TFunction, date: string, locale?: Locale): string {
  const today = monthUtils.currentDay();
  const day = shortDay(date, locale);
  if (date === today) return t('Today, {{day}}', { day });
  if (date === monthUtils.subDays(today, 1)) {
    return t('Yesterday, {{day}}', { day });
  }
  return day;
}
