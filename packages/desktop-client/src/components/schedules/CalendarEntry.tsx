import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';

import { FinancialText } from '#components/FinancialText';
import { PrivacyFilter } from '#components/PrivacyFilter';

import type { ExpectedRow } from './expectedRows';
import { getAmountColor, getStateColor } from './scheduleColors';
import type { ScheduleText } from './useScheduleText';

type CalendarEntryProps = {
  row: ExpectedRow;
  text: ScheduleText;
  /** The whole name and the state, where there is room for them. */
  isWhole?: boolean;
};

/** A payment on its day. What is settled steps back. */
export function CalendarEntry({ row, text, isWhole }: CalendarEntryProps) {
  const isSettled = row.group === 'paid' || row.group === 'unmatched';
  const isOverdue = row.occurrences.some(({ state }) => state === 'overdue');
  return (
    <span
      style={{
        display: 'block',
        marginBottom: 4,
        fontSize: 12,
        lineHeight: 1.35,
        color: isSettled && !isWhole ? theme.pageTextSubdued : undefined,
      }}
    >
      <span
        style={{
          display: 'block',
          ...(isWhole
            ? { fontWeight: 500, overflowWrap: 'anywhere' }
            : styles.ellipsisText),
        }}
      >
        {text.name(row)}
      </span>
      <FinancialText
        style={{
          ...(!isWhole && styles.ellipsisText),
          display: 'block',
          color: isSettled ? undefined : getAmountColor(row),
        }}
      >
        <PrivacyFilter>{text.amount(row.amount, row.isAbout)}</PrivacyFilter>
      </FinancialText>
      {(isWhole || isOverdue || row.group === 'unmatched') && (
        <span
          style={{
            display: 'block',
            color: getStateColor(row),
            ...(!isWhole && styles.ellipsisText),
          }}
        >
          {text.state(row)}
        </span>
      )}
    </span>
  );
}
