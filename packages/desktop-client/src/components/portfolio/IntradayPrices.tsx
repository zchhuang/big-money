import type { ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';
import type {
  MarketAssetType,
  MarketIntraday,
  PortfolioPrice,
} from '@actual-app/core/types/models';
import { keepPreviousData, useQuery } from '@tanstack/react-query';

import { useLocale } from '#hooks/useLocale';

import { MarketGapNote } from './MarketGapNote';
import {
  changeFrom,
  INTRADAY_RANGES,
  intradayLine,
  unitsAt,
} from './marketPrices';
import type { IntradayRange } from './marketPrices';
import { formatPrice } from './portfolioFigures';
import { PriceChange } from './PriceChange';
import { marketQueries } from './queries';
import { ValueChart } from './ValueChart';
import type { ChartAxis } from './ValueChart';

type IntradayPricesProps = {
  listing: { symbol: string; assetType: MarketAssetType | null };
  range: IntradayRange;
  currencyCode: string;
  averageCost: PortfolioPrice | null;
  /** The range picker, under the chart on a phone and beside it otherwise. */
  picker: ReactNode;
};

/** Each whole hour of the viewer's clock inside a session, as a time. */
function wholeHours(opensAt: string, closesAt: string): number[] {
  const hour = new Date(opensAt);
  hour.setMinutes(0, 0, 0);
  const hours: number[] = [];
  const end = Date.parse(closesAt);
  for (let at = hour.getTime() + 60 * 60_000; at <= end; at += 60 * 60_000) {
    hours.push(at);
  }
  return hours;
}

/**
 * The axis of the sessions drawn, put end to end: a tick each hour of one
 * session, in the viewer's own time, or at the opening of each of five,
 * with a line where one session ends and the next begins.
 */
function sessionAxis(
  intraday: MarketIntraday,
  slots: number,
  positions: number[],
  locale: Parameters<typeof monthUtils.format>[2],
  isNarrow: boolean,
): ChartAxis {
  const size = intraday.intervalMinutes * 60_000;
  const isOneSession = intraday.sessions.length === 1;
  const ticks = isOneSession
    ? wholeHours(intraday.sessions[0].opensAt, intraday.sessions[0].closesAt)
        .filter((_, index) => !isNarrow || index % 2 === 1)
        .map(at => ({
          at: (at - Date.parse(intraday.sessions[0].opensAt)) / size,
          label: monthUtils.format(new Date(at), 'h a', locale),
        }))
    : intraday.sessions.map((session, index) => ({
        at: index * slots,
        label: monthUtils.format(new Date(session.opensAt), 'EEE d', locale),
      }));
  return {
    positions,
    domain: [0, intraday.sessions.length * slots],
    ticks,
    dividers: intraday.sessions.slice(1).map((_, index) => (index + 1) * slots),
    pointLabel: point =>
      monthUtils.format(
        new Date(point.date),
        isOneSession ? 'h:mm a' : 'EEE MMM d, h:mm a',
        locale,
      ),
  };
}

/**
 * A stock's or ETF's price over its latest session (1D) or five (5D), from
 * Tiingo's IEX feed, against the close before them, in the viewer's own
 * time. When the key's plan has no intraday prices, or the limit is reached,
 * it says so, and the daily ranges still work.
 */
export function IntradayPrices({
  listing,
  range,
  currencyCode,
  averageCost,
  picker,
}: IntradayPricesProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const locale = useLocale();
  const query = useQuery({
    ...marketQueries.intraday({
      symbol: listing.symbol,
      range: INTRADAY_RANGES[range],
    }),
    placeholderData: keepPreviousData,
  });

  if (query.isPending) {
    return (
      <View style={{ gap: 6 }}>
        <span
          role="status"
          style={{ fontSize: 12, color: theme.pageTextSubdued }}
        >
          <Trans>Loading prices…</Trans>
        </span>
        {picker}
      </View>
    );
  }
  const intraday = query.data?.kind === 'ready' ? query.data.intraday : null;
  const line =
    intraday &&
    intradayLine(
      intraday,
      currencyCode,
      averageCost?.code === currencyCode ? averageCost.scale : 0,
    );
  if (!intraday || !line || line.points.length < 2) {
    return (
      <View style={{ gap: 6 }}>
        <MarketGapNote
          reason={
            query.data?.kind === 'none' ? query.data.reason : 'no-intraday'
          }
          symbol={listing.symbol}
        />
        {picker}
      </View>
    );
  }

  const { points, scale, positions, slots } = line;
  const format = (amount: bigint) =>
    formatPrice(
      { code: currencyCode, units: amount.toString(), scale },
      currencyCode,
    );
  const sessions = intraday.sessions;
  const firstSession = sessions[0];
  const lastSession = sessions[sessions.length - 1];
  const time = (iso: string) =>
    monthUtils.format(new Date(iso), 'h:mm a', locale);
  const day = (date: string) => monthUtils.format(date, 'EEE, MMM d', locale);
  const cost = averageCost?.code === currencyCode ? averageCost : null;
  return (
    <View style={{ gap: 6 }}>
      <PriceChange
        change={changeFrom(intraday.previousClose, intraday.bars.at(-1)?.close)}
        currencyCode={currencyCode}
        caption={
          range === '1D'
            ? t('Since the close before {{day}}', {
                day: day(lastSession.day),
              })
            : t('Over five sessions, since the close before {{day}}', {
                day: day(firstSession.day),
              })
        }
      />
      {!isNarrowWidth && (
        <View style={{ alignItems: 'flex-end' }}>{picker}</View>
      )}
      <ValueChart
        points={points}
        format={format}
        valueLabel={t('Price')}
        isPrivateFigure={false}
        level={
          cost
            ? { value: unitsAt(cost, scale), label: t('Your average cost') }
            : null
        }
        axis={sessionAxis(intraday, slots, positions, locale, isNarrowWidth)}
        label={
          sessions.length === 1
            ? t('{{symbol}} price during the session of {{day}}', {
                symbol: listing.symbol,
                day: day(lastSession.day),
              })
            : t('{{symbol}} price over {{count}} sessions, to {{day}}', {
                symbol: listing.symbol,
                count: sessions.length,
                day: day(lastSession.day),
              })
        }
      />
      {isNarrowWidth && picker}
      <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
        {intraday.isOpen
          ? t('Trading now.')
          : range === '1D'
            ? t('The market is closed. This is the session of {{day}}.', {
                day: day(lastSession.day),
              })
            : t('The market is closed.')}{' '}
        {t(
          'Each session is 9:30 AM to 4:00 PM New York time, {{open}} to {{close}} your time. Prices from IEX, every {{minutes}} minutes.',
          {
            open: time(lastSession.opensAt),
            close: time(lastSession.closesAt),
            minutes: intraday.intervalMinutes,
          },
        )}
        {intraday.stale &&
          ` ${t('The provider could not be asked for newer prices.')}`}
      </span>
    </View>
  );
}
