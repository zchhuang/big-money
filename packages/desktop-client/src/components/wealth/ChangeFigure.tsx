import type { CSSProperties } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';

import { FinancialText } from '#components/FinancialText';
import { PrivacyFilter } from '#components/PrivacyFilter';
import { useFormat } from '#hooks/useFormat';

import { withMinus } from './wealthLabels';

type ChangeFigureProps = {
  amount: number;
  /** Follows the figure, such as a percentage. */
  suffix?: string;
  style?: CSSProperties;
};

/** A signed change, in the money tokens; no change is neutral. */
export function ChangeFigure({ amount, suffix, style }: ChangeFigureProps) {
  const format = useFormat();
  return (
    <FinancialText
      style={{
        whiteSpace: 'nowrap',
        fontFamily: 'var(--font-family-figure)',
        color:
          amount === 0
            ? theme.pageTextSubdued
            : amount > 0
              ? theme.numberPositive
              : theme.numberNegative,
        ...style,
      }}
    >
      <PrivacyFilter>
        {amount === 0
          ? format(0, 'financial')
          : withMinus(format(amount, 'financial-with-sign'))}
        {suffix}
      </PrivacyFilter>
    </FinancialText>
  );
}
