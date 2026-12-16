import { theme } from '@actual-app/components/theme';

import { FinancialText } from '#components/FinancialText';
import { PrivacyFilter } from '#components/PrivacyFilter';
import { withMinus } from '#components/wealth/wealthLabels';
import { useFormat } from '#hooks/useFormat';

type FigureProps = {
  label: string;
  value: number;
  color?: string;
  /** What is held, not what moved: only a minus is shown. */
  isBalance?: boolean;
};

/** A named amount in a line of them, with its sign. */
export function Figure({
  label,
  value,
  color = theme.pageText,
  isBalance = false,
}: FigureProps) {
  const format = useFormat();
  return (
    <span style={{ display: 'inline-flex', gap: 5 }}>
      <span>{label}</span>
      <PrivacyFilter>
        <FinancialText style={{ color, fontWeight: 500 }}>
          {value > 0 && !isBalance && '+'}
          {withMinus(format(value, 'financial'))}
        </FinancialText>
      </PrivacyFilter>
    </span>
  );
}
