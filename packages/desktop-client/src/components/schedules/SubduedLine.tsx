import type { ReactNode } from 'react';

import { theme } from '@actual-app/components/theme';

import { FinancialText } from '#components/FinancialText';

/** A small line above or below a figure. */
export function SubduedLine({
  children,
  style,
}: {
  children: ReactNode;
  style?: { marginTop?: number };
}) {
  return (
    <FinancialText
      as="div"
      style={{ fontSize: 12, color: theme.pageTextSubdued, ...style }}
    >
      {children}
    </FinancialText>
  );
}
