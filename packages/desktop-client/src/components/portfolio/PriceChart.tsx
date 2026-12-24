import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';
import type {
  MarketAssetType,
  MarketInterval,
  PortfolioActivity,
  PortfolioClose,
  PortfolioPrice,
} from '@actual-app/core/types/models';
import { keepPreviousData, useQuery } from '@tanstack/react-query';

import { RangePicker } from '#components/wealth/RangePicker';
import { useLocale } from '#hooks/useLocale';

import { IntradayPrices } from './IntradayPrices';
import { KeptClosesChart } from './KeptClosesChart';
import { MarketGapNote } from './MarketGapNote';
import {
  isIntradayRange,
  isSameListing,
  priceLine,
  priceRangesOf,
  rangeChange,
  tradeMarks,
  unitsAt,
} from './marketPrices';
import type { PriceMode, PriceRange } from './marketPrices';
import { OptionTabs } from './OptionTabs';
import { formatPrice } from './portfolioFigures';
import { PriceChange } from './PriceChange';
import { marketQueries } from './queries';
import { ValueChart } from './ValueChart';
import { MARKET_RANGES } from './valueSplit';
import type { PortfolioRange } from './valueSplit';

/** Daily bars up to a year; weekly over five; monthly over its whole life. */
const INTERVALS: Record<PortfolioRange, MarketInterval> = {
  '1M': 'daily',
  '3M': 'daily',
  '6M': 'daily',
  YTD: 'daily',
  '1Y': 'daily',
  '5Y': 'weekly',
  All: 'monthly',
};

type PriceChartProps = {
  /** The closes the broker sent, drawn when market data has none. */
  closes: readonly PortfolioClose[];
  currencyCode: string;
  /**
   * Its ticker and kind, when market data can price it. A kind not known
   * yet (a ticker opened by its address) draws whatever is stored for it.
   */
  listing: { symbol: string; assetType: MarketAssetType | null } | null;
  /** The average cost of the shares held, drawn as a level over 1M and up. */
  averageCost: PortfolioPrice | null;
  /** Its buys and sales, marked on the line. */
  activity: readonly PortfolioActivity[];
};

/**
 * The price from market data (W5.8) over a range: its latest session or
 * five (stocks and ETFs, from IEX), or the close, or the close with
 * dividends put back, over months and years; its change over the range,
 * its buys and sales, and, over months and years, the average cost. Without
 * market data, the closes kept.
 */
export function PriceChart({
  closes,
  currencyCode,
  listing,
  averageCost,
  activity,
}: PriceChartProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const locale = useLocale();
  const [picked, setRange] = useState<PriceRange>('1Y');
  const ranges = priceRangesOf(listing?.assetType ?? null);
  // A kind learnt later (a fund) can take a range away.
  const range = ranges.includes(picked) ? picked : '1Y';
  const [mode, setMode] = useState<PriceMode>('price');
  const dailyRange = isIntradayRange(range) ? null : range;
  const market = useQuery({
    ...marketQueries.history({
      symbol: listing?.symbol ?? '',
      range: MARKET_RANGES[dailyRange ?? '1Y'],
      interval: INTERVALS[dailyRange ?? '1Y'],
    }),
    enabled: listing !== null,
    placeholderData: keepPreviousData,
  });

  const picker = (
    <RangePicker ranges={ranges} range={range} onChange={setRange} isAllMax />
  );
  if (listing && isIntradayRange(range)) {
    return (
      <IntradayPrices
        listing={listing}
        range={range}
        currencyCode={currencyCode}
        // A day's moves are small beside what the shares cost: a level for
        // the cost would stretch the scale until the line is flat.
        averageCost={null}
        picker={picker}
      />
    );
  }

  const history =
    listing &&
    market.data?.kind === 'ready' &&
    (listing.assetType === null ||
      isSameListing(market.data.history, listing.assetType))
      ? market.data.history
      : null;
  if (!history || history.bars.length < 2) {
    if (listing && market.isPending) {
      return (
        <span
          role="status"
          style={{ fontSize: 12, color: theme.pageTextSubdued }}
        >
          <Trans>Loading prices…</Trans>
        </span>
      );
    }
    return (
      <View style={{ gap: 6 }}>
        <KeptClosesChart closes={closes} currencyCode={currencyCode} />
        {listing && market.data?.kind === 'ready' && !history && (
          <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
            {t(
              'Market data knows {{symbol}} as another kind of security, so these are the closes kept.',
              { symbol: listing.symbol },
            )}
          </span>
        )}
        {listing && market.data?.kind === 'none' && (
          <MarketGapNote
            reason={market.data.reason}
            symbol={listing.symbol}
            after={
              closes.length > 0 ? t('These are the closes kept.') : undefined
            }
          />
        )}
      </View>
    );
  }

  const cost =
    mode === 'price' && averageCost?.code === currencyCode ? averageCost : null;
  const { points, scale } = priceLine(
    history.bars,
    mode,
    currencyCode,
    cost?.scale ?? 0,
  );
  const format = (amount: bigint) =>
    formatPrice(
      { code: currencyCode, units: amount.toString(), scale },
      currencyCode,
    );
  const shortDay = (date: string) =>
    monthUtils.format(date, 'MMM d, yyyy', locale);
  // Named by day only: the shares are private, the day is not a figure.
  const marks = tradeMarks(activity, points, record =>
    record.type === 'buy'
      ? t('Bought on {{date}}', { date: shortDay(record.date) })
      : t('Sold on {{date}}', { date: shortDay(record.date) }),
  );
  // The cost is in prices as they were, not adjusted ones.
  const level = cost
    ? { value: unitsAt(cost, scale), label: t('Your average cost') }
    : null;
  const first = points[0];
  const last = points[points.length - 1];

  return (
    <View style={{ gap: 6 }}>
      <PriceChange
        change={rangeChange(history.summary, mode)}
        currencyCode={currencyCode}
        caption={
          mode === 'price'
            ? t('Price change, {{from}} to {{to}}', {
                from: shortDay(first.date),
                to: shortDay(last.date),
              })
            : t('With dividends put back, {{from}} to {{to}}', {
                from: shortDay(first.date),
                to: shortDay(last.date),
              })
        }
      />
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 6,
        }}
      >
        <OptionTabs
          label={t('Price shown')}
          options={[
            { value: 'price', label: t('Price') },
            { value: 'total', label: t('Total return') },
          ]}
          value={mode}
          onChange={setMode}
        />
        {!isNarrowWidth && picker}
      </View>
      <ValueChart
        points={points}
        format={format}
        valueLabel={mode === 'price' ? t('Close') : t('Adjusted close')}
        isPrivateFigure={false}
        level={level}
        marks={marks}
        label={t('{{symbol}} closing price from {{from}} to {{to}}', {
          symbol: history.instrument.symbol,
          from: shortDay(first.date),
          to: shortDay(last.date),
        })}
      />
      {isNarrowWidth && picker}
      <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
        {history.stale
          ? t(
              'Market data, through {{date}}. The provider could not be asked for newer days.',
              { date: shortDay(history.through ?? last.date) },
            )
          : t('Market data, through {{date}}.', {
              date: shortDay(history.through ?? last.date),
            })}
        {marks.length > 0 &&
          ` ${t('Triangles mark your buys (up) and sales (down).')}`}
        {listing?.assetType === 'mutual-fund' &&
          ` ${t('A mutual fund is priced once a day, after the close, so it has no 1D or 5D.')}`}
      </span>
    </View>
  );
}
