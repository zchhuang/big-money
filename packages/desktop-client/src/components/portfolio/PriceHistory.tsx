import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';
import type {
  MarketAssetType,
  PortfolioActivity,
  PortfolioClose,
  PortfolioDayChange,
  PortfolioDayChangeGap,
  PortfolioPrice,
} from '@actual-app/core/types/models';

import { useLocale } from '#hooks/useLocale';

import { toneOf } from './Amount';
import { dayUnknownSentence } from './dayChangeText';
import { figureTableClass } from './figureTable';
import { formatPercent, formatPrice } from './portfolioFigures';
import { PriceChart } from './PriceChart';
import { hasWeekdayBetween } from './priceDays';

// Rows shown before "Show older".
const FIRST_ROWS = 8;

type PriceHistoryProps = {
  /** In this currency, the newest first. */
  closes: readonly PortfolioClose[];
  /** The price now and its trading day, when it is one price. */
  price: PortfolioPrice | null;
  pricedOn: string | null;
  /** The change the page shows, to say what it is from. */
  change: PortfolioDayChange | null;
  gap: PortfolioDayChangeGap | null;
  currencyCode: string;
  /** Sold, it has no day change: only the closes kept while it was held. */
  isHeld: boolean;
  /** Its ticker and kind, when market data can price it. */
  listing: { symbol: string; assetType: MarketAssetType } | null;
  averageCost: PortfolioPrice | null;
  /** Its buys and sales, for the chart. */
  activity: readonly PortfolioActivity[];
};

function decimal({ units, scale }: PortfolioPrice) {
  return Number(units) / 10 ** scale;
}

/** The prices a holding's day change is worked out from, one per day. */
export function PriceHistory({
  closes,
  price,
  pricedOn,
  change,
  gap,
  currencyCode,
  isHeld,
  listing,
  averageCost,
  activity,
}: PriceHistoryProps) {
  const { t } = useTranslation();
  const locale = useLocale();
  const [isAll, setIsAll] = useState(false);
  const shortDay = (date: string) => monthUtils.format(date, 'MMM d', locale);
  const dim = { color: theme.pageTextSubdued };

  // The price now leads when it is newer than the last close kept.
  const isNewer =
    price !== null &&
    pricedOn !== null &&
    (closes[0] === undefined || pricedOn > closes[0].day);
  const rows = [
    ...(isNewer && price && pricedOn
      ? [{ day: pricedOn, price, isLatest: true }]
      : []),
    ...closes.map(close => ({ ...close, isLatest: false })),
  ];
  const shown = isAll ? rows : rows.slice(0, FIRST_ROWS);
  const from = change && closes.find(({ day }) => day === change.since);

  return (
    <View role="region" aria-label={t('Price history')} style={{ gap: 10 }}>
      <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>
        <Trans>Price history</Trans>
      </h2>
      <span style={{ ...dim, fontSize: 12 }}>
        {!isHeld
          ? t('You no longer hold it. These are the closes kept while you did.')
          : change && from && price
            ? change.sessions === 1
              ? t(
                  'Day change compares {{price}} on {{on}} with the close of {{close}} on {{since}}.',
                  {
                    price: formatPrice(price, currencyCode),
                    on: shortDay(change.on),
                    close: formatPrice(from.price, currencyCode),
                    since: shortDay(change.since),
                  },
                )
              : t(
                  'No close was kept for the trading day before {{on}}, so the change compares {{price}} with the close of {{close}} on {{since}}, {{count}} trading days earlier.',
                  {
                    price: formatPrice(price, currencyCode),
                    on: shortDay(change.on),
                    close: formatPrice(from.price, currencyCode),
                    since: shortDay(change.since),
                    count: change.sessions,
                  },
                )
            : dayUnknownSentence(t, gap, shortDay)}
      </span>
      <PriceChart
        closes={closes}
        currencyCode={currencyCode}
        listing={listing}
        averageCost={averageCost}
        activity={activity}
      />
      {rows.length === 0 ? (
        <span style={dim}>
          <Trans>No closing price has been kept for it yet.</Trans>
        </span>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table className={figureTableClass} aria-label={t('Price history')}>
            <thead>
              <tr>
                <th scope="col">
                  <Trans>Day</Trans>
                </th>
                <th scope="col">
                  <Trans>Price</Trans>
                </th>
                <th scope="col">
                  <Trans>Change</Trans>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((row, index) => {
                const older = rows[index + 1];
                const percent =
                  older &&
                  older.price.code === row.price.code &&
                  decimal(older.price) !== 0
                    ? (decimal(row.price) / decimal(older.price) - 1) * 100
                    : null;
                // A change over days with no close is not a day's change.
                const since =
                  older && hasWeekdayBetween(older.day, row.day)
                    ? older.day
                    : null;
                return (
                  <tr key={`${row.day}:${row.isLatest}`}>
                    <th scope="row">
                      {shortDay(row.day)}
                      <span style={dim}>
                        {' '}
                        {row.isLatest ? t('latest price') : t('close')}
                      </span>
                    </th>
                    <td style={styles.tnum}>
                      {formatPrice(row.price, currencyCode)}
                    </td>
                    <td
                      style={{
                        ...styles.tnum,
                        color:
                          percent === null
                            ? theme.pageTextSubdued
                            : toneOf(
                                percent === 0 ? 0n : percent > 0 ? 1n : -1n,
                              ),
                      }}
                    >
                      {percent === null
                        ? '—'
                        : formatPercent(percent, { digits: 2, signed: true })}
                      {percent !== null && since !== null && (
                        <span style={dim}>
                          {' '}
                          {t('since {{date}}', { date: shortDay(since) })}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {rows.length > FIRST_ROWS && (
        <Button
          variant="bare"
          onPress={() => setIsAll(!isAll)}
          style={{ alignSelf: 'flex-start', fontSize: 12 }}
        >
          {isAll ? t('Show fewer') : t('Show older prices')}
        </Button>
      )}
      <span style={{ ...dim, fontSize: 12 }}>
        <Trans>
          One close is kept for each trading day the server reads it. A day it
          did not read has none.
        </Trans>
      </span>
    </View>
  );
}
