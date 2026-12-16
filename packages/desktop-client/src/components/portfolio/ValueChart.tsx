import { useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';
import { css } from '@emotion/css';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceDot,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import { FinancialText } from '#components/FinancialText';
import { useRechartsAnimation } from '#components/reports/chart-theme';
import { Container } from '#components/reports/Container';
import { useLocale } from '#hooks/useLocale';
import { usePrivacyMode } from '#hooks/usePrivacyMode';
import { useWideLayout } from '#hooks/useWideLayout';

import type { MoneyFormat } from './usePortfolioMoney';
import type { ValuePoint } from './valueSplit';

// Recharts hides the ring of the chart, which takes the arrow keys.
const focusRing = css({
  '& svg[role="application"]:focus-visible': {
    outline: `2px solid ${theme.brand} !important`,
    outlineOffset: -2,
  },
});

const DAY = 86_400_000;
// With this few days the line is hard to see: each one is a dot too.
const FEW_POINTS = 10;

type ValueChartProps = {
  points: readonly ValuePoint[];
  money: MoneyFormat;
  /** What the dashed line is, in the tooltip. */
  putInLabel: string;
  /**
   * Draws the dashed line across days it is not known for. Money put in is
   * counted over them; a cost nobody sent is a gap.
   */
  isPutInJoined?: boolean;
  /** The chart in a sentence, for assistive technology. */
  label: string;
};

/**
 * What the holdings were worth, over what was put in. A day whose value is
 * not known leaves a gap, in the dashed line too unless `isPutInJoined`. It is
 * not drawn before the first day it is known for, or after the last.
 */
export function ValueChart({
  points,
  money,
  putInLabel,
  isPutInJoined = false,
  label,
}: ValueChartProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const { isWide } = useWideLayout();
  const locale = useLocale();
  const isPrivate = usePrivacyMode();
  const animationProps = useRechartsAnimation({ animationDuration: 300 });
  if (points.length < 2) return null;

  const data = points.map(point => ({
    date: point.date,
    time: monthUtils.parseDate(point.date).getTime(),
    // For drawing only; every figure shown comes from the exact amounts.
    value: point.value === null ? null : Number(point.value),
    putIn: point.putIn === null ? null : Number(point.putIn),
    exact: point,
  }));
  const first = data[0];
  const last = data[data.length - 1];
  const span = last.time - first.time;
  const tickFormat = span > 400 * DAY ? "MMM ''yy" : 'MMM d';
  const tickCount = Math.min(isNarrowWidth ? 3 : 7, Math.round(span / DAY) + 1);
  const ticks = Array.from(
    { length: tickCount },
    (_, index) => first.time + (span * index) / Math.max(tickCount - 1, 1),
  );

  return (
    <View
      className={focusRing}
      role="group"
      aria-label={label}
      style={{
        borderTop: `1px solid ${theme.tableBorder}`,
        borderBottom: `1px solid ${theme.tableBorder}`,
      }}
    >
      <Container style={{ height: isNarrowWidth ? 180 : isWide ? 340 : 230 }}>
        {(width, height) => (
          <LineChart
            width={width}
            height={height}
            data={data}
            margin={{ top: 16, right: 28, bottom: 4, left: 4 }}
            accessibilityLayer
          >
            <CartesianGrid vertical={false} />
            <XAxis
              dataKey="time"
              type="number"
              domain={['dataMin', 'dataMax']}
              ticks={ticks}
              tickFormatter={(time: number) =>
                monthUtils.format(new Date(time), tickFormat, locale)
              }
              interval="preserveStartEnd"
              tick={{ fill: theme.pageTextSubdued }}
              tickLine={false}
              axisLine={false}
            />
            <YAxis
              domain={['auto', 'auto']}
              tickCount={4}
              width={isNarrowWidth ? 62 : 76}
              tickFormatter={(value: number) =>
                isPrivate
                  ? '…'
                  : money(BigInt(Math.round(value)), { whole: true })
              }
              tick={{ fill: theme.pageTextSubdued }}
              tickLine={false}
              axisLine={false}
            />
            <Tooltip
              isAnimationActive={false}
              cursor={{ stroke: theme.pageTextSubdued }}
              content={({ active, payload }) => {
                const point = (
                  payload?.[0]?.payload as (typeof data)[number] | undefined
                )?.exact;
                if (!active || !point) return null;
                return (
                  <View
                    role="status"
                    style={{
                      gap: 2,
                      padding: '8px 10px',
                      fontSize: 12,
                      borderRadius: 6,
                      border: `1px solid ${theme.tableBorder}`,
                      boxShadow: styles.popoverShadow,
                      backgroundColor: theme.menuBackground,
                      color: theme.menuItemText,
                    }}
                  >
                    <span style={{ color: theme.pageTextSubdued }}>
                      {monthUtils.format(point.date, 'MMM d, yyyy', locale)}
                    </span>
                    {[
                      { name: t('Value'), amount: point.value },
                      { name: putInLabel, amount: point.putIn },
                    ].map(({ name, amount }) => (
                      <View
                        key={name}
                        style={{
                          flexDirection: 'row',
                          justifyContent: 'space-between',
                          gap: 14,
                        }}
                      >
                        <span>{name}</span>
                        <FinancialText>
                          {amount === null
                            ? t('unknown')
                            : isPrivate
                              ? '…'
                              : money(amount)}
                        </FinancialText>
                      </View>
                    ))}
                  </View>
                );
              }}
            />
            <Line
              dataKey="putIn"
              type="stepAfter"
              stroke={theme.pageTextSubdued}
              strokeWidth={1.5}
              strokeDasharray="4 4"
              dot={false}
              connectNulls={isPutInJoined}
              activeDot={{ r: 3 }}
              {...animationProps}
            />
            <Line
              dataKey="value"
              stroke={theme.pageText}
              strokeWidth={2}
              dot={
                data.length <= FEW_POINTS && {
                  r: 3,
                  fill: theme.pageText,
                  strokeWidth: 0,
                }
              }
              activeDot={{ r: 4 }}
              {...animationProps}
            />
            {last.value !== null && (
              <ReferenceDot
                x={last.time}
                y={last.value}
                r={4}
                fill={theme.pageText}
                stroke="none"
              />
            )}
          </LineChart>
        )}
      </Container>
    </View>
  );
}
