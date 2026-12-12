import type { ReactNode } from 'react';

import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';

/** A small uppercase heading over one of the inbox's lists. */
export function SectionHeading({ children }: { children: ReactNode }) {
  return (
    <Text
      role="heading"
      aria-level={2}
      style={{
        fontSize: 12,
        fontWeight: 600,
        color: theme.pageTextSubdued,
        textTransform: 'uppercase',
        letterSpacing: 0.5,
      }}
    >
      {children}
    </Text>
  );
}
