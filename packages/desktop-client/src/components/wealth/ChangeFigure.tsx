import type { CSSProperties } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';

import { FinancialText } from '#components/FinancialText';
import { PrivacyFilter } from '#components/PrivacyFilter';
import { useFormat } from '#hooks/useFormat';
import { changeColor } from '#util/moneyColor';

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
        color: changeColor(amount) ?? theme.pageTextSubdued,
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
