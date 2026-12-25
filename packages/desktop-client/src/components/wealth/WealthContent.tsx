import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';
import {
  ASSET_CLASSES,
  buildSeries,
  CHANGE_PERIODS,
  coversRange,
  earliestDay,
  joinsSince,
  LIABILITY_CLASSES,
  percentChange,
  periodStart,
  rangeStart,
  summarizeClasses,
  summarizeTotal,
} from '@actual-app/core/shared/wealth/wealthModel';

import { PrivacyFilter } from '#components/PrivacyFilter';
import { useFormat } from '#hooks/useFormat';
import { useLocale } from '#hooks/useLocale';
import { usePrivacyMode } from '#hooks/usePrivacyMode';
import { useWideLayout } from '#hooks/useWideLayout';

import { BalanceSheet } from './BalanceSheet';
import { BudgetPanel } from './BudgetPanel';
import { ChangeFigure } from './ChangeFigure';
import { NeedsAttention } from './NeedsAttention';
import { NetWorthChart } from './NetWorthChart';
import { PeriodPicker } from './PeriodPicker';
import { RangePicker } from './RangePicker';
import { RecentChanges } from './RecentChanges';
import { totalNotes } from './totalNotes';
import { UnknownCount } from './UnknownCount';
import { useChangePeriod } from './useChangePeriod';
import { useNow } from './useNow';
import type { WealthState } from './useWealth';
import { periodLabel, rangeLabel, withMinus } from './wealthLabels';
import { WealthNotes } from './WealthNotes';

const RANGES = ['1W', '1M', '3M', '1Y', 'All'] as const;

