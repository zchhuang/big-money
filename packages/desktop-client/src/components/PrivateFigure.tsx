import type { ReactNode } from 'react';

import type { CSSProperties } from '@actual-app/components/styles';

import { FinancialText } from './FinancialText';
import { PrivacyFilter } from './PrivacyFilter';

type PrivateFigureProps = {
  children?: ReactNode;
  style?: CSSProperties;
};

/**
 * An amount inside a sentence: tabular figures that privacy mode hides, while
 * the words around it stay readable. It takes the place of `FinancialText` in
 * a `<Trans>` without changing the string to translate.
 */
export function PrivateFigure({ children, style }: PrivateFigureProps) {
  return (
    <PrivacyFilter style={{ display: 'inline-flex', flexGrow: 0 }}>
      <FinancialText style={style}>{children}</FinancialText>
    </PrivacyFilter>
  );
}
