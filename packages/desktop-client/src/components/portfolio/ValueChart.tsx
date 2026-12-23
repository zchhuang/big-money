import { Trans, useTranslation } from 'react-i18next';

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
  ReferenceLine,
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

import type { ChartMark, ValuePoint } from './valueSplit';

// Recharts hides the ring of the chart, which takes the arrow keys.
const focusRing = css({
  '& svg[role="application"]:focus-visible': {
    outline: `2px solid ${theme.brand} !important`,
    outlineOffset: -2,
  },
});

// With this few days the line is hard to see: each one is a dot too.
const FEW_POINTS = 10;

/** A figure of the chart, as its own exact amount. */
export type ChartFormat = (
  amount: bigint,
  options?: { whole?: boolean },
) => string;

/**
 * An axis other than days, such as trading sessions put end to end: where
 * each point sits, the ticks and their labels, lines drawn across (where a
 * session ends), and how the tooltip names a point.
 */
export type ChartAxis = {
  positions: readonly number[];
  domain: [number, number];
  ticks: ReadonlyArray<{ at: number; label: string }>;
  dividers?: readonly number[];
  pointLabel: (point: ValuePoint) => string;
};

type ValueChartProps = {
  points: readonly ValuePoint[];
  format: ChartFormat;
  /** What the solid line is, in the tooltip. */
  valueLabel?: string;
  /** What the dashed line is, in the tooltip. Without it there is none. */
  putInLabel?: string;
  /**
   * Draws the dashed line across days it is not known for. Money put in is
   * counted over them; a cost nobody sent is a gap.
   */
  isPutInJoined?: boolean;
  /** The chart in a sentence, for assistive technology. */
  label: string;
  /** Its figures are hidden in privacy mode, as amounts the user holds. */
  isPrivateFigure?: boolean;
  /**
   * A level drawn across the chart, dashed, such as the average cost. It is
   * the user's own figure, so privacy mode hides it.
   */
  level?: { value: bigint; label: string } | null;
  /**
   * Days marked on the line: a triangle up for a buy, down for a sale, each
   * named in the tooltip. A day with no point is not marked.
   */
  marks?: readonly ChartMark[];
  /** Without it, the axis is days, with a tick on whole days. */
  axis?: ChartAxis;
};

/** A small triangle for a buy (up) or a sale (down), at the point. */
function markShape(kind: ChartMark['kind']) {
  return function MarkShape({ cx, cy }: { cx?: number; cy?: number }) {
    if (cx === undefined || cy === undefined) return <g />;
    const side = 7;
    const points =
      kind === 'buy'
        ? `${cx},${cy + 4} ${cx - side / 2},${cy + 4 + side} ${cx + side / 2},${cy + 4 + side}`
        : `${cx},${cy - 4} ${cx - side / 2},${cy - 4 - side} ${cx + side / 2},${cy - 4 - side}`;
    return (
      <polygon
        className={`chart-mark-${kind}`}
        points={points}
        fill={kind === 'buy' ? theme.pageText : 'none'}
        stroke={theme.pageText}
        strokeWidth={1.2}
      />
    );
  };
}

/**
 * Up to `count` ticks from the first day to the last, each on a whole day.
 * Days are counted by date, so a change of clocks moves none of them.
 */
function dayTicks(first: string, last: string, count: number) {
  const days = monthUtils.differenceInCalendarDays(last, first);
  const steps = Math.max(Math.min(count, days + 1) - 1, 1);
  const offsets = new Set(
    Array.from({ length: steps + 1 }, (_, index) =>
      Math.round((days * index) / steps),
    ),
  );
  return [...offsets].map(offset =>
    monthUtils.parseDate(monthUtils.addDays(first, offset)).getTime(),
  );
}

/**
 * What the holdings were worth, over what was put in. A day whose value is
 * not known leaves a gap, in the dashed line too unless `isPutInJoined`. It is
 * not drawn before the first day it is known for, or after the last. A known
 * day between two gaps is a dot. With nothing known, it says so.
 */
