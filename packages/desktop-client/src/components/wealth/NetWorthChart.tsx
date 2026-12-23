import { useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';
import type {
  WealthPoint,
  WealthSeries,
} from '@actual-app/core/shared/wealth/wealthModel';
import { css } from '@emotion/css';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceDot,
  ReferenceLine,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import { FinancialText } from '#components/FinancialText';
import { useRechartsAnimation } from '#components/reports/chart-theme';
import { Container } from '#components/reports/Container';
import { useFormat } from '#hooks/useFormat';
import { useLocale } from '#hooks/useLocale';
import { usePrivacyMode } from '#hooks/usePrivacyMode';
import { useWideLayout } from '#hooks/useWideLayout';

import { ChangeFigure } from './ChangeFigure';
import { withMinus } from './wealthLabels';

// Recharts hides the ring of the chart, which takes the arrow keys.
const focusRing = css({
  '& svg[role="application"]:focus-visible': {
    outline: `2px solid ${theme.brand} !important`,
    outlineOffset: -2,
  },
});

type ChartPoint = {
  date: string;
  /** The day as a time, so days keep their distance on the axis. */
  time: number;
  value: number;
  change: number | null;
  whole: number | null;
  partial: number | null;
};

// The partial line runs on to the first whole point, so the step where the
// last account was added belongs to it and not to the solid line.
function toChartPoints(points: readonly WealthPoint[]): ChartPoint[] {
  return points.map(({ date, value, change, isPartial }, index) => ({
    date,
    time: monthUtils.parseDate(date).getTime(),
    value,
    change,
    whole: isPartial ? null : value,
    partial: isPartial || points[index - 1]?.isPartial ? value : null,
  }));
}

// So few points are days one can tell apart: each has a dot and its own label.
const FEW_POINTS = 8;

/** Up to `count` evenly spaced times, first and last included. */
function spacedTimes(points: readonly ChartPoint[], count: number) {
  if (points.length <= FEW_POINTS) {
    const gaps = Math.min(count, points.length) - 1;
    return Array.from(
      { length: gaps + 1 },
      (_, i) => points[Math.round(((points.length - 1) * i) / gaps)].time,
    );
  }
  const first = points[0].time;
  const last = points[points.length - 1].time;
  const steps = Math.min(count, points.length) - 1;
  return steps < 1
    ? [first]
    : Array.from(
        { length: steps + 1 },
        (_, i) => first + ((last - first) * i) / steps,
      );
}

type NetWorthChartProps = {
  series: WealthSeries;
  /** The chart in a sentence, for assistive technology. */
  label: string;
};

/**
 * Net worth as one line; the arrow keys step through its days. Dashed while
 * an account was still to be counted, so a total that leaves something out
 * never looks like the whole.
 */
export function NetWorthChart({ series, label }: NetWorthChartProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const { isWide } = useWideLayout();
  const format = useFormat();
  const locale = useLocale();
  const isPrivate = usePrivacyMode();
  const animationProps = useRechartsAnimation({ animationDuration: 300 });
  const points = toChartPoints(series.points);
  if (points.length < 2) return null;

  const first = points[0];
  const last = points[points.length - 1];
  const span = last.time - first.time;
  const tickFormat = span > 200 * 86_400_000 ? "MMM ''yy" : 'MMM d';
  const formatTick = (time: number) =>
    monthUtils.format(new Date(time), tickFormat, locale);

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
      <Container
        style={{
          height: isNarrowWidth ? 180 : isWide ? 340 : 230,
        }}
      >
        {(width, height) => (
          <LineChart
            width={width}
            height={height}
            data={points}
            margin={{ top: 16, right: 28, bottom: 4, left: 4 }}
            accessibilityLayer
          >
            <CartesianGrid vertical={false} />
            <XAxis
              dataKey="time"
              type="number"
              domain={['dataMin', 'dataMax']}
              ticks={spacedTimes(
                points,
                isNarrowWidth ? 3 : points.length <= FEW_POINTS ? 8 : 7,
              )}
              tickFormatter={formatTick}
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
                  : withMinus(format(value, 'financial-no-decimals'))
              }
              tick={{ fill: theme.pageTextSubdued }}
              tickLine={false}
              axisLine={false}
            />
            <Tooltip
              isAnimationActive={false}
              cursor={{ stroke: theme.pageTextSubdued }}
              content={({ active, payload }) => {
                const point = payload?.[0]?.payload as ChartPoint | undefined;
                if (!active || !point) return null;
                const index = points.indexOf(point);
                const days =
                  index > 0
                    ? monthUtils.differenceInCalendarDays(
                        point.date,
                        points[index - 1].date,
                      )
                    : 0;
                const joined = series.joins.find(
                  join => join.date === point.date,
                );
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
                    <FinancialText>
                      {isPrivate
                        ? '…'
                        : withMinus(format(point.value, 'financial'))}
                    </FinancialText>
                    {point.change !== null && (
                      <View
                        style={{
                          flexDirection: 'row',
                          alignItems: 'baseline',
                          gap: 4,
                        }}
                      >
                        <ChangeFigure amount={point.change} />
                        <span style={{ color: theme.pageTextSubdued }}>
                          {days === 1
                            ? t('that day')
                            : t('in {{count}} days', { count: days })}
                        </span>
                      </View>
                    )}
                    {point.whole === null && (
                      <span style={{ color: theme.pageTextSubdued }}>
                        {t('before every account counted')}
                      </span>
                    )}
                    {joined && (
                      <span style={{ color: theme.pageTextSubdued }}>
                        {t('counted from here: {{names}}', {
                          names: joined.names.join(', '),
                        })}
                      </span>
                    )}
                  </View>
                );
              }}
            />
            {series.joins.map(join => (
              <ReferenceLine
                key={join.date}
                x={monthUtils.parseDate(join.date).getTime()}
                stroke={theme.pageTextSubdued}
                strokeDasharray="2 4"
              />
            ))}
            <Line
              dataKey="partial"
              stroke={theme.pageTextSubdued}
              strokeWidth={1.5}
              strokeDasharray="4 4"
              dot={false}
              activeDot={{ r: 3 }}
              {...animationProps}
            />
            <Line
              dataKey="whole"
              stroke={theme.pageText}
              strokeWidth={2}
              dot={
                points.length <= FEW_POINTS && {
                  r: 3,
                  fill: theme.pageText,
                  stroke: 'none',
                }
              }
              activeDot={{ r: 4 }}
              {...animationProps}
            />
            <ReferenceDot
              x={last.time}
              y={last.value}
              r={4}
              fill={theme.pageText}
              stroke="none"
            />
          </LineChart>
        )}
      </Container>
    </View>
  );
}
