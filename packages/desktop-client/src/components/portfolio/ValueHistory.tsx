import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';
import type { PortfolioHistoryPoint } from '@actual-app/core/types/models';

import { RangePicker } from '#components/wealth/RangePicker';
import { useLocale } from '#hooks/useLocale';
import { usePrivacyMode } from '#hooks/usePrivacyMode';

import { Amount } from './Amount';
import { ChartKey } from './ChartKey';
import { DayValue } from './DayValue';
import type { PortfolioPosition } from './holdingRows';
import { dayTickers } from './intradayValue';
import type { MoneyFormat, PortfolioCurrency } from './usePortfolioMoney';
import { ValueChart } from './ValueChart';
import {
  DAY_AND_VALUE_RANGES,
  isStale,
  pointsInRange,
  portfolioRangeStart,
  splitChange,
  VALUE_RANGES,
  valuePoints,
} from './valueSplit';
import type { ValueRange } from './valueSplit';

type ValueHistoryProps = {
  points: readonly PortfolioHistoryPoint[];
  /** What is held now, in `currency`: its prices during the day are 1D. */
  positions: readonly PortfolioPosition[];
  currency: PortfolioCurrency;
  money: MoneyFormat;
};

/** The value over time, with how much of its change was put in. */
export function ValueHistory({
  points,
  positions,
  currency,
  money,
}: ValueHistoryProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const locale = useLocale();
  const isPrivate = usePrivacyMode();
  const [range, setRange] = useState<ValueRange | '1D'>('All');

  const first = points.at(0);
  const last = points.at(-1);
  if (!first || !last) return null;
  const day = (date: string) =>
    monthUtils.format(
      date,
      date.slice(0, 4) === last.date.slice(0, 4) ? 'MMM d' : 'MMM d, yyyy',
      locale,
    );
  if (points.length < 2) {
    return (
      <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
        {t(
          'First read on {{date}}. The chart starts with the next day that has a new price.',
          { date: day(first.date) },
        )}
      </span>
    );
  }

  const tickers = dayTickers(positions, currency.code);
  const picker = (
    <RangePicker
      ranges={tickers.length > 0 ? DAY_AND_VALUE_RANGES : VALUE_RANGES}
      range={range}
      onChange={setRange}
    />
  );
  if (range === '1D' && tickers.length > 0) {
    return (
      <DayValue
        tickers={tickers}
        positions={positions}
        currency={currency}
        money={money}
        picker={picker}
      />
    );
  }

  const today = monthUtils.currentDay();
  const valueRange = range === '1D' ? 'All' : range;
  const shown = pointsInRange(points, valueRange, today);
  // On January 1, "YTD" has no day to compare with yet.
  const hasChange = shown.length > 1;
  const split = splitChange(shown);
  const line = valuePoints(shown);
  const value = last.value === null ? null : BigInt(last.value.minor);

  return (
    <View style={{ gap: 10 }}>
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'baseline',
          gap: '4px 18px',
        }}
      >
        {split?.parts && (
          <>
            <span>
              <Trans>From the market</Trans>{' '}
              <Amount
                sum={{ value: split.parts.market, missing: 0 }}
                money={money}
                isChange
              />
            </span>
            <span>
              {split.parts.added < 0n ? (
                <Trans>You took out</Trans>
              ) : (
                <Trans>You added</Trans>
              )}{' '}
              <Amount
                sum={{
                  value:
                    split.parts.added < 0n
                      ? -split.parts.added
                      : split.parts.added,
                  missing: 0,
                }}
                money={money}
              />
            </span>
            {split.parts.started !== 0n && (
              <span>
                <Trans>Accounts connected</Trans>{' '}
                <Amount
                  sum={{ value: split.parts.started, missing: 0 }}
                  money={money}
                />
              </span>
            )}
          </>
        )}
        {split && (
          <span style={{ color: theme.pageTextSubdued }}>
            {!split.parts && t('How much of the change you added is unknown')}{' '}
            {split.to === last.date
              ? t('since {{date}}', { date: day(split.from) })
              : t('{{from}} to {{to}}', {
                  from: day(split.from),
                  to: day(split.to),
                })}
          </span>
        )}
        {!isNarrowWidth && <View style={{ marginLeft: 'auto' }}>{picker}</View>}
      </View>
      {isStale(last.date, today) && (
        <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
          {t('The last read was on {{date}}; nothing newer is known.', {
            date: day(last.date),
          })}
        </span>
      )}
      {hasChange ? (
        <ValueChart
          points={line}
          format={money}
          putInLabel={t('What you put in')}
          isPutInJoined
          label={
            isPrivate || value === null
              ? t('Value since {{date}}', { date: day(shown[0].date) })
              : t('Value since {{date}}, now {{amount}}', {
                  date: day(shown[0].date),
                  amount: money(value),
                })
          }
        />
      ) : (
        <span style={{ color: theme.pageTextSubdued }}>
          {t(
            'No new value after {{date}} yet. A longer range shows what came before.',
            { date: day(portfolioRangeStart(valueRange, today, first.date)) },
          )}
        </span>
      )}
      {isNarrowWidth && picker}
      {line.some(({ isPartial }) => isPartial) && (
        <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
          {t(
            'Days when a holding had no value are left out of the line, so a missing price is not drawn as a drop.',
          )}
        </span>
      )}
      {hasChange && (
        <View
          style={{
            flexDirection: isNarrowWidth ? 'column' : 'row',
            gap: isNarrowWidth ? 4 : 20,
            fontSize: 12,
            color: theme.pageTextSubdued,
          }}
        >
          <ChartKey>
            <Trans>Value</Trans>
          </ChartKey>
          <ChartKey isDashed>
            <Trans>
              What you put in: the starting value plus money added, less money
              taken out
            </Trans>
          </ChartKey>
        </View>
      )}
    </View>
  );
}
