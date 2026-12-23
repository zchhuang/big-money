import { useTranslation } from 'react-i18next';

import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type { PortfolioPrice } from '@actual-app/core/types/models';

import { toneOf } from './Amount';
import { formatPercent, formatPrice } from './portfolioFigures';

type PriceChangeProps = {
  change: { amount: PortfolioPrice; percent: number } | null;
  currencyCode: string;
  /** What the change is measured over, in a sentence. */
  caption: string;
  /** The group's name, for assistive technology. */
  label?: string;
};

/** A price's change over a chart's range, signed and toned, with its span. */
export function PriceChange({
  change,
  currencyCode,
  caption,
  label,
}: PriceChangeProps) {
  const { t } = useTranslation();
  const units = change ? BigInt(change.amount.units) : null;
  const sign = units === null ? '' : units < 0n ? '−' : '+';
  return (
    <View role="group" aria-label={label ?? t('Change over the range')}>
      <span
        style={{
          ...styles.tnum,
          fontSize: 15,
          fontWeight: 600,
          color: units === null ? theme.pageTextSubdued : toneOf(units),
        }}
      >
        {change && units !== null
          ? `${sign}${formatPrice(
              {
                ...change.amount,
                units: (units < 0n ? -units : units).toString(),
              },
              currencyCode,
            )} ${formatPercent(change.percent, { digits: 2, signed: true })}`
          : t('unknown')}
      </span>
      <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
        {caption}
      </span>
    </View>
  );
}
