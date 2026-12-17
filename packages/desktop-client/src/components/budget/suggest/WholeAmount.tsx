import { FinancialText } from '#components/FinancialText';
import { PrivacyFilter } from '#components/PrivacyFilter';
import { withMinus } from '#components/wealth/wealthLabels';
import { useFormat } from '#hooks/useFormat';

/** A figure in a sentence, or of something approximate: without cents. */
export function WholeAmount({ value }: { value: number }) {
  const format = useFormat();
  return (
    <PrivacyFilter isOnPhones style={{ display: 'inline' }}>
      <FinancialText>
        {withMinus(format(value, 'financial-no-decimals'))}
      </FinancialText>
    </PrivacyFilter>
  );
}
