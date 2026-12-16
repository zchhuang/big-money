import { useTranslation } from 'react-i18next';

import * as monthUtils from '@actual-app/core/shared/months';
import type { MonthTotal } from '@actual-app/core/shared/schedule-month';

import { withMinus } from '#components/wealth/wealthLabels';
import { useDateFormat } from '#hooks/useDateFormat';
import { useFormat } from '#hooks/useFormat';
import { useLocale } from '#hooks/useLocale';
import { getRecurringDescription } from '#util/schedule';

import type { CompletedRow, ExpectedRow } from './expectedRows';
import { getScheduleKindLabel } from './scheduleKindLabel';

/** Past this many days a countdown is in months, and a date says its year. */
const FAR_DAYS = 60;

/** How a schedule's figures, dates and state read, the same in every view. */
export function useScheduleText(today: string) {
  const { t } = useTranslation();
  const format = useFormat();
  const locale = useLocale();
  const dateFormat = useDateFormat() || 'MM/dd/yyyy';

  const withAbout = (text: string, isAbout: boolean) =>
    isAbout ? t('about {{amount}}', { amount: text }) : text;

  const amount = (value: number | null, isAbout: boolean) =>
    value == null
      ? t('unknown')
      : withAbout(
          withMinus(
            format(value, value === 0 ? 'financial' : 'financial-with-sign'),
          ),
          isAbout,
        );

  /** What is known of a total, and how many amounts it is missing. */
  const total = (
    { amount: value, count, isAbout, unknownCount }: MonthTotal,
    { isSigned = true } = {},
  ) => {
    if (count > 0 && unknownCount === count) {
      return t('unknown');
    }
    const known = isSigned
      ? amount(value, isAbout)
      : withAbout(format(Math.abs(value), 'financial'), isAbout);
    return unknownCount > 0
      ? t('{{amount}} + {{count}} unknown', {
          amount: known,
          count: unknownCount,
        })
      : known;
  };

  const daysUntil = (date: string) =>
    monthUtils.differenceInCalendarDays(date, today);

  const day = (date: string) =>
    monthUtils.format(
      date,
      monthUtils.getYear(date) !== monthUtils.getYear(today) &&
        Math.abs(daysUntil(date)) > FAR_DAYS
        ? 'MMM d, yyyy'
        : 'MMM d',
      locale,
    );

  const when = (date: string) => {
    const days = daysUntil(date);
    if (days === 0) {
      return t('due today');
    }
    if (days === 1) {
      return t('tomorrow');
    }
    if (days < 0) {
      return t('{{count}} days overdue', {
        count: -days,
        defaultValue_one: '{{count}} day overdue',
      });
    }
    return days < FAR_DAYS
      ? t('in {{count}} days', { count: days })
      : t('in {{count}} months', { count: Math.round(days / 30.4) });
  };

  const state = (row: ExpectedRow) => {
    if (row.date == null) {
      return t('no date ahead');
    }
    switch (row.group) {
      case 'paid':
        return row.flow === 'income'
          ? t('received')
          : row.flow === 'transfer'
            ? t('moved')
            : t('paid');
      case 'unmatched':
      case 'earlier':
        return t('no payment linked');
      default:
        return row.occurrences.length > 1
          ? t('{{count}} dates overdue', { count: row.occurrences.length })
          : when(row.date);
    }
  };

  const frequency = ({ _date }: CompletedRow['schedule']) =>
    _date != null && typeof _date === 'object' && _date.frequency
      ? getRecurringDescription(_date, dateFormat, locale)
      : t('Once');

  const kind = ({ kind: resolved }: Pick<CompletedRow, 'kind'>) =>
    resolved == null
      ? null
      : resolved.source === 'guess'
        ? t('{{kind}} (a guess)', {
            kind: getScheduleKindLabel(t, resolved.kind),
          })
        : getScheduleKindLabel(t, resolved.kind);

  const range = ({ range: expected }: Pick<ExpectedRow, 'range'>) =>
    expected == null
      ? null
      : t('{{low}} to {{high}}', {
          low: format(
            Math.min(Math.abs(expected.low), Math.abs(expected.high)),
            'financial',
          ),
          high: format(
            Math.max(Math.abs(expected.low), Math.abs(expected.high)),
            'financial',
          ),
        });

  return {
    amount,
    total,
    day,
    /** In the owner's own format, as a date is typed. */
    typedDay: (date: string) => monthUtils.format(date, dateFormat, locale),
    /** Empty for a date too far ahead for the weekday to matter. */
    weekday: (date: string) =>
      Math.abs(daysUntil(date)) > FAR_DAYS
        ? ''
        : monthUtils.format(date, 'EEE', locale),
    shortDay: (date: string) => monthUtils.format(date, 'EEE MMM d', locale),
    longDay: (date: string) => monthUtils.format(date, 'EEEE, MMMM d', locale),
    monthName: (month: string) => monthUtils.format(month, 'MMMM', locale),
    when,
    state,
    frequency,
    kind,
    range,
    name: ({ name }: Pick<CompletedRow, 'name'>) =>
      name ?? t('Unnamed schedule'),
  };
}

export type ScheduleText = ReturnType<typeof useScheduleText>;
