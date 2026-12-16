import type { ReactNode } from 'react';

import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

/** A calm panel that says why there is nothing to show. */
export function PortfolioNote({ children }: { children: ReactNode }) {
  return (
    <View
      role="status"
      style={{
        gap: 12,
        padding: '12px 16px',
        border: `1px solid ${theme.tableBorder}`,
        borderRadius: 6,
        backgroundColor: theme.tableBackground,
        color: theme.pageTextSubdued,
      }}
    >
      {children}
    </View>
  );
}
