import { Trans } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';

import { Link } from '#components/common/Link';
import { useNavigate } from '#hooks/useNavigate';
import { SheetNameProvider } from '#hooks/useSheetName';
import { useWideLayout } from '#hooks/useWideLayout';

import { GroupPanel } from './GroupPanel';
import { MonthActions } from './MonthActions';
import { MonthByGroup } from './MonthByGroup';
import { MonthLineSection } from './MonthLineSection';
import { OverallChart } from './OverallChart';
import { OverTimeHeader } from './OverTimeHeader';
import type { OverTimeState } from './useBudgetOverTime';

type OverTimeContentProps = Extract<OverTimeState, { kind: 'ready' }> & {
  onSelectMonth: (month: string) => void;
  onBudgetAction: (month: string, action: string, arg?: unknown) => void;
};

/** How the month stands, then the budget over time, as a whole and by group. */
export function OverTimeContent({
  budgetType,
  month,
  loadingMonth,
  bounds,
  budget,
  onSelectMonth,
  onBudgetAction,
}: OverTimeContentProps) {
  const { isNarrowWidth, atLeastMediumWidth } = useResponsive();
  const { isWide } = useWideLayout();
  const navigate = useNavigate();
  // One or two groups cannot fill a wide row without pulling a category away
  // from its figures, so they sit beside the chart.
  const isBeside = isWide && budget.groups.length <= 2;

  function onShowActivity(categoryId: string) {
    if (isNarrowWidth) {
      void navigate(`/categories/${categoryId}?month=${month}`);
      return;
    }
    void navigate('/accounts', {
      state: {
        goBack: true,
        filterConditions: [
          { field: 'category', op: 'is', value: categoryId, type: 'id' },
          {
            field: 'date',
            op: 'is',
            value: month,
            options: { month: true },
            type: 'date',
          },
        ],
        categoryId,
      },
    });
  }

  return (
    <SheetNameProvider name={monthUtils.sheetForMonth(month)}>
      <OverTimeHeader
        budgetType={budgetType}
        budget={budget}
        bounds={bounds}
        month={month}
        loadingMonth={loadingMonth}
        onSelectMonth={onSelectMonth}
        onBudgetAction={onBudgetAction}
      />
      <MonthLineSection budgetType={budgetType} budget={budget} month={month} />
      {isNarrowWidth && (
        <MonthActions
          budgetType={budgetType}
          budget={budget}
          month={month}
          onBudgetAction={onBudgetAction}
        />
      )}
      <View
        style={{
          display: 'grid',
          gridTemplateColumns: isBeside
            ? 'minmax(0, 4fr) minmax(0, 5fr)'
            : 'minmax(0, 1fr)',
          alignItems: 'start',
          gap: isBeside ? 16 : 14,
        }}
      >
        <View
          style={{
            display: 'grid',
            gridTemplateColumns:
              atLeastMediumWidth && !isBeside
                ? 'minmax(0, 1fr) 320px'
                : 'minmax(0, 1fr)',
            alignItems: 'start',
            gap: isNarrowWidth ? 10 : 16,
          }}
        >
          <OverallChart
            budget={budget}
            month={month}
            onSelectMonth={onSelectMonth}
          />
          {!isNarrowWidth && <MonthByGroup budget={budget} month={month} />}
        </View>
        <View
          style={{
            display: 'grid',
            gridTemplateColumns: isNarrowWidth
              ? 'repeat(2, minmax(0, 1fr))'
              : isWide
                ? // Four across at most.
                  'repeat(auto-fit, minmax(max(420px, 25% - 12px), 1fr))'
                : 'repeat(auto-fit, minmax(340px, 1fr))',
            alignItems: 'start',
            gap: isNarrowWidth ? 10 : 16,
          }}
        >
          {budget.groups.map(group => (
            <GroupPanel
              key={group.id}
              budgetType={budgetType}
              group={group}
              month={month}
              current={monthUtils.currentMonth()}
              needsAttention={group.categories.some(
                ({ isOverspent }) => isOverspent,
              )}
              onSelectMonth={onSelectMonth}
              onBudgetAction={onBudgetAction}
              onShowActivity={onShowActivity}
            />
          ))}
        </View>
      </View>
      {isNarrowWidth && <MonthByGroup budget={budget} month={month} />}
      <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
        <Trans>
          Each group has its own scale. Add, rename, hide or sort categories in
          the{' '}
          <Link variant="internal" to="/budget/table">
            table
          </Link>
          .
        </Trans>
      </span>
    </SheetNameProvider>
  );
}
