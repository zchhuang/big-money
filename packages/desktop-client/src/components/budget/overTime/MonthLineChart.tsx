import { Trans, useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type {
  MonthLine,
  MonthLineDay,
} from '@actual-app/core/shared/budget-month-line';
import * as monthUtils from '@actual-app/core/shared/months';
import { css } from '@emotion/css';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceArea,
  ReferenceDot,
  ReferenceLine,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import { useRechartsAnimation } from '#components/reports/chart-theme';
import { Container } from '#components/reports/Container';
import type { ExpectedRow } from '#components/schedules/expectedRows';
import { getStateColor } from '#components/schedules/scheduleColors';
import { useScheduleText } from '#components/schedules/useScheduleText';
import { useLocale } from '#hooks/useLocale';
import { changeColor } from '#util/moneyColor';

import { Amount } from './Amount';
import { spreadLabels } from './spreadLabels';

const MARGIN = { top: 12, right: 8, bottom: 4, left: 2 };
const AXIS_HEIGHT = 26;
const LABEL_HEIGHT = 34;

// Recharts hides the ring of the chart, which takes the arrow keys.
const focusRing = css({
  '& svg[role="application"]:focus-visible': {
    outline: `2px solid ${theme.brand} !important`,
    outlineOffset: -2,
  },
});

type MonthLineChartProps = {
  line: MonthLine;
  due: ExpectedRow[];
  height: number;
};

/**
 * The month as a line: solid is spent, dotted adds the bills to come, dashed is
 * the budget and the thin one a usual month. Each is named with its figure.
 */
export function MonthLineChart({ line, due, height }: MonthLineChartProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const locale = useLocale();
  const text = useScheduleText(monthUtils.currentDay());
  const animationProps = useRechartsAnimation({ animationDuration: 300 });
  const { month, days, today, when, budgeted, usual, left } = line;

  const length = days.length - 1;
  const hasBudget = budgeted > 0;
  const end = budgeted - left;
  const values = days.flatMap(day =>
    [day.spent, day.expected, day.usual].filter(value => value != null),
  );
  const top = Math.max(budgeted, 100, ...values) * 1.06;
  const bottom = Math.min(0, ...values);

  // Several bills on a day share a dot, in the color of the first.
  const dots = new Map<number, ExpectedRow[]>();
  for (const row of due) {
    const { date } = row.occurrences[0];
    const day = Math.max(
      today,
      date.startsWith(month) ? monthUtils.getDay(date) : 0,
    );
    dots.set(day, [...(dots.get(day) ?? []), row]);
  }

  const ends = [
    {
      key: 'spent',
      name:
        line.due.count > 0
          ? t('After bills')
          : when === 'past'
            ? t('Spent')
            : t('Spent so far'),
      value: end,
      dash: line.due.count > 0 ? ('dotted' as const) : ('solid' as const),
      color: theme.pageText,
    },
    ...(hasBudget
      ? [
          {
            key: 'budget',
            name: t('Budget'),
            value: budgeted,
            dash: 'dashed' as const,
            color: theme.pageText,
          },
        ]
      : []),
    ...(usual != null
      ? [
          {
            key: 'usual',
            name: t('Usual month'),
            value: usual,
            dash: 'solid' as const,
            color: theme.pageTextSubdued,
          },
        ]
      : []),
  ];
  const plotHeight = height - MARGIN.top - MARGIN.bottom - AXIS_HEIGHT;
  const toY = (value: number) =>
    MARGIN.top + ((top - value) / (top - bottom)) * plotHeight;
  const labels = spreadLabels(
    ends.map(({ value }) => toY(value) - LABEL_HEIGHT / 2),
    LABEL_HEIGHT,
    height - AXIS_HEIGHT,
  );

  const isFreeShown = when === 'current' && hasBudget && left > 0;
  const ticks =
    when === 'current'
      ? [
          ...[1, 8, 15, 22, length].filter(day => day < today - 2),
          today,
          ...[8, 15, 22, length].filter(day => day > today + 2),
        ]
      : [1, 8, 15, 22, length];

  const dayName = (day: number) =>
    monthUtils.format(
      `${month}-${String(Math.max(day, 1)).padStart(2, '0')}`,
      'EEE MMM d',
      locale,
    );

  return (
    <View
      className={focusRing}
      role="group"
      aria-label={t('Spending through {{month}}, day by day', {
        month: monthUtils.format(month, 'MMMM yyyy', locale),
      })}
      style={{
        flexDirection: isNarrowWidth ? 'column' : 'row',
        gap: isNarrowWidth ? 8 : 4,
      }}
    >
      <Container
        style={{
          height,
          flex: isNarrowWidth ? undefined : 1,
          minWidth: 0,
        }}
      >
        {(width, chartHeight) => (
          <LineChart
            width={width}
            height={chartHeight}
            data={days}
            margin={MARGIN}
            accessibilityLayer
          >
            <CartesianGrid vertical={false} />
            <XAxis
              dataKey="day"
              type="number"
              domain={[0, length]}
              height={AXIS_HEIGHT}
              ticks={ticks}
              tickFormatter={(day: number) =>
                when === 'current' && day === today ? t('today') : String(day)
              }
              interval={0}
              tick={{ fill: theme.pageTextSubdued }}
              tickLine={false}
              axisLine={{ stroke: theme.pageTextSubdued }}
            />
            <YAxis hide domain={[bottom, top]} tickCount={5} />
            {isFreeShown && (
              <ReferenceArea
                x1={today}
                x2={length}
                y1={end}
                y2={budgeted}
                fill={theme.tableBorder}
                fillOpacity={0.45}
              />
            )}
            {when === 'current' && (
              <ReferenceLine x={today} stroke={theme.tableBorder} />
            )}
            <Tooltip
              isAnimationActive={false}
              cursor={{ stroke: theme.pageTextSubdued }}
              content={({ active, payload }) => {
                const point = payload?.[0]?.payload as MonthLineDay | undefined;
                if (!active || !point) return null;
                const { day, spent, expected } = point;
                return (
                  <View
                    role="status"
                    style={{
                      gap: 3,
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
                      {day === 0 ? t('Start of the month') : dayName(day)}
                    </span>
                    {spent != null && (
                      <span>
                        <Trans>
                          <Amount value={spent} /> spent
                        </Trans>
                      </span>
                    )}
                    {expected != null && expected !== spent && (
                      <span>
                        <Trans>
                          <Amount value={expected} /> with bills
                        </Trans>
                      </span>
                    )}
                    {point.usual != null && (
                      <span style={{ color: theme.pageTextSubdued }}>
                        <Trans>
                          <Amount value={point.usual} /> usually
                        </Trans>
                      </span>
                    )}
                    {dots.get(day)?.map(row => (
                      <span key={row.key}>
                        {text.name(row)}{' '}
                        <span
                          style={{
                            color: changeColor(row.occurrences[0].amount),
                          }}
                        >
                          <Amount value={row.occurrences[0].amount ?? 0} />
                        </span>
                      </span>
                    ))}
                  </View>
                );
              }}
            />
            <Line
              dataKey="usual"
              stroke={theme.pageTextSubdued}
              strokeWidth={1.5}
              strokeOpacity={0.7}
              dot={false}
              activeDot={false}
              {...animationProps}
            />
            {hasBudget && (
              <ReferenceLine
                y={budgeted}
                stroke={theme.pageText}
                strokeWidth={1.5}
                strokeDasharray="6 4"
              />
            )}
            <Line
              dataKey="expected"
              type="stepAfter"
              stroke={theme.pageText}
              strokeWidth={2}
              strokeDasharray="1 4"
              strokeLinecap="round"
              dot={false}
              activeDot={{ r: 3 }}
              {...animationProps}
            />
            <Line
              dataKey="spent"
              type="stepAfter"
              stroke={theme.pageText}
              strokeWidth={2.5}
              dot={false}
              activeDot={{ r: 4 }}
              {...animationProps}
            />
            {when === 'current' && dots.has(today) && (
              // The bills of today, from what is spent to what will be.
              <ReferenceLine
                segment={[
                  { x: today, y: days[today].spent ?? 0 },
                  { x: today, y: days[today].expected ?? 0 },
                ]}
                stroke={theme.pageText}
                strokeWidth={2}
                strokeDasharray="1 4"
                strokeLinecap="round"
              />
            )}
            {[...dots].map(([day, rows]) => (
              <ReferenceDot
                key={day}
                x={day}
                y={days[day].expected ?? 0}
                r={4.5}
                fill={theme.pageBackground}
                stroke={
                  rows[0].group === 'now'
                    ? getStateColor(rows[0])
                    : theme.pageText
                }
                strokeWidth={2}
              />
            ))}
          </LineChart>
        )}
      </Container>
      <View
        role="list"
        style={
          isNarrowWidth
            ? { flexDirection: 'row', flexWrap: 'wrap', gap: '4px 16px' }
            : { position: 'relative', width: 104, flexShrink: 0 }
        }
      >
        {ends.map(({ key, name, value, dash, color }, index) => (
          <View
            key={key}
            role="listitem"
            style={{
              fontSize: 12,
              lineHeight: '16px',
              ...(isNarrowWidth
                ? { flexDirection: 'row', gap: 5 }
                : { position: 'absolute', top: labels[index], left: 0 }),
            }}
          >
            <span style={{ color: theme.pageTextSubdued }}>
              <span
                aria-hidden
                style={{
                  display: 'inline-block',
                  width: 14,
                  marginRight: 5,
                  verticalAlign: 'middle',
                  borderTop: `2px ${dash} ${color}`,
                }}
              />
              {name}
            </span>
            <span
              style={{
                fontSize: isNarrowWidth ? 12 : 14,
                fontWeight: 600,
                color:
                  key === 'spent' && hasBudget && left < 0
                    ? theme.budgetNumberNegative
                    : color,
              }}
            >
              <Amount value={value} />
            </span>
          </View>
        ))}
      </View>
    </View>
  );
}
