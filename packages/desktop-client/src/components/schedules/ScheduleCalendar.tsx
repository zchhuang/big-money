import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { theme } from '@actual-app/components/theme';
import * as monthUtils from '@actual-app/core/shared/months';
import { getScheduleMonthStart } from '@actual-app/core/shared/schedule-month';
import { useQuery } from '@tanstack/react-query';

import { MonthStepper } from '#components/common/MonthStepper';
import { FinancialText } from '#components/FinancialText';
import { PrivacyFilter } from '#components/PrivacyFilter';
import { WealthAlert } from '#components/wealth/WealthAlert';

import { moveToMonth } from './calendarDays';
import { CalendarGrid } from './CalendarGrid';
import { ExpectedGroup } from './ExpectedGroup';
import { buildCalendarMonth } from './expectedRows';
import type { ExpectedRow, ScheduleSource } from './expectedRows';
import { linkedTransactionQueries } from './queries';
import type { ScheduleText } from './useScheduleText';

/** How far the calendar turns, either way. */
const MONTHS_AROUND = 24;

type ScheduleCalendarProps = {
  source: ScheduleSource;
  today: string;
  /** The list's rows, for what is due next and what comes later. */
  rows: ExpectedRow[];
  isMatch: (row: ExpectedRow) => boolean;
  text: ScheduleText;
};

/** Every payment on its day, and the chosen day's in full. */
export function ScheduleCalendar({
  source,
  today,
  rows,
  isMatch,
  text,
}: ScheduleCalendarProps) {
  const { t } = useTranslation();
  const { isNarrowWidth, isWideWidth } = useResponsive();
  const [day, setDay] = useState(today);
  const month = monthUtils.getMonth(day);
  const current = monthUtils.getMonth(today);
  const bounds = {
    start: monthUtils.subMonths(current, MONTHS_AROUND),
    end: monthUtils.addMonths(current, MONTHS_AROUND),
  };

  const {
    data: transactions,
    isError,
    refetch,
  } = useQuery(
    linkedTransactionQueries.since(
      getScheduleMonthStart(source.schedules, month),
    ),
  );
  // Without the payments every past date would look unpaid, so it waits.
  const shown =
    transactions &&
    buildCalendarMonth({ ...source, transactions, month, today });
  const monthRows = shown?.rows.filter(isMatch) ?? [];
  const dayRows = monthRows.filter(row => row.date === day);
  const next = rows.filter(({ group }) => group === 'now' || group === 'soon');
  const later = rows.filter(({ group }) => group === 'after');

  const unmatchedCount =
    shown?.rows.filter(({ group }) => group === 'unmatched').length ?? 0;
  const totals = shown && [
    shown.figures.paid.count > 0 &&
      t('{{amount}} paid', {
        amount: text.total(shown.figures.paid, { isSigned: false }),
      }),
    shown.figures.left.count > 0 &&
      t('{{amount}} to pay', {
        amount: text.total(shown.figures.left, { isSigned: false }),
      }),
    unmatchedCount > 0 &&
      t('{{count}} dates with no payment linked, not counted', {
        count: unmatchedCount,
        defaultValue_one: '{{count}} date with no payment linked, not counted',
      }),
  ];
  const monthText = totals?.filter(Boolean).join(' · ');

  function select(nextDay: string) {
    const nextMonth = monthUtils.getMonth(nextDay);
    if (nextMonth >= bounds.start && nextMonth <= bounds.end) {
      setDay(nextDay);
    }
  }

  const gap = isNarrowWidth ? 14 : 18;
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: isWideWidth
          ? 'minmax(0, 1fr) 320px'
          : 'minmax(0, 1fr)',
        alignItems: 'start',
        gap,
        flexShrink: 0,
      }}
    >
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
          padding: isNarrowWidth ? '0 8px' : undefined,
        }}
      >
        <div
          style={{
            display: 'flex',
            flexDirection: isNarrowWidth ? 'column' : 'row',
            justifyContent: 'space-between',
            gap: isNarrowWidth ? 2 : 18,
          }}
        >
          <MonthStepper
            month={month}
            loadingMonth={shown || isError ? null : month}
            bounds={bounds}
            today={today}
            onSelect={nextMonth =>
              setDay(
                nextMonth === current ? today : moveToMonth(day, nextMonth),
              )
            }
          />
          <FinancialText
            data-testid="calendar-total"
            style={{
              paddingTop: isNarrowWidth ? 0 : 4,
              textAlign: isNarrowWidth ? 'center' : 'right',
              color: theme.pageTextSubdued,
            }}
          >
            {monthText && <PrivacyFilter>{monthText}</PrivacyFilter>}
          </FinancialText>
        </div>
        {isError && (
          <WealthAlert onRetry={() => void refetch()}>
            <Trans>This month's payments could not be loaded.</Trans>
          </WealthAlert>
        )}
        <CalendarGrid
          month={month}
          day={day}
          today={today}
          rows={monthRows}
          text={text}
          onSelect={select}
        />
      </div>
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap,
          gridRow: isWideWidth ? 'span 2' : undefined,
        }}
      >
        <ExpectedGroup
          title={
            day === today
              ? t('Today, {{day}}', { day: text.shortDay(day) })
              : text.shortDay(day)
          }
          rows={dayRows}
          text={text}
          hasTotal={false}
          note={shown && dayRows.length === 0 && t('Nothing expected')}
          isCompact
          isWhole
        />
        {next.length > 0 && (
          <ExpectedGroup
            title={t('Overdue and next 7 days')}
            rows={next}
            text={text}
            hasTotal={false}
            isCompact
          />
        )}
      </div>
      {later.length > 0 && (
        <ExpectedGroup
          title={t('Next due in {{month}} or later', {
            month: text.monthName(monthUtils.addMonths(current, 1)),
          })}
          rows={later}
          text={text}
          hasTotal={false}
          isCompact
        />
      )}
    </div>
  );
}
