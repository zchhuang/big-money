import type { ReactNode } from 'react';

import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

type WealthPanelProps = {
  title: string;
  /** At the right of the title, such as a link. */
  action?: ReactNode;
  children: ReactNode;
};

/** A titled panel in the column beside the balance sheet. */
export function WealthPanel({ title, action, children }: WealthPanelProps) {
  return (
    <View
      role="region"
      aria-label={title}
      style={{
        flexShrink: 0,
        gap: 8,
        padding: '14px 16px',
        border: `1px solid ${theme.tableBorder}`,
        borderRadius: 6,
        backgroundColor: theme.tableBackground,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
        <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600, flex: 1 }}>
          {title}
        </h2>
        {action}
      </View>
      {children}
    </View>
  );
}
