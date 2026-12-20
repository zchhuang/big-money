import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { AnimatedLoading } from '@actual-app/components/icons/AnimatedLoading';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type { OverTimeCategory } from '@actual-app/core/shared/budget-over-time';
import * as monthUtils from '@actual-app/core/shared/months';

import { MonthActions } from '#components/budget/overTime/MonthActions';
import { OverTimeHeader } from '#components/budget/overTime/OverTimeHeader';
import type { OverTimeState } from '#components/budget/overTime/useBudgetOverTime';
import { useMonthSpending } from '#components/budget/overTime/useMonthSpending';
import { useShowActivity } from '#components/budget/overTime/useShowActivity';
import { useYearGrid } from '#components/budget/yearGrid/useYearGrid';
import { WealthAlert } from '#components/wealth/WealthAlert';
import { SheetNameProvider } from '#hooks/useSheetName';

import { overTint } from './gridColors';
import { GRID_FILTERS, isShown, shownMonthsFor } from './gridFilter';
import type { GridFilter } from './gridFilter';
import { GridFilterPicker } from './GridFilterPicker';
import { YearGridPhoneList } from './YearGridPhoneList';
import { YearGridTable } from './YearGridTable';
import type { FocusTotals } from './YearGridTable';

type YearGridContentProps = Extract<OverTimeState, { kind: 'ready' }> & {
  onSelectMonth: (month: string) => void;
  onBudgetAction: (month: string, action: string, arg?: unknown) => void;
};

/** The month's header, then the grid of the months before it. */
export function YearGridContent({
  budgetType,
  month,
  loadingMonth,
  bounds,
  budget,
  onSelectMonth,
  onBudgetAction,
}: YearGridContentProps) {
  const { t } = useTranslation();
  const { isNarrowWidth, width } = useResponsive();
  const spending = useMonthSpending(budget);
  const onShowActivity = useShowActivity(month);
  const [filter, setFilter] = useState<GridFilter>('all');
  const state = useYearGrid({
    budgetType,
    month,
    bounds,
    // A phone shows a year as a strip under each row.
    shown: isNarrowWidth ? 12 : shownMonthsFor(width),
  });

  const focus = new Map<string, OverTimeCategory>(
    budget.groups.flatMap(group =>
      group.categories.map(entry => [entry.id, entry] as const),
    ),
  );
  const focusGroups = new Map<string, FocusTotals>(
    budget.groups.map(group => {
      const now = group.months.find(entry => entry.month === month);
      return [
        group.id,
        {
          spent: now?.spent ?? 0,
          budgeted: now?.budgeted ?? 0,
          left:
            group.categories.reduce((total, entry) => total + entry.left, 0) +
            (group.hidden?.left ?? 0),
        },
      ];
    }),
  );

  const categories =
    state.kind === 'ready'
      ? state.grid.groups.flatMap(group => group.categories)
      : [];
  const counts = Object.fromEntries(
    GRID_FILTERS.map(entry => [
      entry,
      categories.filter(category => isShown(entry, category)).length,
    ]),
  ) as Record<GridFilter, number>;
  const props = {
    budgetType,
    month,
    focus,
    focusGroups,
    filter,
    onBudgetAction,
  };

  return (
    <SheetNameProvider name={monthUtils.sheetForMonth(month)}>
      <OverTimeHeader
        budgetType={budgetType}
        budget={spending}
        bounds={bounds}
        month={month}
        loadingMonth={loadingMonth}
        onSelectMonth={onSelectMonth}
        onBudgetAction={onBudgetAction}
      />
      {isNarrowWidth && (
        <MonthActions
          budgetType={budgetType}
          budget={spending}
          month={month}
          onBudgetAction={onBudgetAction}
        />
      )}
      <GridFilterPicker value={filter} counts={counts} onChange={setFilter} />
      {state.kind === 'loading' && (
        <View style={{ alignItems: 'center', padding: 30 }}>
          <AnimatedLoading
            aria-label={t('Loading the months before')}
            style={{ width: 20, height: 20, ...styles.delayedFadeIn }}
          />
        </View>
      )}
      {state.kind === 'failed' && (
        <WealthAlert onRetry={state.retry}>
          <Trans>The months before could not be loaded.</Trans>
        </WealthAlert>
      )}
      {state.kind === 'ready' &&
        (isNarrowWidth ? (
          <YearGridPhoneList {...props} grid={state.grid} />
        ) : (
          <View
            style={{
              backgroundColor: theme.tableBackground,
              border: `1px solid ${theme.tableBorder}`,
              borderRadius: 6,
              paddingTop: 6,
              overflowX: 'auto',
            }}
          >
            <YearGridTable
              {...props}
              grid={state.grid}
              onSelectMonth={onSelectMonth}
              onShowActivity={onShowActivity}
            />
            <View
              style={{
                flexDirection: 'row',
                flexWrap: 'wrap',
                gap: '4px 18px',
                padding: '10px 14px',
                fontSize: 12,
                color: theme.pageTextSubdued,
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span
                  aria-hidden
                  style={{
                    width: 22,
                    height: 12,
                    borderRadius: 2,
                    backgroundColor: overTint,
                    boxShadow: `inset 0 2px 0 ${theme.budgetNumberNegative}`,
                  }}
                />
                <Trans>Over that month's budget</Trans>
              </span>
              <span>
                <Trans>A dim figure spent under half its budget</Trans>
              </span>
              <span>
                <Trans>
                  Usual: the middle of the last 12 finished months, one-offs
                  left out
                </Trans>
              </span>
              <span>
                <Trans>Last 3 months: against the 3 before</Trans>
              </span>
            </View>
          </View>
        ))}
    </SheetNameProvider>
  );
}
