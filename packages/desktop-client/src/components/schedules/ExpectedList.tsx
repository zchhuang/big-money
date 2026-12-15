import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { theme } from '@actual-app/components/theme';

import { ExpectedListRow } from './ExpectedListRow';
import type { ExpectedRow } from './expectedRows';
import type { ScheduleText } from './useScheduleText';

type ExpectedListProps = {
  /** The id of the list's heading. */
  labelledBy: string;
  rows: ExpectedRow[];
  text: ScheduleText;
  isWhole?: boolean;
};

/** Expected payments without columns; edge to edge on a phone. */
export function ExpectedList({
  labelledBy,
  rows,
  text,
  isWhole,
}: ExpectedListProps) {
  const { atLeastMediumWidth } = useResponsive();
  const border = `1px solid ${theme.tableBorder}`;
  return (
    <ul
      aria-labelledby={labelledBy}
      style={{
        margin: 0,
        padding: 0,
        listStyle: 'none',
        backgroundColor: theme.tableBackground,
        borderBottom: border,
        ...(atLeastMediumWidth && {
          borderLeft: border,
          borderRight: border,
          borderRadius: 6,
        }),
      }}
    >
      {rows.map(row => (
        <ExpectedListRow
          key={row.key}
          row={row}
          text={text}
          isWhole={isWhole}
        />
      ))}
    </ul>
  );
}
