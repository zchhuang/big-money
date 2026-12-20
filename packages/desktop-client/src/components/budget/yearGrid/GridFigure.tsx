import { FinancialText } from '#components/FinancialText';
import { PrivacyFilter } from '#components/PrivacyFilter';
import { withMinus } from '#components/wealth/wealthLabels';
import { useFormat } from '#hooks/useFormat';

/** A figure of the months before, in whole units: the grid has many. */
export function GridFigure({ value }: { value: number }) {
  const format = useFormat();
  return (
    <PrivacyFilter>
      <FinancialText>
        {withMinus(format(value, 'financial-no-decimals'))}
      </FinancialText>
    </PrivacyFilter>
  );
}
