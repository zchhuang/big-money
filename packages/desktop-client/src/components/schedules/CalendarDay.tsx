import { useEffect, useRef } from 'react';
import type { KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { Tooltip } from '@actual-app/components/tooltip';
import { css } from '@emotion/css';

import { usePrivacyMode } from '#hooks/usePrivacyMode';

import { CalendarDots } from './CalendarDots';
import { CalendarEntry } from './CalendarEntry';
import type { ExpectedRow } from './expectedRows';
import type { ScheduleText } from './useScheduleText';

/** The most payments a day has room for; the rest are a count. */
const SHOWN = 2;

const cellClass = css({
  padding: 0,
  verticalAlign: 'top',
  cursor: 'pointer',
  '&:hover, &[aria-selected="true"]': {
    backgroundColor: theme.tableRowBackgroundHover,
  },
  '&:has(:focus-visible)': {
    outline: `2px solid ${theme.formInputBorderSelected}`,
    outlineOffset: -2,
  },
});

const buttonClass = css({
  display: 'block',
  width: '100%',
  padding: 0,
  border: 0,
  outline: 0,
  background: 'none',
  font: 'inherit',
  color: 'inherit',
  textAlign: 'left',
  cursor: 'pointer',
});

type CalendarDayProps = {
  day: string;
  rows: ExpectedRow[];
  text: ScheduleText;
  isToday: boolean;
  isSelected: boolean;
  /** The keyboard brought the calendar here. */
  hasFocus: boolean;
  onSelect: () => void;
  onKeyDown: (event: KeyboardEvent) => void;
};

/**
 * One day. Its name says every payment whole, for a screen reader; the
 * day's own list beside the calendar does for everyone else.
 */
export function CalendarDay({
  day,
  rows,
  text,
  isToday,
  isSelected,
  hasFocus,
  onSelect,
  onKeyDown,
}: CalendarDayProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  // The same as `PrivacyFilter`, which hides them in the cells.
  const isPrivate = usePrivacyMode() && !isNarrowWidth;
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (hasFocus) {
      buttonRef.current?.focus();
    }
  }, [hasFocus]);

  const entries = rows.map(row =>
    [
      text.name(row),
      isPrivate ? t('amount hidden') : text.amount(row.amount, row.isAbout),
      text.state(row),
    ].join(', '),
  );
  const label = [
    isToday
      ? t('Today, {{day}}', { day: text.longDay(day) })
      : text.longDay(day),
    ...(entries.length > 0 ? entries : [t('nothing expected')]),
  ].join('. ');

  const button = (
    <button
      ref={buttonRef}
      type="button"
      tabIndex={isSelected ? 0 : -1}
      aria-label={label}
      className={buttonClass}
      onKeyDown={onKeyDown}
    >
      <span
        style={{
          ...styles.tnum,
          display: 'block',
          padding: isNarrowWidth ? '6px 0 2px' : '8px 10px 4px',
          textAlign: isNarrowWidth ? 'center' : undefined,
          fontWeight: isToday ? 600 : 400,
          color: isToday ? theme.brand : theme.pageTextSubdued,
        }}
      >
        {Number(day.slice(8))}
      </span>
      {isNarrowWidth ? (
        <CalendarDots rows={rows} />
      ) : (
        <span
          style={{ display: 'block', minHeight: 78, padding: '0 10px 8px' }}
        >
          {rows.slice(0, SHOWN).map(row => (
            <CalendarEntry key={row.key} row={row} text={text} />
          ))}
          {rows.length > SHOWN && (
            <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
              {t('{{count}} more', { count: rows.length - SHOWN })}
            </span>
          )}
        </span>
      )}
    </button>
  );

  return (
    <td
      aria-selected={isSelected}
      className={cellClass}
      style={{
        height: isNarrowWidth ? 46 : undefined,
        borderRadius: isNarrowWidth ? 6 : undefined,
      }}
      onClick={onSelect}
    >
      {
        // On every day: wrapping the button only once a day has payments
        // would rebuild it, and the keyboard would lose its place.
        <Tooltip
          triggerProps={{ isDisabled: isNarrowWidth || rows.length === 0 }}
          placement="bottom start"
          disablePointerEvents
          content={
            <div style={{ maxWidth: 320, padding: '4px 2px' }}>
              {rows.map(row => (
                <CalendarEntry key={row.key} row={row} text={text} isWhole />
              ))}
            </div>
          }
        >
          {button}
        </Tooltip>
      }
    </td>
  );
}
