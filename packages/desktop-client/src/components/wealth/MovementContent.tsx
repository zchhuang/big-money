import { Trans, useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';
import {
  buildMovement,
  buildMovementBetween,
  movementBounds,
} from '@actual-app/core/shared/wealth/movement';
import {
  CHANGE_PERIODS,
  earliestDay,
  periodStart,
} from '@actual-app/core/shared/wealth/wealthModel';

import { MonthStepper } from '#components/common/MonthStepper';
import { useFormat } from '#hooks/useFormat';
import { useLocale } from '#hooks/useLocale';
import { usePrivacyMode } from '#hooks/usePrivacyMode';
import { useWideLayout } from '#hooks/useWideLayout';

import { ChangeBars } from './ChangeBars';
import { ChangeFigure } from './ChangeFigure';
import { DayStepper } from './DayStepper';
import { LargestChanges } from './LargestChanges';
import { MovementTable } from './MovementTable';
import { PeriodPicker } from './PeriodPicker';
import { totalNotes } from './totalNotes';
import { useChangePeriod } from './useChangePeriod';
import type { WealthState } from './useWealth';
import { WaterfallChart } from './WaterfallChart';
import type { WaterfallStep } from './WaterfallChart';
import { classLabel, withMinus } from './wealthLabels';
import { WealthNotes } from './WealthNotes';
import { WealthPanel } from './WealthPanel';

const MONTH = /^\d{4}-(?:0[1-9]|1[0-2])$/;

/** "What moved it" (W9.1): over a day, seven days or a month. */
export function MovementContent({
  accounts,
  today,
  sources,
}: Extract<WealthState, { kind: 'ready' }>) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const { isWide } = useWideLayout();
  const format = useFormat();
  const locale = useLocale();
  const isPrivate = usePrivacyMode();
  const bounds = movementBounds(accounts, today);
  const [params, setParams] = useSearchParams();
  const asked = params.get('month') ?? '';
  const isShown =
    MONTH.test(asked) && asked >= bounds.start && asked <= bounds.end;
  const month = isShown ? asked : bounds.end;

  const [lastPeriod, setLastPeriod] = useChangePeriod();
  // An address with a month, or with a period, shows that one.
  const period =
    CHANGE_PERIODS.find(entry => entry === params.get('period')) ??
    (isShown ? 'month' : lastPeriod);
  const known = accounts.filter(account => account.balance !== null);
  const days = { start: earliestDay(known) ?? today, end: today };
  const askedDay = params.get('day') ?? '';
  const day =
    monthUtils.isValidYearMonthDay(askedDay) &&
    askedDay >= days.start &&
    askedDay <= today
      ? askedDay
      : today;

  const movement =
    period === 'month'
      ? buildMovement(accounts, month, today)
      : buildMovementBetween(accounts, periodStart(period, day), day);
  const { from, to, start, end, change, added, unexplained } = movement;

  function onSelectMonth(next: string) {
    // This month has no address of its own: it moves on with the calendar.
    setParams(next === bounds.end ? {} : { month: next }, { replace: true });
  }
  function onSelectDay(next: string) {
    setParams(next === today ? {} : { period, day: next }, { replace: true });
  }
  function onSelectPeriod(next: typeof period) {
    setLastPeriod(next);
    setParams({}, { replace: true });
  }

  const balance = (value: number | null) =>
    value === null ? t('unknown') : withMinus(format(value, 'financial'));
  const signed = (value: number) =>
    value === 0
      ? format(0, 'financial')
      : withMinus(format(value, 'financial-with-sign'));
  const short = (value: number) =>
    (value > 0 ? '+' : '') + withMinus(format(value, 'financial-no-decimals'));
  const whole = (value: number | null) =>
    value === null
      ? t('unknown')
      : withMinus(format(value, 'financial-no-decimals'));

  const steps = movement.steps.map(({ class: entry, change: moved }) => {
    const label = classLabel(t, entry);
    return {
      key: entry,
      label,
      change: moved.value,
      caption:
        moved.value === null
          ? t('unknown')
          : moved.value === 0
            ? '0'
            : short(moved.value),
      details: `${label}: ${moved.value === null ? t('unknown') : signed(moved.value)}`,
    } satisfies WaterfallStep;
  });
  const allSteps: WaterfallStep[] = [
    ...steps,
    ...[
      { key: 'added', label: t('First counted'), value: added.value },
      { key: 'unexplained', label: t('Unexplained'), value: unexplained.value },
    ]
      .filter(({ value }) => value !== 0)
      .map(({ key, label, value }) => ({
        key,
        label,
        change: value,
        caption: short(value),
        details: `${label}: ${signed(value)}`,
        isNeutral: true,
      })),
  ];

  const dayName = (date: string) => monthUtils.format(date, 'MMM d', locale);
  const endName = to === today ? t('Today') : dayName(to);
  // With no account there yet, a start is nothing to know.
  const noStart = movement.isStartUnknown ? t('unknown') : '–';
  const chartLabel = isPrivate
    ? t('What moved net worth')
    : t('From {{start}} on {{date}}: {{changes}}; to {{end}}', {
        start: start === null ? noStart : balance(start),
        date: dayName(from),
        changes: allSteps.map(step => step.details).join('; '),
        end: balance(end),
      });

  const notes = totalNotes(t, accounts, sources, today, locale);
  if (added.names.length > 0) {
    notes.push(
      period === 'month'
        ? t('First counted this month, and not a gain: {{names}}.', {
            names: added.names.join(', '),
          })
        : t('First counted in these days, and not a gain: {{names}}.', {
            names: added.names.join(', '),
          }),
    );
  }
  for (const name of unexplained.names) {
    notes.push(
      t(
        'Unexplained: {{name}} was linked again, and its new balance does not follow from the old one.',
        { name },
      ),
    );
  }

  const byAccount = (
    <WealthPanel title={t('By account')}>
      <MovementTable movement={movement} today={today} />
    </WealthPanel>
  );
  const hasMoved = allSteps.some(step => step.change !== 0);
  return (
    <>
      <View
        style={{
          flexDirection: isNarrowWidth ? 'column' : 'row',
          alignItems: isNarrowWidth ? 'stretch' : 'flex-end',
          gap: isNarrowWidth ? 10 : 28,
        }}
      >
        {period === 'month' ? (
          <MonthStepper
            month={month}
            bounds={bounds}
            today={today}
            onSelect={onSelectMonth}
          />
        ) : (
          <DayStepper
            day={day}
            length={period === 'week' ? 7 : 1}
            bounds={days}
            onSelect={onSelectDay}
          />
        )}
        <View
          role="group"
          aria-label={t('Change in net worth')}
          style={{ alignItems: 'flex-start' }}
        >
          <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
            <Trans>Change in net worth</Trans>
          </span>
          {change.value === null ? (
            <span style={{ fontSize: 22, color: theme.pageTextSubdued }}>
              <Trans>unknown</Trans>
            </span>
          ) : (
            <ChangeFigure
              amount={change.value}
              style={{ fontSize: 22, fontWeight: 500 }}
            />
          )}
        </View>
        {change.unknown > 0 && (
          <span style={{ paddingBottom: 3, color: theme.pageTextSubdued }}>
            {t('{{count}} accounts unknown', {
              count: change.unknown,
              defaultValue_one: '{{count}} account unknown',
            })}
          </span>
        )}
        <View
          style={{
            order: isNarrowWidth ? -1 : undefined,
            marginLeft: isNarrowWidth ? undefined : 'auto',
            alignSelf: isNarrowWidth ? undefined : 'flex-start',
          }}
        >
          <PeriodPicker period={period} onChange={onSelectPeriod} />
        </View>
      </View>
      <View
        style={{
          display: 'grid',
          gridTemplateColumns: isNarrowWidth
            ? 'minmax(0, 1fr)'
            : isWide
              ? 'minmax(0, 7fr) minmax(0, 6fr) minmax(300px, 3fr)'
              : 'minmax(0, 1fr) minmax(260px, 340px)',
          alignItems: 'start',
          gap: isNarrowWidth ? 10 : 16,
        }}
      >
        <WealthPanel
          title={
            period === 'month'
              ? t('What moved it in {{month}}', {
                  month: monthUtils.format(month, 'MMMM', locale),
                })
              : period === 'week'
                ? t('What moved it from {{first}} to {{last}}', {
                    first: dayName(monthUtils.addDays(from, 1)),
                    last: dayName(to),
                  })
                : t('What moved it on {{day}}', { day: dayName(to) })
          }
        >
          {!hasMoved ? (
            <span style={{ color: theme.pageTextSubdued }}>
              {period === 'month' ? (
                <Trans>Nothing moved this month.</Trans>
              ) : (
                <Trans>Nothing moved in these days.</Trans>
              )}
            </span>
          ) : isNarrowWidth ? (
            <ChangeBars label={t('What moved net worth')} steps={allSteps} />
          ) : (
            <>
              <WaterfallChart
                label={chartLabel}
                start={{
                  label: dayName(from),
                  value: start ?? 0,
                  caption: start === null ? noStart : whole(start),
                  details: start === null ? noStart : balance(start),
                }}
                end={{
                  label: endName,
                  caption: whole(end),
                  details: balance(end),
                }}
                steps={allSteps}
              />
              <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
                <Trans>
                  The scale does not start at zero, so the changes are visible.
                </Trans>
              </span>
            </>
          )}
        </WealthPanel>
        {isWide && byAccount}
        <LargestChanges
          accounts={accounts}
          from={from}
          to={to}
          emptyText={
            period === 'month'
              ? t('No transactions this month.')
              : t('No transactions in these days.')
          }
        />
      </View>
      {!isWide && byAccount}
      <WealthNotes notes={notes} />
    </>
  );
}
