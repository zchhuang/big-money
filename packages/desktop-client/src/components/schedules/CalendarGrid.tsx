import { useState } from 'react';
import type { KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { theme } from '@actual-app/components/theme';
import * as monthUtils from '@actual-app/core/shared/months';
import { css } from '@emotion/css';

import { useLocale } from '#hooks/useLocale';
import { useSyncedPref } from '#hooks/useSyncedPref';

import { CalendarDay } from './CalendarDay';
import { getCalendarWeeks, moveByKey } from './calendarDays';
import type { ExpectedRow } from './expectedRows';
import type { ScheduleText } from './useScheduleText';

const gridClass = css({
  width: '100%',
  tableLayout: 'fixed',
  borderCollapse: 'separate',
  borderSpacing: 0,
});

const borderedClass = css({
  border: `1px solid ${theme.tableBorder}`,
  borderRadius: 6,
  overflow: 'hidden',
  backgroundColor: theme.tableBackground,
  '& td': { borderTop: `1px solid ${theme.tableBorder}` },
  '& td + td': { borderLeft: `1px solid ${theme.tableBorder}` },
});

type CalendarGridProps = {
  month: string;
  day: string;
  today: string;
  rows: ExpectedRow[];
  text: ScheduleText;
  /** May be a day of another month, which the calendar then turns to. */
  onSelect: (day: string) => void;
};

/**
 * A month of days. One day is in the tab order; the arrows move by day and
 * week, Home and End within a week, Page Up and Page Down by month.
 */
export function CalendarGrid({
  month,
  day,
  today,
  rows,
  text,
  onSelect,
}: CalendarGridProps) {
  const { t } = useTranslation();
  const locale = useLocale();
  const { isNarrowWidth } = useResponsive();
  const [firstDayPref] = useSyncedPref('firstDayOfWeekIdx');
  const firstDayOfWeek = Number(firstDayPref ?? 0) || 0;
  const [focusedDay, setFocusedDay] = useState<string | null>(null);
  const weeks = getCalendarWeeks(month, firstDayOfWeek);

  function onKeyDown(event: KeyboardEvent) {
    const next = moveByKey(day, event.key, firstDayOfWeek);
    if (next == null || event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    event.preventDefault();
    setFocusedDay(next);
    onSelect(next);
  }

  return (
    <table
      role="grid"
      aria-label={t('Payments in {{month}}', {
        month: monthUtils.format(month, 'MMMM yyyy', locale),
      })}
      onBlur={event => {
        // The calendar takes the focus back only while it has it.
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setFocusedDay(null);
        }
      }}
      className={`${gridClass} ${isNarrowWidth ? '' : borderedClass}`}
    >
      <thead>
        <tr>
          {Array.from({ length: 7 }, (_, index) => {
            // The first of October 2017 was a Sunday.
            const date = `2017-10-0${((index + firstDayOfWeek) % 7) + 1}`;
            return (
              <th
                key={date}
                scope="col"
                abbr={monthUtils.format(date, 'EEEE', locale)}
                style={{
                  padding: isNarrowWidth ? '4px 0' : '6px 10px',
                  textAlign: isNarrowWidth ? 'center' : 'left',
                  fontSize: 12,
                  fontWeight: 400,
                  color: theme.pageTextSubdued,
                }}
              >
                {monthUtils.format(date, 'EEE', locale)}
              </th>
            );
          })}
        </tr>
      </thead>
      <tbody>
        {weeks.map((week, index) => (
          <tr key={`${month}/${index}`}>
            {week.map((date, column) =>
              date == null ? (
                <td key={column} />
              ) : (
                <CalendarDay
                  key={date}
                  day={date}
                  rows={rows.filter(row => row.date === date)}
                  text={text}
                  isToday={date === today}
                  isSelected={date === day}
                  hasFocus={date === focusedDay}
                  onSelect={() => {
                    setFocusedDay(date);
                    onSelect(date);
                  }}
                  onKeyDown={onKeyDown}
                />
              ),
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
