import { Trans, useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';
import type { EquityTimelinePoint } from '@actual-app/core/types/models';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import { FinancialText } from '#components/FinancialText';
import { ChartKey } from '#components/portfolio/ChartKey';
import type { MoneyFormat } from '#components/portfolio/usePortfolioMoney';
import { useRechartsAnimation } from '#components/reports/chart-theme';
import { Container } from '#components/reports/Container';
import { useLocale } from '#hooks/useLocale';
import { usePrivacyMode } from '#hooks/usePrivacyMode';
import { useWideLayout } from '#hooks/useWideLayout';

import { vestingPoints } from './vestingPoints';

type VestingChartProps = {
  timeline: readonly EquityTimelinePoint[];
  today: string;
  money: MoneyFormat;
};

/**
 * What is vested on each day, at today's estimate: solid up to today, dashed
 * for what is still to vest, with today marked.
 */
export function VestingChart({ timeline, today, money }: VestingChartProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const { isWide } = useWideLayout();
  const locale = useLocale();
  const isPrivate = usePrivacyMode();
  const animationProps = useRechartsAnimation({ animationDuration: 300 });
  const points = vestingPoints(timeline, today);
  if (points.length < 2) return null;

  const data = points.map(point => ({
    ...point,
    time: monthUtils.parseDate(point.date).getTime(),
  }));
  const todayTime = monthUtils.parseDate(today).getTime();
  const first = data[0].time;
  const last = data[data.length - 1].time;
  const tickCount = isNarrowWidth ? 3 : 6;
  const ticks = Array.from(
    { length: tickCount },
    (_, index) => first + ((last - first) * index) / (tickCount - 1),
  );

  return (
    <View
      role="group"
      aria-label={t("Vested value over time, at today's estimate")}
      style={{
        borderTop: `1px solid ${theme.tableBorder}`,
        borderBottom: `1px solid ${theme.tableBorder}`,
      }}
    >
      <Container style={{ height: isNarrowWidth ? 180 : isWide ? 300 : 220 }}>
        {(width, height) => (
          <LineChart
            width={width}
            height={height}
            data={data}
            margin={{ top: 20, right: 28, bottom: 4, left: 4 }}
            accessibilityLayer
          >
            <CartesianGrid vertical={false} />
            <XAxis
              dataKey="time"
              type="number"
              domain={['dataMin', 'dataMax']}
              ticks={ticks}
              tickFormatter={(time: number) =>
                monthUtils.format(new Date(time), "MMM ''yy", locale)
              }
              tick={{ fill: theme.pageTextSubdued }}
              tickLine={false}
              axisLine={false}
            />
            <YAxis
              domain={[0, 'auto']}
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
            <ReferenceLine
              x={todayTime}
              stroke={theme.pageTextSubdued}
              strokeDasharray="2 3"
              label={{
                value: t('Today'),
                position: 'top',
                fill: theme.pageTextSubdued,
                fontSize: 12,
              }}
            />
            <Tooltip
              isAnimationActive={false}
              cursor={{ stroke: theme.pageTextSubdued }}
              content={({ active, payload }) => {
                const point = payload?.[0]?.payload as
                  | (typeof data)[number]
                  | undefined;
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
                      {point.date > today && ` · ${t('still to vest')}`}
                    </span>
                    <View
                      style={{
                        flexDirection: 'row',
                        justifyContent: 'space-between',
                        gap: 14,
                      }}
                    >
                      <span>
                        <Trans>Vested</Trans>
                      </span>
                      <FinancialText>
                        {isPrivate ? '…' : money(BigInt(point.value))}
                      </FinancialText>
                    </View>
                  </View>
                );
              }}
            />
            <Line
              dataKey="future"
              type="stepAfter"
              stroke={theme.pageTextSubdued}
              strokeWidth={1.5}
              strokeDasharray="4 4"
              dot={false}
              activeDot={{ r: 3 }}
              {...animationProps}
            />
            <Line
              dataKey="past"
              type="stepAfter"
              stroke={theme.pageText}
              strokeWidth={2}
              dot={false}
              activeDot={{ r: 3 }}
              {...animationProps}
            />
          </LineChart>
        )}
      </Container>
      <View
        style={{
          flexDirection: 'row',
          gap: 16,
          padding: '6px 0',
          fontSize: 12,
          color: theme.pageTextSubdued,
        }}
      >
        <ChartKey>
          <Trans>Vested</Trans>
        </ChartKey>
        <ChartKey isDashed>{t("Still to vest, at today's estimate")}</ChartKey>
      </View>
    </View>
  );
}
