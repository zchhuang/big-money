import type { CSSProperties, ReactNode } from 'react';

import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

type SetupPanelProps = {
  label?: string;
  style?: CSSProperties;
  children: ReactNode;
};

/** A flat bordered panel on the page. */
export function SetupPanel({ label, style, children }: SetupPanelProps) {
  return (
    <View
      role={label ? 'region' : undefined}
      aria-label={label}
      style={{
        minWidth: 0,
        border: `1px solid ${theme.tableBorder}`,
        borderRadius: 6,
        backgroundColor: theme.tableBackground,
        ...style,
      }}
    >
      {children}
    </View>
  );
}
