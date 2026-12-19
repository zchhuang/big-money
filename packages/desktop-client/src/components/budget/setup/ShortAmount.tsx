import { FinancialText } from '#components/FinancialText';
import { PrivacyFilter } from '#components/PrivacyFilter';
import { useFormat } from '#hooks/useFormat';
import { useLocale } from '#hooks/useLocale';

/** A figure where only a few characters fit, such as 1.2K. */
export function ShortAmount({ value }: { value: number }) {
  const format = useFormat();
  const locale = useLocale();
  const units = value / 10 ** format.currency.decimalPlaces;
  return (
    <PrivacyFilter style={{ display: 'inline' }}>
      <FinancialText>
        {new Intl.NumberFormat(locale.code, {
          notation: 'compact',
          maximumFractionDigits: 1,
        }).format(units)}
      </FinancialText>
    </PrivacyFilter>
  );
}
