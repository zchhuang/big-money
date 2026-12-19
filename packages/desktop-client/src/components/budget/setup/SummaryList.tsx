import type { ReactNode } from 'react';

import { theme } from '@actual-app/components/theme';

type SummaryListProps = {
  rows: ReadonlyArray<{ key: string; name: ReactNode; figure: ReactNode }>;
  empty: ReactNode;
};

/** Names and their figures, one a line; says so when there are none. */
export function SummaryList({ rows, empty }: SummaryListProps) {
  return (
    <ul style={{ margin: '6px 0 0', padding: 0, listStyle: 'none' }}>
      {rows.length === 0 ? (
        <li
          style={{
            padding: '6px 0',
            borderTop: `1px solid ${theme.tableBorder}`,
            color: theme.pageTextSubdued,
          }}
        >
          {empty}
        </li>
      ) : (
        rows.map(({ key, name, figure }) => (
          <li
            key={key}
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              gap: 10,
              padding: '6px 0',
              borderTop: `1px solid ${theme.tableBorder}`,
              fontSize: 14,
            }}
          >
            <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
              {name}
            </span>
            <span style={{ flexShrink: 0, textAlign: 'right' }}>{figure}</span>
          </li>
        ))
      )}
    </ul>
  );
}
