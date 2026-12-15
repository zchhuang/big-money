import { theme } from '@actual-app/components/theme';

import type { ExpectedRow } from './expectedRows';

const SHOWN = 3;

function getDotColor(row: ExpectedRow) {
  if (row.group === 'paid' || row.group === 'unmatched') {
    return null;
  }
  if (row.occurrences.some(({ state }) => state === 'overdue')) {
    return theme.numberNegative;
  }
  return row.flow === 'income' ? theme.numberPositive : theme.pageText;
}

/**
 * On a phone, a dot for each payment: filled while it is expected, hollow
 * once it is settled. The day's list says the rest.
 */
export function CalendarDots({ rows }: { rows: ExpectedRow[] }) {
  return (
    <span
      style={{
        display: 'flex',
        justifyContent: 'center',
        gap: 3,
        height: 14,
        paddingTop: 2,
      }}
    >
      {rows.slice(0, SHOWN).map(row => {
        const color = getDotColor(row);
        return (
          <span
            key={row.key}
            style={{
              width: 6,
              height: 6,
              borderRadius: '50%',
              border: `1px solid ${color ?? theme.pageTextSubdued}`,
              backgroundColor: color ?? 'transparent',
            }}
          />
        );
      })}
    </span>
  );
}
