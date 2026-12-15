import { FinancialText } from '#components/FinancialText';
import { PrivacyFilter } from '#components/PrivacyFilter';
import { withMinus } from '#components/wealth/wealthLabels';
import { useFormat } from '#hooks/useFormat';

/** One figure of the budget, in full. */
export function Amount({ value }: { value: number }) {
  const format = useFormat();
  return (
    <PrivacyFilter>
      <FinancialText>{withMinus(format(value, 'financial'))}</FinancialText>
    </PrivacyFilter>
  );
}
