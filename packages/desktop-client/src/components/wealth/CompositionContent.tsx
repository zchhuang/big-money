import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';
import {
  buildComposition,
  STACK_ORDER,
} from '@actual-app/core/shared/wealth/composition';
import {
  holdsLatestOnly,
  joinsSince,
  periodStart,
  summarizeClasses,
  summarizeTotal,
  WEALTH_CLASSES,
} from '@actual-app/core/shared/wealth/wealthModel';
import type {
  Total,
  WealthJoin,
} from '@actual-app/core/shared/wealth/wealthModel';

import { StackedMonthsChart } from '#components/charts/StackedMonthsChart';
import { StatStrip } from '#components/portfolio/StatStrip';
import { useFormat } from '#hooks/useFormat';
import { useLocale } from '#hooks/useLocale';
import { usePrivacyMode } from '#hooks/usePrivacyMode';
import { useWideLayout } from '#hooks/useWideLayout';
import { balanceColor } from '#util/moneyColor';

import { ChangeFigure } from './ChangeFigure';
import { CLASS_COLORS } from './classColors';
import { CompositionTable } from './CompositionTable';
import { joinsNote } from './joinsNote';
import { PeriodPicker } from './PeriodPicker';
import { RangePicker } from './RangePicker';
import { totalNotes } from './totalNotes';
import { useChangePeriod } from './useChangePeriod';
import type { WealthState } from './useWealth';
import { classLabel, periodLabel, withMinus } from './wealthLabels';
import { WealthNotes } from './WealthNotes';

// The table's own * is about a balance; this one is about a change.
const JOINED = '†';

const RANGES = ['1W', '1M', '3M', '6M', '1Y', 'All'] as const;

