import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';

import { MonthStepper } from '#components/common/MonthStepper';
import { useFormat } from '#hooks/useFormat';
import { useLocale } from '#hooks/useLocale';
import { usePrivacyMode } from '#hooks/usePrivacyMode';

import { ChangeBars } from './ChangeBars';
import { ChangeFigure } from './ChangeFigure';
import { LargestChanges } from './LargestChanges';
import { buildMovement, movementBounds } from './movement';
import { MovementTable } from './MovementTable';
import { totalNotes } from './totalNotes';
import type { WealthState } from './useWealth';
import { WaterfallChart } from './WaterfallChart';
import type { WaterfallStep } from './WaterfallChart';
import { classLabel, withMinus } from './wealthLabels';
import { WealthNotes } from './WealthNotes';
import { WealthPanel } from './WealthPanel';

/** "What moved it" (W9.1): from one month's end to the next. */
export function MovementContent({
  accounts,
  today,
  sources,
}: Extract<WealthState, { kind: 'ready' }>) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const format = useFormat();
  const locale = useLocale();
  const isPrivate = usePrivacyMode();
  const bounds = movementBounds(accounts, today);
  const [chosen, setChosen] = useState<string | null>(null);
  const month = chosen ?? bounds.end;
  const movement = buildMovement(accounts, month, today);
  const { from, to, start, end, change, added, mainClass } = movement;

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
  const allSteps: WaterfallStep[] =
    added.value === 0
      ? steps
      : [
          ...steps,
          {
            key: 'added',
            label: t('First counted'),
            change: added.value,
            caption: short(added.value),
            details: `${t('First counted')}: ${signed(added.value)}`,
            isNeutral: true,
          },
        ];

  const dayName = (date: string) => monthUtils.format(date, 'MMM d', locale);
  const endName = to === today ? t('Today') : dayName(to);
  const chartLabel = isPrivate
    ? t('What moved net worth')
    : t('From {{start}} on {{date}}: {{changes}}; to {{end}}', {
        start: start === null ? t('unknown') : balance(start),
        date: dayName(from),
        changes: allSteps.map(step => step.details).join('; '),
        end: balance(end),
      });

  const notes = totalNotes(t, accounts, sources, locale);
  if (added.names.length > 0) {
    notes.push(
      t('First counted this month, and not a gain: {{names}}.', {
        names: added.names.join(', '),
      }),
    );
  }
  const undated = accounts.filter(
    account =>
      account.balance !== null &&
      !account.hasHistory &&
      account.knownFrom === null,
  );
  if (undated.length > 0) {
    notes.push(
      t(
        'Changes leave out {{names}}: its past balances are unknown, so its latest one is used for every day.',
        { names: undated.map(account => account.name).join(', ') },
      ),
    );
  }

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
        <MonthStepper month={month} bounds={bounds} onSelect={setChosen} />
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
        {(mainClass !== null || change.unknown > 0) && (
          <View style={{ paddingBottom: 3, color: theme.pageTextSubdued }}>
            {mainClass !== null && (
              <span>
                {t('Mostly {{group}}.', { group: classLabel(t, mainClass) })}
              </span>
            )}
            {change.unknown > 0 && (
              <span>
                {t('{{count}} accounts unknown', {
                  count: change.unknown,
                  defaultValue_one: '{{count}} account unknown',
                })}
              </span>
            )}
          </View>
        )}
      </View>
      <View
        style={{
          display: 'grid',
          gridTemplateColumns: isNarrowWidth
            ? 'minmax(0, 1fr)'
            : 'minmax(0, 1fr) minmax(260px, 340px)',
          alignItems: 'start',
          gap: isNarrowWidth ? 10 : 16,
        }}
      >
        <WealthPanel
          title={t('What moved it in {{month}}', {
            month: monthUtils.format(month, 'MMMM', locale),
          })}
        >
          {!hasMoved ? (
            <span style={{ color: theme.pageTextSubdued }}>
              <Trans>Nothing moved this month.</Trans>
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
                  caption: start === null ? '–' : whole(start),
                  details: start === null ? '–' : balance(start),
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
        <LargestChanges accounts={accounts} from={from} to={to} />
      </View>
      <WealthPanel title={t('By account')}>
        <MovementTable movement={movement} />
      </WealthPanel>
      <WealthNotes notes={notes} />
    </>
  );
}
