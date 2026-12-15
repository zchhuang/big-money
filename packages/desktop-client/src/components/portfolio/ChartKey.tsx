import type { ReactNode } from 'react';

import { theme } from '@actual-app/components/theme';

/** What one line of the value chart is. */
export function ChartKey({
  isDashed = false,
  children,
}: {
  isDashed?: boolean;
  children: ReactNode;
}) {
  return (
    <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <span
        aria-hidden
        style={{
          flexShrink: 0,
          width: 18,
          borderTop: isDashed
            ? `2px dashed ${theme.pageTextSubdued}`
            : `2px solid ${theme.pageText}`,
        }}
      />
      {children}
    </span>
  );
}
