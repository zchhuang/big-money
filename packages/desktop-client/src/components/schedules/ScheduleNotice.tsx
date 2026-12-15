import type { ReactNode } from 'react';

import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

/** Says why the page has no schedules to show, and what to do. */
export function ScheduleNotice({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <View
      style={{
        alignItems: 'flex-start',
        gap: 8,
        padding: '28px 14px',
        color: theme.pageTextSubdued,
      }}
    >
      <h2
        style={{
          margin: 0,
          fontSize: 15,
          fontWeight: 600,
          color: theme.pageText,
        }}
      >
        {title}
      </h2>
      {children}
    </View>
  );
}