/** "What it's made of" (W9.1): each class of account, month by month, or closer. */
export function CompositionContent({
  accounts,
  today,
  sources,
}: Extract<WealthState, { kind: 'ready' }>) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const { isWide, isExtraWide } = useWideLayout();
  const format = useFormat();
  const locale = useLocale();
  const isPrivate = usePrivacyMode();
  const [range, setRange] = useState<(typeof RANGES)[number]>('6M');

  const [period, setPeriod] = useChangePeriod();

  const since = periodStart(period, today);
  const joins = joinsSince(accounts, since, today);
  const total = { ...summarizeTotal(accounts, since, today), joins };
  const classes = summarizeClasses(accounts, WEALTH_CLASSES, since, today);
  const { months, unit, step } = buildComposition(accounts, range, today);
  const shown = STACK_ORDER.filter(
    entry =>
      classes.some(summary => summary.class === entry) ||
      months.some(month => month.values[entry]),
  );

  const isLong = months.length > 12 || step > 1;
  // Beside the chart while every month of the table fits there.
  const isTableBeside = months.length <= (isExtraWide ? 13 : isWide ? 7 : 0);
  const columns = months.map(month => ({
    ...month,
    tick: monthUtils.format(
      month.date,
      unit !== 'month'
        ? 'MMM d'
        : step === 12
          ? 'yyyy'
          : isLong
            ? "MMM ''yy"
            : 'MMM',
      locale,
    ),
    title:
      month.date === today
        ? t('{{date}}, so far', {
            date: monthUtils.format(month.date, 'MMM d, yyyy', locale),
          })
        : monthUtils.format(
            month.date,
            unit === 'month' ? 'MMMM yyyy' : 'MMM d, yyyy',
            locale,
          ),
    note:
      month.held.length > 0
        ? t("{{names}}: today's balance, not that month's", {
            names: month.held.map(entry => classLabel(t, entry)).join(', '),
          })
        : month.waiting.length > 0
          ? t("{{names}}: without the month's market move", {
              names: month.waiting
                .map(entry => classLabel(t, entry))
                .join(', '),
            })
          : undefined,
  }));

  function balance({ value }: Total) {
    return value === null
      ? t('unknown')
      : withMinus(format(value, 'financial'));
  }
  const cell = (
    entry: { balance: Total; change: Total; joins: WealthJoin[] },
    changeLabel?: string,
  ) => ({
    value: balance(entry.balance),
    valueColor: balanceColor(entry.balance.value),
    context: (
      <>
        {entry.change.value === null ? (
          t('change unknown')
        ) : (
          <>
            <ChangeFigure
              amount={entry.change.value}
              suffix={entry.joins.length > 0 ? JOINED : undefined}
            />{' '}
            {changeLabel}
          </>
        )}
        {entry.balance.value !== null && entry.balance.unknown > 0 && (
          <> · {t('{{count}} unknown', { count: entry.balance.unknown })}</>
        )}
        {entry.change.value !== null &&
          entry.change.unknown > entry.balance.unknown && (
            <>
              {' · '}
              {t('{{count}} changes unknown', {
                count: entry.change.unknown - entry.balance.unknown,
                defaultValue_one: '{{count}} change unknown',
              })}
            </>
          )}
      </>
    ),
  });

  const notes = totalNotes(t, accounts, sources, today, locale);
  if (joins.length > 0) notes.push(joinsNote(t, JOINED, joins, locale));
  if (months.some(month => month.isPartial)) {
    notes.push(t('Dashed, and marked partial: before every account counted.'));
  }
  if (months.some(month => month.held.length > 0)) {
    notes.push(
      t("* Counts today's balance of {{names}}, not that month's.", {
        names: accounts
          .filter(holdsLatestOnly)
          .map(account => account.name)
          .join(', '),
      }),
    );
  }

  return (
    <>
      <View style={{ alignItems: isNarrowWidth ? 'stretch' : 'flex-start' }}>
        <PeriodPicker period={period} onChange={setPeriod} />
      </View>
      <StatStrip
        label={t('Net worth and what it is made of')}
        isCompact
        cells={[
          {
            label: t('Net worth'),
            isNetWorth: true,
            ...cell(total, periodLabel(t, period)),
          },
          ...classes.map(entry => ({
            label: classLabel(t, entry.class),
            color: CLASS_COLORS[entry.class],
            ...cell(entry),
          })),
        ]}
      />
      {months.length > 0 && (
        <View
          role="region"
          aria-label={t("What it's made of")}
          style={{
            flexShrink: 0,
            gap: 10,
            padding: isNarrowWidth ? '12px 14px' : '14px 16px',
            border: `1px solid ${theme.tableBorder}`,
            borderRadius: 6,
            backgroundColor: theme.tableBackground,
          }}
        >
          <View
            style={{
              flexDirection: isNarrowWidth ? 'column' : 'row',
              alignItems: isNarrowWidth ? 'stretch' : 'center',
              justifyContent: 'space-between',
              gap: 8,
            }}
          >
            <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
              {unit === 'day' ? (
                <Trans>The balance at the end of each day, today so far.</Trans>
              ) : unit === 'week' ? (
                <Trans>The balance every seven days, up to today.</Trans>
              ) : step === 12 ? (
                <Trans>Yearly balances, this month so far.</Trans>
              ) : step === 3 ? (
                <Trans>Quarterly balances, this month so far.</Trans>
              ) : (
                <Trans>Month-end balances, this month so far.</Trans>
              )}{' '}
              <Trans>Debts are below the line.</Trans>
            </span>
            <RangePicker ranges={RANGES} range={range} onChange={setRange} />
          </View>
          <View
            style={{
              display: 'grid',
              gridTemplateColumns: isTableBeside
                ? 'minmax(0, 1fr) minmax(0, 1fr)'
                : 'minmax(0, 1fr)',
              alignItems: 'center',
              gap: isTableBeside ? 40 : 10,
            }}
          >
            <StackedMonthsChart
              months={columns}
              series={shown.map(entry => ({
                key: entry,
                label: classLabel(t, entry),
                color: CLASS_COLORS[entry],
              }))}
              totalLabel={t('Net worth')}
              partialLabel={t('before every account counted')}
              formatValue={value =>
                isPrivate ? '…' : withMinus(format(value, 'financial'))
              }
              height={isNarrowWidth ? 220 : isWide ? 460 : 340}
              label={
                unit === 'day'
                  ? t('Net worth by type of account, day by day')
                  : unit === 'week'
                    ? t('Net worth by type of account, week by week')
                    : t('Net worth by type of account, month by month')
              }
            />
            <CompositionTable
              label={
                unit === 'day'
                  ? t('Balances by day')
                  : unit === 'week'
                    ? t('Balances by week')
                    : t('Balances by month')
              }
              months={columns}
              classes={shown}
            />
          </View>
        </View>
      )}
      <WealthNotes notes={notes} />
    </>
  );
}
