import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';

import { PrivacyFilter } from '#components/PrivacyFilter';
import { useFormat } from '#hooks/useFormat';
import { useLocale } from '#hooks/useLocale';
import { usePrivacyMode } from '#hooks/usePrivacyMode';

import { BalanceSheet } from './BalanceSheet';
import { BudgetPanel } from './BudgetPanel';
import { countUnmapped } from './buildAccounts';
import { ChangeFigure } from './ChangeFigure';
import { NeedsAttention } from './NeedsAttention';
import { NetWorthChart } from './NetWorthChart';
import { RangePicker } from './RangePicker';
import { RecentChanges } from './RecentChanges';
import { UnknownCount } from './UnknownCount';
import { useNow } from './useNow';
import type { WealthState } from './useWealth';
import { WealthFailures } from './WealthFailures';
import { rangeLabel, withMinus } from './wealthLabels';
import {
  ASSET_CLASSES,
  buildSeries,
  coversRange,
  earliestDay,
  LIABILITY_CLASSES,
  monthStart,
  percentChange,
  rangeStart,
  summarizeClasses,
  summarizeTotal,
} from './wealthModel';
import type { WealthAccount, WealthRange } from './wealthModel';

/** The page once the accounts are read. */
export function WealthContent({
  accounts,
  today,
  sources,
  retry,
}: Extract<WealthState, { kind: 'ready' }>) {
  const { t } = useTranslation();
  const { isNarrowWidth, atLeastMediumWidth } = useResponsive();
  const format = useFormat();
  const locale = useLocale();
  const [range, setRange] = useState<WealthRange>('1Y');
  // Ages are read against one moment, so they agree with each other.
  const now = useNow();

  const month = monthStart(today);
  const earliest = earliestDay(accounts);
  const start = rangeStart(range, today, earliest);
  const total = summarizeTotal(accounts, month);
  const inRange = summarizeTotal(accounts, start).change;
  const series = buildSeries(accounts, start, today);
  const percent = percentChange(inRange, series.points.at(0));
  const since = monthUtils.format(start, 'MMM d, yyyy', locale);
  const unread = accounts.filter(
    account => account.balance === null && !account.closed,
  );
  const partial = accounts.filter(account => account.isPartial);
  const flat = accounts.filter(
    account =>
      account.balance !== null &&
      !account.hasHistory &&
      account.knownFrom === null,
  );
  const figure = {
    ...styles.tnum,
    fontFamily: 'var(--font-family-figure)',
  } as const;
  const isPrivate = usePrivacyMode();
  const netWorth =
    total.balance.value === null
      ? t('unknown')
      : withMinus(format(total.balance.value, 'financial'));

  const nameList = (entries: WealthAccount[]) =>
    entries.map(account => account.name).join(', ');

  const notes: string[] = [];
  if (unread.length > 0) {
    notes.push(
      t('Not counting {{names}}: balance unknown.', {
        names: nameList(unread),
      }),
    );
  }
  // The total is the budget's accounts, so it says what else is connected.
  const unmapped = countUnmapped(sources);
  if (unmapped > 0) {
    notes.push(
      t(
        'Not counting {{count}} connected accounts that are not in this budget.',
        {
          count: unmapped,
          defaultValue_one:
            'Not counting {{count}} connected account that is not in this budget.',
        },
      ),
    );
  }
  for (const { name, continuedBy } of accounts) {
    if (continuedBy === null) continue;
    notes.push(
      t(
        '{{old}} and {{current}} are one bank account, linked again. It counts once, as {{current}}.',
        { old: name, current: continuedBy },
      ),
    );
  }
  if (partial.length > 0) {
    notes.push(
      t('{{names}} is partial: some holdings have no price.', {
        names: nameList(partial),
      }),
    );
  }
  if (flat.length > 0) {
    notes.push(
      t(
        'Changes leave out {{names}}: past balances are unknown, so the chart holds the latest one.',
        { names: nameList(flat) },
      ),
    );
  }
  for (const { name, knownFrom } of accounts) {
    if (knownFrom === null) continue;
    notes.push(
      t(
        '{{name}} counts from {{date}}, the last bank reading: it has no starting balance, so what it held before is unknown.',
        { name, date: monthUtils.format(knownFrom, 'MMM d', locale) },
      ),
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
            ...figure,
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
        {
          key: 'month',
          change: total.change,
          suffix: undefined,
          label: t('this month'),
        },
        {
          key: 'range',
          change: inRange,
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
      ].map(({ key, change, suffix, label }) => (
        <View key={key} style={{ paddingBottom: 3 }}>
          {change.value === null ? (
            <span style={{ ...figure, color: theme.pageTextSubdued }}>
              {t('unknown')}
            </span>
          ) : (
            <ChangeFigure amount={change.value} suffix={suffix} />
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
          <RangePicker range={range} onChange={setRange} />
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

  return (
    <>
      <WealthFailures sources={sources} retry={retry} />
      <View
        style={{
          flexDirection: isWide ? 'row' : 'column',
          alignItems: isWide ? 'flex-start' : 'stretch',
          gap: 20,
        }}
      >
        <View style={{ flex: isWide ? 1 : undefined, minWidth: 0, gap: 14 }}>
          {header}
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
          {isNarrowWidth && <RangePicker range={range} onChange={setRange} />}
          {notes.length > 0 && (
            <View
              role="note"
              style={{ gap: 2, fontSize: 12, color: theme.pageTextSubdued }}
            >
              {notes.map(note => (
                <span key={note}>{note}</span>
              ))}
            </View>
          )}
          {isNarrowWidth && attention}
          <View
            style={{
              flexDirection: isNarrowWidth ? 'column' : 'row',
              alignItems: 'flex-start',
              gap: isNarrowWidth ? 16 : 24,
            }}
          >
            {[
              { title: t('Assets'), classes: ASSET_CLASSES },
              { title: t('Liabilities'), classes: LIABILITY_CLASSES },
            ].map(({ title, classes }) => (
              <View
                key={title}
                style={{
                  flex: isNarrowWidth ? undefined : 1,
                  minWidth: 0,
                  width: isNarrowWidth ? '100%' : undefined,
                }}
              >
                <BalanceSheet
                  title={title}
                  classes={summarizeClasses(accounts, classes, month)}
                  sources={sources}
                  now={now}
                />
              </View>
            ))}
          </View>
        </View>
        <View style={{ width: isWide ? 320 : undefined, gap: 14 }}>
          {!isNarrowWidth && attention}
          <RecentChanges accounts={accounts} />
          <BudgetPanel />
        </View>
      </View>
    </>
  );
}
