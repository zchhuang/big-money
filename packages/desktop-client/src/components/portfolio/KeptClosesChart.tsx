import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';
import type { PortfolioClose } from '@actual-app/core/types/models';

import { RangePicker } from '#components/wealth/RangePicker';
import { useLocale } from '#hooks/useLocale';

import { formatPrice } from './portfolioFigures';
import { closeLine } from './priceDays';
import { ValueChart } from './ValueChart';
import { PORTFOLIO_RANGES, portfolioRangeStart } from './valueSplit';
import type { PortfolioRange } from './valueSplit';

type KeptClosesChartProps = {
  /** Any order; only those in `currencyCode` are drawn. */
  closes: readonly PortfolioClose[];
  currencyCode: string;
};

/**
 * The closing price on each trading day one was kept for: the price chart
 * without market data (no key, or a ticker it does not know).
 */
export function KeptClosesChart({
  closes,
  currencyCode,
}: KeptClosesChartProps) {
  const { t } = useTranslation();
  const locale = useLocale();
  const [range, setRange] = useState<PortfolioRange>('All');
  const { points, scale } = closeLine(closes, currencyCode);
  if (points.length < 2) return null;

  // Only the closes kept in the range: none is moved to its first day.
  const start = portfolioRangeStart(
    range,
    monthUtils.currentDay(),
    points[0].date,
  );
  const shown = points.filter(({ date }) => date >= start);
  const last = points[points.length - 1];
  const format = (amount: bigint) =>
    formatPrice(
      { code: currencyCode, units: amount.toString(), scale },
      currencyCode,
    );
  return (
    <View style={{ gap: 6 }}>
      <View style={{ alignSelf: 'flex-end' }}>
        <RangePicker
          ranges={PORTFOLIO_RANGES}
          range={range}
          onChange={setRange}
        />
      </View>
      {shown.length < 2 ? (
        <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
          <Trans>Fewer than two closes were kept in this range.</Trans>
        </span>
      ) : (
        <ValueChart
          points={shown}
          format={format}
          valueLabel={t('Close')}
          isPrivateFigure={false}
          label={t('Closing price since {{date}}, last {{price}} on {{day}}', {
            date: monthUtils.format(shown[0].date, 'MMM d, yyyy', locale),
            price: last.value === null ? '' : format(last.value),
            day: monthUtils.format(last.date, 'MMM d', locale),
          })}
        />
      )}
    </View>
  );
}