/** The page once the accounts are read. */
export function WealthContent({
  accounts,
  today,
  sources,
}: Extract<WealthState, { kind: 'ready' }>) {
  const { t } = useTranslation();
  const { isNarrowWidth, atLeastMediumWidth } = useResponsive();
  const { isWide: isWideWindow } = useWideLayout();
  const format = useFormat();
  const locale = useLocale();
  const [range, setRange] = useState<(typeof RANGES)[number]>('1Y');
  const [period, setPeriod] = useChangePeriod();
  // Ages are read against one moment, so they agree with each other.
  const now = useNow();

  const earliest = earliestDay(accounts);
  const start = rangeStart(range, today, earliest);
  const changes = CHANGE_PERIODS.map(entry => ({
    key: entry,
    change: summarizeTotal(accounts, periodStart(entry, today), today).change,
    suffix: undefined,
    label: periodLabel(t, entry),
    from: periodStart(entry, today),
  }));
  const total = summarizeTotal(accounts, start, today);
  const inRange = total.change;
  const series = buildSeries(accounts, start, today);
  const percent = percentChange(inRange, series.points.at(0));
  const since = monthUtils.format(start, 'MMM d, yyyy', locale);
  const isPrivate = usePrivacyMode();
  const netWorth =
    total.balance.value === null
      ? t('unknown')
      : withMinus(format(total.balance.value, 'financial'));

  const notes = totalNotes(t, accounts, sources, today, locale);
  // An account linked lately did not start with the range or the month: the
  // figures say so, rather than pass for a whole year of all of them.
  const firstStart = [start, ...changes.map(({ from }) => from)].reduce(
    (first, from) => (from < first ? from : first),
  );
  const joins = joinsSince(accounts, firstStart, today);
  if (joins.length > 0) {
    notes.push(
      t('* Counts these only from the day they were added: {{accounts}}.', {
        accounts: joins
          .map(
            ({ date, names }) =>
              `${names.join(', ')} (${monthUtils.format(date, 'MMM d, yyyy', locale)})`,
          )
          .join('; '),
      }),
    );
  }
  if (series.points.some(point => point.isPartial)) {
    notes.push(t('Dashed: before every account counted.'));
  }

  const header = (
    <View
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'flex-end',
        gap: isNarrowWidth ? '8px 20px' : 24,
      }}
    >
      <View style={{ flexBasis: isNarrowWidth ? '100%' : undefined }}>
        <h2
          style={{
            margin: 0,
            fontSize: 12,
            fontWeight: 400,
            color: theme.pageTextSubdued,
          }}
        >
          <Trans>Net worth</Trans>
        </h2>
        <span
          data-testid="net-worth"
          style={{
            ...styles.tnum,
            fontSize: 30,
            fontWeight: 600,
            letterSpacing: '-0.03em',
            lineHeight: 1.15,
          }}
        >
          <PrivacyFilter>{netWorth}</PrivacyFilter>
        </span>
        <UnknownCount total={total.balance} testId="net-worth-unknown" />
      </View>
      {[
        ...changes,
        {
          key: 'range',
          change: inRange,
          from: start,
          suffix:
            percent === null
              ? undefined
              : ` · ${percent > 0 ? '+' : percent < 0 ? '−' : ''}${Math.abs(percent).toFixed(1)}%`,
          // Short of the whole range, it says from when instead.
          label: rangeLabel(
            t,
            coversRange(range, today, earliest) ? range : null,
            since,
          ),
        },
      ]
        // The chart's week is already there; only its percentage is new.
        .filter(({ key }) => !(key === 'week' && range === '1W'))
        .map(({ key, change, suffix, label, from }) => (
          <View
            key={key}
            data-testid={`change-${key}`}
            style={{ paddingBottom: 3 }}
          >
            {change.value === null ? (
              <span style={{ ...styles.tnum, color: theme.pageTextSubdued }}>
                {t('unknown')}
              </span>
            ) : (
              <ChangeFigure
                amount={change.value}
                suffix={
                  joins.some(({ date }) => date > from)
                    ? `${suffix ?? ''}*`
                    : suffix
                }
              />
            )}
            <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
              {label}
            </span>
            {change.unknown > total.balance.unknown && (
              <UnknownCount total={change} />
            )}
          </View>
        ))}
      {!isNarrowWidth && (
        <View style={{ marginLeft: 'auto', paddingBottom: 3 }}>
          <RangePicker ranges={RANGES} range={range} onChange={setRange} />
        </View>
      )}
    </View>
  );

  const attention = (
    <NeedsAttention
      accounts={accounts}
      sources={sources}
      today={today}
      now={now}
    />
  );
  const isWide = atLeastMediumWidth;
  const sheets = [
    { title: t('Assets'), classes: ASSET_CLASSES },
    { title: t('Liabilities'), classes: LIABILITY_CLASSES },
  ].map(({ title, classes }) => (
    <View
      key={title}
      style={{
        flex: isNarrowWidth || isWideWindow ? undefined : 1,
        minWidth: 0,
        width: isNarrowWidth ? '100%' : undefined,
      }}
    >
      <BalanceSheet
        title={title}
        classes={summarizeClasses(
          accounts,
          classes,
          periodStart(period, today),
          today,
        )}
        changeLabel={periodLabel(t, period)}
        sources={sources}
        now={now}
      />
    </View>
  ));

  const periodPicker = (
    <View style={{ alignItems: isNarrowWidth ? 'stretch' : 'flex-end' }}>
      <PeriodPicker period={period} onChange={setPeriod} />
    </View>
  );

  const chart = (
    <NetWorthChart
      series={series}
      label={
        isPrivate
          ? t('Net worth since {{date}}', { date: since })
          : t('Net worth since {{date}}, now {{amount}}', {
              date: since,
              amount: netWorth,
            })
      }
    />
  );

  // The whole page side by side: the chart over the panels, and the balance
  // sheet, whose two sides stack until each has room for a name.
  if (isWideWindow) {
    return (
      <View
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 4fr) minmax(0, 3fr)',
          alignItems: 'start',
          gap: 32,
        }}
      >
        <View style={{ gap: 14 }}>
          {header}
          {chart}
          <WealthNotes notes={notes} />
          <View
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
              alignItems: 'start',
              gap: 14,
            }}
          >
            {attention}
            <RecentChanges accounts={accounts} />
            <BudgetPanel />
          </View>
        </View>
        <View style={{ gap: 8 }}>
          {periodPicker}
          <View
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(440px, 1fr))',
              alignItems: 'start',
              gap: 32,
            }}
          >
            {sheets}
          </View>
        </View>
      </View>
    );
  }

  return (
    <View
      style={{
        flexDirection: isWide ? 'row' : 'column',
        alignItems: isWide ? 'flex-start' : 'stretch',
        gap: 20,
      }}
    >
      <View style={{ flex: isWide ? 1 : undefined, minWidth: 0, gap: 14 }}>
        {header}
        {chart}
        {isNarrowWidth && (
          <RangePicker ranges={RANGES} range={range} onChange={setRange} />
        )}
        <WealthNotes notes={notes} />
        {isNarrowWidth && attention}
        {periodPicker}
        <View
          style={{
            flexDirection: isNarrowWidth ? 'column' : 'row',
            alignItems: 'flex-start',
            gap: isNarrowWidth ? 16 : 24,
          }}
        >
          {sheets}
        </View>
      </View>
      <View style={{ width: isWide ? 320 : undefined, gap: 14 }}>
        {!isNarrowWidth && attention}
        <RecentChanges accounts={accounts} />
        <BudgetPanel />
      </View>
    </View>
  );
}
