import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { AnimatedLoading } from '@actual-app/components/icons/AnimatedLoading';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import {
  buildBudgetCheck,
  getSuggestions,
} from '@actual-app/core/shared/budget-check';
import type { CheckRow } from '@actual-app/core/shared/budget-check';
import type {
  BudgetOverTime,
  BudgetType,
} from '@actual-app/core/shared/budget-over-time';
import * as monthUtils from '@actual-app/core/shared/months';

import { useYearGrid } from '#components/budget/yearGrid/useYearGrid';
import { MonthStepper } from '#components/common/MonthStepper';
import { WealthAlert } from '#components/wealth/WealthAlert';
import { useLocale } from '#hooks/useLocale';
import { useWideLayout } from '#hooks/useWideLayout';

import { CheckSectionPanel } from './CheckSectionPanel';
import { NoBudgetActions } from './NoBudgetActions';
import { useSetBudgets } from './useSetBudgets';

type CheckContentProps = {
  budgetType: BudgetType;
  month: string;
  loadingMonth: string | null;
  bounds: { start: string; end: string };
  budget: BudgetOverTime;
  onSelectMonth: (month: string) => void;
};

/** Which budgets do not match how the money is spent, and what would. */
export function CheckContent({
  budgetType,
  month,
  loadingMonth,
  bounds,
  budget,
  onSelectMonth,
}: CheckContentProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const { isWide } = useWideLayout();
  const locale = useLocale();
  const state = useYearGrid({ budgetType, month, bounds, shown: 12 });
  const setBudgets = useSetBudgets(month);
  // On the first of a month every budget is still 0: none of them fits or
  // fails, and setting the few flagged would pass for the month's budget.
  const hasBudget =
    (budget.months.find(entry => entry.month === month)?.budgeted ?? 0) > 0;
  const check =
    hasBudget && state.kind === 'ready' ? buildBudgetCheck(state.grid) : null;
  const byId = new Map(
    check?.sections.flatMap(section =>
      section.rows.map(row => [row.id, row] as const),
    ) ?? [],
  );
  const suggestions = check
    ? getSuggestions(check).map(entry => ({
        ...entry,
        was: byId.get(entry.category)?.budget ?? 0,
      }))
    : [];
  const flagged = check ? check.judged - check.fine : 0;

  function onSet(row: CheckRow) {
    if (row.suggested === null) return;
    setBudgets.mutate([
      { category: row.id, amount: row.suggested, was: row.budget },
    ]);
  }

  return (
    <>
      <View
        style={{
          flexDirection: isNarrowWidth ? 'column' : 'row',
          alignItems: isNarrowWidth ? 'stretch' : 'center',
          gap: isNarrowWidth ? 10 : 28,
        }}
      >
        <MonthStepper
          month={month}
          loadingMonth={loadingMonth}
          bounds={bounds}
          today={monthUtils.currentDay()}
          onSelect={onSelectMonth}
        />
        {!hasBudget && (
          <NoBudgetActions budgetType={budgetType} month={month} />
        )}
        {suggestions.length > 0 && (
          <Button
            isDisabled={setBudgets.isPending}
            onPress={() => setBudgets.mutate(suggestions)}
            style={{
              marginLeft: isNarrowWidth ? undefined : 'auto',
              minHeight: isNarrowWidth ? styles.mobileMinHeight : undefined,
            }}
          >
            {suggestions.length === 1
              ? t('Set the suggested budget')
              : t('Set {{count}} suggested budgets', {
                  count: suggestions.length,
                })}
          </Button>
        )}
      </View>
      {(setBudgets.isError || setBudgets.data) && (
        <p
          role="alert"
          style={{ margin: 0, color: theme.errorText, fontSize: 13 }}
        >
          {setBudgets.isError
            ? t('The budget could not be changed. Try again.')
            : t('Your budget changed in the meantime. Look again.')}
        </p>
      )}
      {hasBudget && state.kind === 'loading' && (
        <View style={{ alignItems: 'center', padding: 30 }}>
          <AnimatedLoading
            aria-label={t('Loading your budget')}
            style={{ width: 20, height: 20, ...styles.delayedFadeIn }}
          />
        </View>
      )}
      {hasBudget && state.kind === 'failed' && (
        <WealthAlert onRetry={state.retry}>
          <Trans>Your budget could not be loaded.</Trans>
        </WealthAlert>
      )}
      {!hasBudget && (
        <View style={{ gap: 4 }}>
          <p
            data-testid="check-answer"
            style={{
              margin: 0,
              fontSize: isNarrowWidth ? 17 : 20,
              fontWeight: 600,
            }}
          >
            {t('No budget for {{month}}', {
              month: monthUtils.format(month, 'MMMM', locale),
            })}
          </p>
          <p style={{ margin: 0, fontSize: 13, color: theme.pageTextSubdued }}>
            <Trans>
              Once the month has one, this compares it with how you spend.
            </Trans>
          </p>
        </View>
      )}
      {check && (
        <>
          <p
            data-testid="check-answer"
            style={{
              margin: 0,
              fontSize: isNarrowWidth ? 17 : 20,
              fontWeight: 600,
            }}
          >
            {check.judged === 0
              ? t('There are not enough finished months to judge yet.')
              : flagged === 0
                ? t('Every budget matches how you spend.')
                : flagged === 1
                  ? t("1 of {{total}} budgets doesn't match how you spend.", {
                      total: check.judged,
                    })
                  : t(
                      "{{count}} of {{total}} budgets don't match how you spend.",
                      { count: flagged, total: check.judged },
                    )}{' '}
            {flagged > 0 && check.fine > 0 && (
              <span
                style={{
                  fontSize: 15,
                  fontWeight: 400,
                  color: theme.pageTextSubdued,
                }}
              >
                {check.fine === 1
                  ? t('The other one is fine.')
                  : t('The other {{count}} are fine.', { count: check.fine })}
              </span>
            )}
          </p>
          <View
            style={{
              display: 'grid',
              gridTemplateColumns:
                isWide && check.sections.length > 1
                  ? 'repeat(2, minmax(0, 1fr))'
                  : 'minmax(0, 1fr)',
              alignItems: 'start',
              gap: isNarrowWidth ? 10 : 14,
            }}
          >
            {check.sections.map(section => (
              <CheckSectionPanel
                key={section.kind}
                section={section}
                isSetting={setBudgets.isPending}
                onSet={onSet}
              />
            ))}
          </View>
        </>
      )}
    </>
  );
}
