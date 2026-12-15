import { useRef } from 'react';

import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { css } from '@emotion/css';

import { FinancialText } from '#components/FinancialText';
import { PrivacyFilter } from '#components/PrivacyFilter';

import type { ExpectedRow } from './expectedRows';
import { getAmountColor, getStateColor } from './scheduleColors';
import { ScheduleMenuButton } from './ScheduleMenuButton';
import { ScheduleNameButton } from './ScheduleNameButton';
import { useScheduleActions } from './useScheduleActions';
import type { ScheduleText } from './useScheduleText';

const rowClass = css({
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr) auto auto',
  alignItems: 'center',
  columnGap: 10,
  minHeight: 60,
  padding: '8px 0 8px 14px',
  borderTop: `1px solid ${theme.tableBorder}`,
  cursor: 'pointer',
});

type ExpectedListRowProps = {
  row: ExpectedRow;
  text: ScheduleText;
  /** Wraps what is too long, where the row is the place to read it whole. */
  isWhole?: boolean;
};

/** One expected payment, where there is no room for columns. */
export function ExpectedListRow({
  row,
  text,
  isWhole = false,
}: ExpectedListRowProps) {
  const rowRef = useRef<HTMLLIElement>(null);
  const actions = useScheduleActions(row.schedule);
  const name = text.name(row);
  const about = [
    text.kind(row),
    text.frequency(row.schedule),
    row.payeeName,
    row.accountName,
  ].filter(part => part != null);

  return (
    <li
      ref={rowRef}
      data-testid="row"
      className={rowClass}
      onClick={actions.edit}
    >
      <div style={{ minWidth: 0 }}>
        <ScheduleNameButton
          name={name}
          onEdit={actions.edit}
          style={{
            fontSize: 15,
            ...(isWhole && { whiteSpace: 'normal', overflowWrap: 'anywhere' }),
          }}
        />
        <div
          style={{
            ...(!isWhole && styles.ellipsisText),
            fontSize: 12,
            color: theme.pageTextSubdued,
          }}
        >
          <span data-testid="status" style={{ color: getStateColor(row) }}>
            {text.state(row)}
          </span>
          {about.map(part => ` · ${part}`)}
        </div>
      </div>
      <div style={{ textAlign: 'right' }}>
        <FinancialText
          data-testid="amount"
          style={{
            fontSize: 15,
            color: getAmountColor(row),
            whiteSpace: 'nowrap',
          }}
        >
          <PrivacyFilter>{text.amount(row.amount, row.isAbout)}</PrivacyFilter>
        </FinancialText>
        <div
          data-testid="date"
          style={{ fontSize: 12, color: theme.pageTextSubdued }}
        >
          {row.date != null && text.day(row.date)}
        </div>
      </div>
      <div onClick={event => event.stopPropagation()}>
        <ScheduleMenuButton
          schedule={row.schedule}
          name={name}
          rowRef={rowRef}
        />
      </div>
    </li>
  );
}
