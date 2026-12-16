import { useTranslation } from 'react-i18next';

import type { CSSProperties } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';

import { FinancialText } from '#components/FinancialText';

import type { Sum } from './holdingRows';
import { Private } from './Private';
import type { MoneyFormat } from './usePortfolioMoney';

export function toneOf(value: bigint | null): string {
  if (value === null) return theme.pageTextSubdued;
  if (value === 0n) return theme.pageText;
  return value > 0n ? theme.numberPositive : theme.numberNegative;
}

type AmountProps = {
  sum: Sum;
  money: MoneyFormat;
  /** A gain or a loss: signed, in the money tokens. */
  isChange?: boolean;
  /** For nothing known; "unknown" when left out. */
  unknown?: string;
  style?: CSSProperties;
};

/**
 * A sum as it is known: whole, marked `*` when it leaves a part out. With
 * nothing in it and nothing missing (the gain of cash) it is a dash.
 */
export function Amount({
  sum,
  money,
  isChange = false,
  unknown,
  style,
}: AmountProps) {
  const { t } = useTranslation();
  const { value, missing } = sum;
  return (
    <FinancialText
      style={{
        whiteSpace: 'nowrap',
        color: isChange || value === null ? toneOf(value) : undefined,
        ...style,
      }}
    >
      {value === null ? (
        missing === 0 ? (
          '—'
        ) : (
          (unknown ?? t('unknown'))
        )
      ) : (
        <>
          <Private>{money(value, { signed: isChange })}</Private>
          {missing > 0 && (
            <span role="img" aria-label={t('partial')}>
              *
            </span>
          )}
        </>
      )}
    </FinancialText>
  );
}
