import type { ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';
import type {
  MarketInstrument,
  MarketQuote,
} from '@actual-app/core/types/models';

import { useLocale } from '#hooks/useLocale';

import { assetTypeLabel } from './assetTypeLabel';
import { changeFrom } from './marketPrices';
import { formatPrice } from './portfolioFigures';
import { holdingPath, PortfolioLink } from './PortfolioLink';
import { PriceChange } from './PriceChange';

type SecuritySummaryProps = {
  instrument: MarketInstrument;
  quote: MarketQuote | null;
  /** The user's holding of it, by ticker and kind, or null. */
  holdingId: string | null;
  /** Beside what it is, such as its watchlist star. */
  actions?: ReactNode;
};

/**
 * A security's price now, its day change and when it is from, what it is,
 * and whether the user holds it, with the way to their holding.
 */
export function SecuritySummary({
  instrument,
  quote,
  holdingId,
  actions,
}: SecuritySummaryProps) {
  const { t } = useTranslation();
  const locale = useLocale();
  const dim = { fontSize: 12, color: theme.pageTextSubdued };
  const what = [
    instrument.symbol,
    assetTypeLabel(t, instrument.assetType),
    instrument.exchange,
    instrument.isActive ? null : t('no longer traded'),
  ]
    .filter(Boolean)
    .join(' · ');
  // A calendar date is a close; a time is a price during the day.
  const asOf = !quote
    ? null
    : quote.asOf.length === 10
      ? t('Close of {{day}}', {
          day: monthUtils.format(quote.asOf, 'MMM d, yyyy', locale),
        })
      : t('As of {{time}}', {
          time: monthUtils.format(
            new Date(quote.asOf),
            'MMM d, h:mm a',
            locale,
          ),
        });
  return (
    <View style={{ gap: 10 }}>
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: 12,
        }}
      >
        <span style={dim}>{what}</span>
        {actions}
      </View>
      {quote ? (
        <View
          role="group"
          aria-label={t('Price now')}
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            alignItems: 'baseline',
            gap: 14,
          }}
        >
          <span style={{ ...styles.tnum, fontSize: 30, fontWeight: 600 }}>
            {formatPrice(quote.price, quote.price.code)}
          </span>
          <PriceChange
            change={changeFrom(quote.previousClose, quote.price)}
            currencyCode={quote.price.code}
            caption={asOf ?? ''}
            label={t('Day change')}
          />
        </View>
      ) : (
        <span style={dim}>
          <Trans>No price now.</Trans>
        </span>
      )}
      <span>
        {holdingId ? (
          <>
            <Trans>You hold this.</Trans>{' '}
            <PortfolioLink to={holdingPath(holdingId)}>
              <Trans>Open your holding</Trans>
            </PortfolioLink>
          </>
        ) : (
          <Trans>You don't hold this.</Trans>
        )}
      </span>
    </View>
  );
}
