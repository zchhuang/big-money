import { useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import {
  Bar,
  ComposedChart,
  Line,
  ReferenceLine,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { BarShapeProps } from 'recharts';

import { useRechartsAnimation } from '#components/reports/chart-theme';
import { Container } from '#components/reports/Container';

import { Swatch } from './Swatch';

export type StackedSeries = { key: string; label: string; color: string };

export type StackedMonth = {
  /** Unique, and in order: YYYY-MM. */
  month: string;
  /** Under the bar. */
  tick: string;
  /** Names the month in full. */
  title: string;
  /** By series key; null is not known, and draws nothing. */
  values: Record<string, number | null>;
  total: number | null;
  /** The total leaves something out that a later month counts. */
  isPartial: boolean;
  /** What else to know about the month's figures. */
  note?: string;
};

type StackedMonthsChartProps = {
  months: StackedMonth[];
  /** Stacked outward from zero, in this order, in every month. */
  series: StackedSeries[];
  totalLabel: string;
  partialLabel: string;
  formatValue: (value: number) => string;
  height: number;
  /** The chart in a sentence, for assistive technology. */
  label: string;
};

// A strip of ground between two segments: their colors alone can be hard to
// tell apart. The thinnest segment still shows.
const GAP = 2;
const MIN_SEGMENT = 1.5;

function Segment({ x, y, width, height, fill }: BarShapeProps) {
  const full = Math.abs(Number(height));
  if (!Number.isFinite(full) || full === 0) return null;
  const drawn = Math.max(full - GAP, MIN_SEGMENT);
  const top = Math.min(Number(y), Number(y) + Number(height));
  return (
    <rect
      x={Number(x)}
      y={top + (full - drawn) / 2}
      width={Number(width)}
      height={drawn}
      fill={fill}
    />
  );
}

/**
 * One bar a month, stacked above and below zero, with the total as a line.
 * The line is dashed while the total leaves something out. Every value is in
 * the tooltip; pair the chart with a table of them.
 */
export function StackedMonthsChart({
  months,
  series,
  totalLabel,
  partialLabel,
  formatValue,
  height,
  label,
}: StackedMonthsChartProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const animationProps = useRechartsAnimation({ animationDuration: 300 });
  const last = months.at(-1);
  if (!last) return null;

  const data = months.map((entry, index) => ({
    ...entry,
    whole: entry.isPartial ? null : entry.total,
    // Runs on to the first whole month, so the step up to it is dashed.
    partial:
      entry.isPartial || months[index - 1]?.isPartial ? entry.total : null,
  }));
  const dots = months.length <= 24;

  return (
    <View role="img" aria-label={label}>
      <Container style={{ height }}>
        {(width, chartHeight) => (
          <ComposedChart
            width={width}
            height={chartHeight}
            data={data}
            stackOffset="sign"
            barCategoryGap="26%"
            margin={{ top: 12, right: 4, bottom: 0, left: 4 }}
            accessibilityLayer={false}
          >
            <XAxis
              dataKey="month"
              tickFormatter={(_, index: number) => months[index]?.tick ?? ''}
              interval="equidistantPreserveStart"
              tick={{ fill: theme.pageTextSubdued }}
              tickLine={false}
              axisLine={false}
            />
            <YAxis hide domain={['auto', 'auto']} />
            <Tooltip
              isAnimationActive={false}
              cursor={{ fill: theme.tableRowBackgroundHover }}
              content={({ active, payload }) => {
                const entry = payload?.[0]?.payload as StackedMonth | undefined;
                if (!active || !entry) return null;
                return (
                  <View
                    data-testid="month-figures"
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
                      {entry.title}
                    </span>
                    {[
                      ...series.map(({ key, label: name, color }) => ({
                        name,
                        color,
                        value: entry.values[key],
                      })),
                      { name: totalLabel, color: null, value: entry.total },
                    ].map(({ name, color, value }) => (
                      <View
                        key={name}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 6,
                          fontWeight: color === null ? 600 : undefined,
                        }}
                      >
                        {color !== null && <Swatch color={color} />}
                        <span style={{ flex: 1, paddingRight: 12 }}>
                          {name}
                        </span>
                        <span
                          style={{
                            ...styles.tnum,
                          }}
                        >
                          {value === null || value === undefined
                            ? t('unknown')
                            : formatValue(value)}
                        </span>
                      </View>
                    ))}
                    {entry.isPartial && (
                      <span style={{ color: theme.pageTextSubdued }}>
                        {partialLabel}
                      </span>
                    )}
                    {entry.note && (
                      <span style={{ color: theme.pageTextSubdued }}>
                        {entry.note}
                      </span>
                    )}
                  </View>
                );
              }}
            />
            {series.map(({ key, color }) => (
              <Bar
                key={key}
                dataKey={entry => entry.values[key]}
                stackId="month"
                fill={color}
                maxBarSize={isNarrowWidth ? 36 : 72}
                shape={Segment}
                {...animationProps}
              />
            ))}
            <ReferenceLine y={0} stroke={theme.pageTextSubdued} />
            {(['partial', 'whole'] as const).map(key => {
              const stroke =
                key === 'whole' ? theme.pageText : theme.pageTextSubdued;
              return (
                <Line
                  key={key}
                  type="linear"
                  dataKey={key}
                  stroke={stroke}
                  strokeWidth={2}
                  strokeDasharray={key === 'partial' ? '4 4' : undefined}
                  dot={
                    dots && {
                      r: 4,
                      fill: stroke,
                      stroke: theme.tableBackground,
                      strokeWidth: 2,
                      strokeDasharray: 'none',
                    }
                  }
                  activeDot={false}
                  {...animationProps}
                />
              );
            })}
          </ComposedChart>
        )}
      </Container>
    </View>
  );
}
