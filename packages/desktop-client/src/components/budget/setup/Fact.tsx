import type { ReactNode } from 'react';

import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

/** A figure and what it counts. */
export function Fact({
  figure,
  children,
}: {
  figure: ReactNode;
  children: ReactNode;
}) {
  return (
    <View
      style={{
        padding: '10px 14px 10px 0',
        borderBottom: `1px solid ${theme.tableBorder}`,
      }}
    >
      <span style={{ fontSize: 20, fontWeight: 600 }}>{figure}</span>
      <span style={{ fontSize: 13, color: theme.pageTextSubdued }}>
        {children}
      </span>
    </View>
  );
}