export function ValueChart({
  points,
  format,
  valueLabel,
  putInLabel,
  isPutInJoined = false,
  label,
  isPrivateFigure = true,
  level = null,
  marks = [],
  axis,
}: ValueChartProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const { isWide } = useWideLayout();
  const locale = useLocale();
  const isPrivacyMode = usePrivacyMode();
  const isPrivate = isPrivacyMode && isPrivateFigure;
  const animationProps = useRechartsAnimation({ animationDuration: 300 });
  if (points.length < 2) return null;
  if (points.every(({ value, putIn }) => value === null && putIn === null)) {
    return (
      <span
        role="note"
        style={{ fontSize: 12, color: theme.pageTextSubdued, padding: '8px 0' }}
      >
        <Trans>No day in this range has a known value to draw.</Trans>
      </span>
    );
  }

  const data = points.map((point, index) => ({
    date: point.date,
    time: axis
      ? (axis.positions[index] ?? index)
      : monthUtils.parseDate(point.date).getTime(),
    // For drawing only; every figure shown comes from the exact amounts.
    value: point.value === null ? null : Number(point.value),
    putIn: point.putIn === null ? null : Number(point.putIn),
    exact: point,
  }));
  const first = data[0];
  const last = data[data.length - 1];
  const tickFormat =
    monthUtils.differenceInCalendarDays(last.date, first.date) > 400
      ? "MMM ''yy"
      : 'MMM d';
  const isWeek =
    monthUtils.differenceInCalendarDays(last.date, first.date) <= 7;
  // A week names each of its days.
  const ticks = axis
    ? axis.ticks.map(({ at }) => at)
    : dayTicks(first.date, last.date, isNarrowWidth ? 3 : isWeek ? 8 : 7);
  const tickLabels = new Map(axis?.ticks.map(({ at, label }) => [at, label]));
  // A known day with no known day beside it has no line to be on.
  const isAlone = (index: number) =>
    data[index]?.value !== null &&
    (data[index - 1]?.value ?? null) === null &&
    (data[index + 1]?.value ?? null) === null;
  const hasDots = data.length <= FEW_POINTS;
  const byDate = new Map(data.map(entry => [entry.date, entry]));
  const markLabels = new Map<string, string[]>();
  for (const mark of marks) {
    markLabels.set(mark.date, [
      ...(markLabels.get(mark.date) ?? []),
      mark.label,
    ]);
  }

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
            {axis?.dividers?.map(at => (
              <ReferenceLine
                key={`divider-${at}`}
                x={at}
                stroke={theme.tableBorder}
              />
            ))}
            <XAxis
              dataKey="time"
              type="number"
              domain={axis ? axis.domain : ['dataMin', 'dataMax']}
              ticks={ticks}
              tickFormatter={(time: number) =>
                axis
                  ? (tickLabels.get(time) ?? '')
                  : monthUtils.format(new Date(time), tickFormat, locale)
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
                  : format(BigInt(Math.round(value)), { whole: true })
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
                      {axis
                        ? axis.pointLabel(point)
                        : monthUtils.format(point.date, 'MMM d, yyyy', locale)}
                    </span>
                    {[
                      { name: valueLabel ?? t('Value'), amount: point.value },
                      ...(putInLabel === undefined
                        ? []
                        : [{ name: putInLabel, amount: point.putIn }]),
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
                              : format(amount)}
                        </FinancialText>
                      </View>
                    ))}
                    {(markLabels.get(point.date) ?? []).map(text => (
                      <span key={text}>{text}</span>
                    ))}
                    {point.isPartial && (
                      <span style={{ color: theme.pageTextSubdued }}>
                        <Trans>A holding had no value this day.</Trans>
                      </span>
                    )}
                  </View>
                );
              }}
            />
            {putInLabel !== undefined && (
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
            )}
            <Line
              dataKey="value"
              stroke={theme.pageText}
              strokeWidth={2}
              dot={({ index, cx, cy }) => (
                <circle
                  key={index}
                  className="value-dot"
                  cx={cx}
                  cy={cy}
                  r={3}
                  fill={theme.pageText}
                  visibility={hasDots || isAlone(index) ? 'visible' : 'hidden'}
                />
              )}
              activeDot={{ r: 4 }}
              {...animationProps}
            />
            {/* A level of the user's own, such as their cost, is theirs. */}
            {level && !isPrivacyMode && (
              <ReferenceLine
                y={Number(level.value)}
                stroke={theme.pageTextSubdued}
                strokeDasharray="2 4"
                ifOverflow="extendDomain"
                label={{
                  value: level.label,
                  position: 'insideTopLeft',
                  fill: theme.pageTextSubdued,
                  fontSize: 11,
                }}
              />
            )}
            {marks.flatMap(mark => {
              const at = byDate.get(mark.date);
              return at && at.value !== null
                ? [
                    <ReferenceDot
                      key={`${mark.date}:${mark.kind}`}
                      x={at.time}
                      y={at.value}
                      r={0}
                      shape={markShape(mark.kind)}
                    />,
                  ]
                : [];
            })}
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
