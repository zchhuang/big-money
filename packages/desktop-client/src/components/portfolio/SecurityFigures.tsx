import { useTranslation } from 'react-i18next';

import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';
import type { MarketHistorySummary } from '@actual-app/core/types/models';

import { useLocale } from '#hooks/useLocale';

import { FactRow } from './FactRow';
import { formatPercent, formatPrice } from './portfolioFigures';

/**
 * Figures over the last year of stored daily closes: the lowest and highest
 * close, and the change of the price and of the price with dividends put
 * back. All from the server's summary; none is worked out here.
 */
export function SecurityFigures({
  summary,
  historyStart,
}: {
  summary: MarketHistorySummary;
  /** The provider's first day for it: a younger listing has under a year. */
  historyStart: string | null;
}) {
  const { t } = useTranslation();
  const locale = useLocale();
  const day = (date: string) => monthUtils.format(date, 'MMM d, yyyy', locale);
  const code = summary.last.close.code;
  return (
    <View role="region" aria-label={t('Key figures')} style={{ gap: 8 }}>
      <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>
        {t('Over the year to {{day}}', { day: day(summary.last.day) })}
      </h2>
      <dl style={{ ...styles.tnum, margin: 0, display: 'grid', gap: 6 }}>
        <FactRow label={t('Lowest and highest close')}>
          {`${formatPrice(summary.lowestClose.close, code)} – ${formatPrice(
            summary.highestClose.close,
            code,
          )}`}
        </FactRow>
        <FactRow label={t('Price change')}>
          {formatPercent(summary.priceReturnPct, { digits: 2, signed: true })}
        </FactRow>
        <FactRow label={t('With dividends put back')}>
          {formatPercent(summary.totalReturnPct, { digits: 2, signed: true })}
        </FactRow>
        {summary.maxDrawdown && (
          <FactRow label={t('Largest fall')}>
            {formatPercent(-Math.abs(summary.maxDrawdown.pct), { digits: 2 })}
          </FactRow>
        )}
      </dl>
      {historyStart !== null &&
        historyStart > monthUtils.subDays(summary.last.day, 365) && (
          <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
            {t('Its prices start on {{day}}, under a year ago.', {
              day: day(historyStart),
            })}
          </span>
        )}
    </View>
  );
}
