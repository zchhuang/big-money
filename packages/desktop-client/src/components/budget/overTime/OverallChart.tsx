import { Trans, useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import { REST } from '@actual-app/core/shared/budget-over-time';
import type { BudgetOverTime } from '@actual-app/core/shared/budget-over-time';
import * as monthUtils from '@actual-app/core/shared/months';
import { integerToAmount } from '@actual-app/core/shared/util';

import { PrivacyFilter } from '#components/PrivacyFilter';
import { withMinus } from '#components/wealth/wealthLabels';
import { useFormat } from '#hooks/useFormat';
import { useLocale } from '#hooks/useLocale';
import { useWideLayout } from '#hooks/useWideLayout';

import { MonthColumns } from './MonthColumns';
import { MonthDetails } from './MonthDetails';
import { SERIES_COLORS } from './seriesColors';
import { useMonthTitle } from './useMonthTitle';

type OverallChartProps = {
  budget: BudgetOverTime;
  month: string;
  onSelectMonth: (month: string) => void;
};

/** All spending, stacked by group; press a month to open it. */
export function OverallChart({
  budget,
  month,
  onSelectMonth,
}: OverallChartProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const { isWide } = useWideLayout();
  const format = useFormat();
  const locale = useLocale();
  const describe = useMonthTitle();

  const series = [
    ...budget.named.map(group => ({
      key: group.id,
      label: group.name,
      color: SERIES_COLORS[group.colorIndex],
    })),
    ...(budget.hasRest
      ? [
          {
            key: REST,
            label: t('Everything else'),
            color: SERIES_COLORS[SERIES_COLORS.length - 1],
          },
        ]
      : []),
  ];

  // As the bars draw it: spending in one group and money back in another.
  const segmentsOf = ({ byGroup, rest }: (typeof budget.months)[number]) =>
    series.flatMap(({ key, color }) =>
      key === REST
        ? [
            { key, color, value: rest.spent },
            { key: `${key}-back`, color, value: rest.back },
          ]
        : [{ key, color, value: byGroup[key] ?? 0 }],
    );
  const hasRefund = budget.months.some(entry => {
    const segments = segmentsOf(entry);
    return (
      segments.some(({ value }) => value > 0) &&
      segments.some(({ value }) => value < 0)
    );
  });

  // Seven totals share a phone's width, so a long one is shortened there.
  function short(value: number) {
    const full = withMinus(format(value, 'financial-no-decimals'));
    if (!isNarrowWidth || full.length <= 6) return full;
    return withMinus(
      new Intl.NumberFormat(locale.code, {
        notation: 'compact',
        maximumFractionDigits: 1,
      }).format(integerToAmount(value, format.currency.decimalPlaces)),
    );
  }

  return (
    <View
      role="region"
      aria-label={t('Month by month')}
      style={{
        minWidth: 0,
        gap: 10,
        padding: isNarrowWidth ? 12 : '14px 16px',
        border: `1px solid ${theme.tableBorder}`,
        borderRadius: 6,
        backgroundColor: theme.tableBackground,
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'baseline',
          gap: '2px 12px',
        }}
      >
        <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>
          <Trans>Month by month</Trans>
        </h2>
        <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
          <Trans>
            Spending by group. The dashed line is each month&apos;s budget.
          </Trans>
          {hasRefund && (
            <>
              {' '}
              <Trans>
                Net refunds hang below zero; the solid line is the total.
              </Trans>
            </>
          )}
        </span>
      </View>
      <MonthColumns
        label={t('All spending, month by month')}
        height={isNarrowWidth ? 120 : isWide ? 280 : 200}
        selected={month}
        onSelect={onSelectMonth}
        months={budget.months.map(entry => {
          const isOver = entry.spent > entry.budgeted;
          return {
            ...entry,
            tick:
              entry.isSoFar && !isNarrowWidth
                ? t('{{month}} so far', {
                    month: monthUtils.format(entry.month, 'MMM', locale),
                  })
                : monthUtils.format(entry.month, 'MMM', locale),
            title: describe(entry),
            segments: segmentsOf(entry),
            caption: (
              <span
                style={{
                  ...styles.tnum,
                  textAlign: 'center',
                  whiteSpace: 'nowrap',
                  fontSize: isNarrowWidth ? 11 : 12,
                  fontWeight: isOver ? 600 : 400,
                  color: isOver
                    ? theme.budgetNumberNegative
                    : theme.pageTextSubdued,
                }}
              >
                <PrivacyFilter>
                  {isOver && !isNarrowWidth
                    ? t('{{amount}} over', { amount: short(entry.spent) })
                    : (isOver ? '!' : '') + short(entry.spent)}
                </PrivacyFilter>
              </span>
            ),
            details: (
              <MonthDetails
                title={monthUtils.format(entry.month, 'MMMM yyyy', locale)}
                rows={[
                  ...series.map(({ key, label, color }) => ({
                    key,
                    label,
                    color,
                    value: entry.byGroup[key] ?? 0,
                  })),
                  { key: 'spent', label: t('Spent'), value: entry.spent },
                  {
                    key: 'budgeted',
                    label: t('Budgeted'),
                    value: entry.budgeted,
                  },
                ]}
              />
            ),
          };
        })}
      />
    </View>
  );
}
