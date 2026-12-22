import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';
import type { PortfolioHoldingHistory } from '@actual-app/core/types/models';

import { RangePicker } from '#components/wealth/RangePicker';
import { useLocale } from '#hooks/useLocale';

import { ChartKey } from './ChartKey';
import type { MoneyFormat } from './usePortfolioMoney';
import { ValueChart } from './ValueChart';
import { isStale, pointsInRange, PORTFOLIO_RANGES } from './valueSplit';
import type { PortfolioRange } from './valueSplit';

// Until it has this many days, the page says why the line is short.
const FIRST_DAYS = 10;

type HoldingHistoryProps = {
  points: PortfolioHoldingHistory['points'];
  money: MoneyFormat;
  /**
   * The value before the first read was worked out from the trades and the
   * market's closes, from `from`; null when it is only what was read.
   */
  market?: { from: string; isCutBySplit: boolean } | null;
  /** Why the days before the first read are not drawn, when they could be. */
  note?: string | null;
};

/** What the shares held were worth each day, over what they cost. */
export function HoldingHistory({
  points,
  money,
  market = null,
  note = null,
}: HoldingHistoryProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const locale = useLocale();
  const [range, setRange] = useState<PortfolioRange>('All');

  const first = points.at(0);
  const last = points.at(-1);
  if (!first || !last) return null;
  const since = monthUtils.format(first.date, 'MMM d, yyyy', locale);
  const today = monthUtils.currentDay();
  const shown = pointsInRange(points, range, today);
  const hasValue = shown.some(({ value }) => value !== null);
  const hasCost = shown.some(({ cost }) => cost !== null);
  const picker = points.length > 1 && (
    <RangePicker ranges={PORTFOLIO_RANGES} range={range} onChange={setRange} />
  );
  return (
    <View role="region" aria-label={t('Value over time')} style={{ gap: 10 }}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'baseline',
          justifyContent: 'space-between',
        }}
      >
        <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>
          <Trans>Value over time</Trans>
        </h2>
        {!isNarrowWidth && picker}
      </View>
      {market !== null && (
        <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
          {market.isCutBySplit
            ? t(
                'From {{date}}, each day is the shares your trades show times the market close. The market shows a split just before, which no trade explains, so the line starts there.',
                { date: monthUtils.format(market.from, 'MMM d, yyyy', locale) },
              )
            : t(
                'From {{date}}, each day is the shares your trades show times the market close. Cost is drawn from the days it was read.',
                { date: monthUtils.format(market.from, 'MMM d, yyyy', locale) },
              )}
        </span>
      )}
      {note !== null && (
        <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
          {note}
        </span>
      )}
      {market === null && points.length < FIRST_DAYS && (
        <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
          {points.length === 1
            ? t(
                'First read on {{date}}. The chart starts with the next day that has a new price.',
                { date: since },
              )
            : t('Values are kept from {{date}}, the first day this was read.', {
                date: since,
              })}
        </span>
      )}
      {isStale(last.date, today) && (
        <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
          {t('The last read was on {{date}}; nothing newer is known.', {
            date: monthUtils.format(last.date, 'MMM d, yyyy', locale),
          })}
        </span>
      )}
      <ValueChart
        points={shown.map(({ date, value, cost }) => ({
          date,
          value: value && BigInt(value.minor),
          putIn: cost && BigInt(cost.minor),
        }))}
        format={money}
        putInLabel={t('Cost')}
        isPutInJoined={market !== null}
        label={t('Value and cost since {{date}}', { date: since })}
      />
      {isNarrowWidth && picker}
      {shown.length > 1 && (hasValue || hasCost) && (
        <View
          style={{
            flexDirection: isNarrowWidth ? 'column' : 'row',
            gap: isNarrowWidth ? 4 : 20,
            fontSize: 12,
            color: theme.pageTextSubdued,
          }}
        >
          {hasValue && (
            <ChartKey>
              <Trans>Value of the shares held that day</Trans>
            </ChartKey>
          )}
          {hasCost && (
            <ChartKey isDashed>
              <Trans>What those shares cost</Trans>
            </ChartKey>
          )}
        </View>
      )}
    </View>
  );
}
