import type { ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';
import { useQueries } from '@tanstack/react-query';

import { useLocale } from '#hooks/useLocale';
import { usePrivacyMode } from '#hooks/usePrivacyMode';

import { Amount } from './Amount';
import type { PortfolioPosition } from './holdingRows';
import { dayLine, dayMaxAgeMinutes } from './intradayValue';
import type { DayTicker } from './intradayValue';
import { MarketGapNote } from './MarketGapNote';
import { formatPercent } from './portfolioFigures';
import { marketQueries } from './queries';
import { sessionAxis } from './sessionAxis';
import type { MoneyFormat, PortfolioCurrency } from './usePortfolioMoney';
import { ValueChart } from './ValueChart';

type DayValueProps = {
  /** The stocks and ETFs to add up, from `dayTickers`; at least one. */
  tickers: readonly DayTicker[];
  positions: readonly PortfolioPosition[];
  currency: PortfolioCurrency;
  money: MoneyFormat;
  /** The range picker, under the chart on a phone and beside it otherwise. */
  picker: ReactNode;
};

/**
 * The value over the latest trading session (1D): the shares held now at
 * their prices during the day, against the close before. What is priced once
 * a day stays at its last value, and the note says how many do.
 */
export function DayValue({
  tickers,
  positions,
  currency,
  money,
  picker,
}: DayValueProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const locale = useLocale();
  const isPrivate = usePrivacyMode();
  const maxAgeMinutes = dayMaxAgeMinutes(tickers.length);
  const results = useQueries({
    queries: tickers.map(({ symbol }) => ({
      ...marketQueries.intraday({ symbol, range: '1d', maxAgeMinutes }),
      refetchOnWindowFocus: true,
    })),
  });

  // Drawn once every price is in: a part of it would look like a loss.
  if (results.some(({ isPending }) => isPending)) {
    return (
      <View style={{ gap: 10 }}>
        <span
          role="status"
          style={{ fontSize: 12, color: theme.pageTextSubdued }}
        >
          <Trans>Loading prices…</Trans>
        </span>
        {picker}
      </View>
    );
  }
  const states = results.flatMap(({ data }) => (data ? [data] : []));
  const line = dayLine(
    positions,
    states.flatMap(state => (state.kind === 'ready' ? [state.intraday] : [])),
    currency,
  );
  const reasons = states.flatMap(state =>
    state.kind === 'none' ? [state.reason] : [],
  );
  // What the person can act on, before a ticker that has no prices.
  const reason =
    reasons.find(entry => entry !== 'not-found' && entry !== 'no-intraday') ??
    null;
  if (!line || line.points.length < 2) {
    return (
      <View style={{ gap: 10 }}>
        {reason ? (
          <MarketGapNote reason={reason} symbol={tickers[0].symbol} />
        ) : (
          <span
            role="note"
            style={{ fontSize: 12, color: theme.pageTextSubdued }}
          >
            <Trans>
              No holding has prices during the day yet. The longer ranges still
              work.
            </Trans>
          </span>
        )}
        {picker}
      </View>
    );
  }

  const { change, session } = line;
  const last = line.points[line.points.length - 1].value;
  const day = monthUtils.format(session.day, 'EEE, MMM d', locale);
  const time = (iso: string) =>
    monthUtils.format(new Date(iso), 'h:mm a', locale);
  const notes = [
    line.isOpen
      ? t('Trading now.')
      : t('The market is closed. This is the session of {{day}}.', { day }),
    t(
      'The shares you hold now, at prices from IEX every {{minutes}} minutes, {{open}} to {{close}} your time.',
      {
        minutes: line.intervalMinutes,
        open: time(session.opensAt),
        close: time(session.closesAt),
      },
    ),
    line.still > 0 &&
      t(
        '{{count}} holdings with no prices during the day stay at their last value.',
        {
          count: line.still,
          defaultValue_one:
            '{{count}} holding with no prices during the day stays at its last value.',
        },
      ),
    line.unknown > 0 &&
      t('{{count}} holdings with no value are left out.', {
        count: line.unknown,
        defaultValue_one: '{{count}} holding with no value is left out.',
      }),
    line.isStale && t('The provider could not be asked for newer prices.'),
  ];
  return (
    <View style={{ gap: 10 }}>
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'baseline',
          gap: '4px 18px',
        }}
      >
        <span role="group" aria-label={t('Change over the day')}>
          <Amount
            sum={{ value: change?.amount ?? null, missing: change ? 0 : 1 }}
            money={money}
            isChange
          />
          {change &&
            ` ${formatPercent(change.percent, { digits: 2, signed: true })}`}{' '}
          <span style={{ color: theme.pageTextSubdued }}>
            {t('since the close before {{day}}', { day })}
          </span>
        </span>
        {!isNarrowWidth && <View style={{ marginLeft: 'auto' }}>{picker}</View>}
      </View>
      <ValueChart
        points={line.points}
        format={money}
        axis={sessionAxis(
          { intervalMinutes: line.intervalMinutes, sessions: [session] },
          line.slots,
          line.positions,
          locale,
          isNarrowWidth,
        )}
        label={
          isPrivate || last === null
            ? t('Value during the session of {{day}}', { day })
            : t('Value during the session of {{day}}, now {{amount}}', {
                day,
                amount: money(last),
              })
        }
      />
      {isNarrowWidth && picker}
      <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
        {notes.filter(Boolean).join(' ')}
      </span>
      {reason && <MarketGapNote reason={reason} symbol={tickers[0].symbol} />}
    </View>
  );
}
