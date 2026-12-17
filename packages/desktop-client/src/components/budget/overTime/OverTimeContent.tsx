import { Trans } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';

import { Link } from '#components/common/Link';
import { useNavigate } from '#hooks/useNavigate';
import { SheetNameProvider } from '#hooks/useSheetName';

import { MonthActions } from './MonthActions';
import { MonthLineSection } from './MonthLineSection';
import { OverallChart } from './OverallChart';
import { OverTimeHeader } from './OverTimeHeader';
import type { OverTimeState } from './useBudgetOverTime';
import { useMonthBills } from './useMonthBills';
import { WhereItWent } from './WhereItWent';

type OverTimeContentProps = Extract<OverTimeState, { kind: 'ready' }> & {
  onSelectMonth: (month: string) => void;
  onBudgetAction: (month: string, action: string, arg?: unknown) => void;
};

/** How the month stands, where the money went, and the months before. */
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
  const navigate = useNavigate();
  const today = monthUtils.currentDay();
  const bills = useMonthBills(month, today);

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
      <MonthLineSection
        budgetType={budgetType}
        budget={budget}
        month={month}
        today={today}
        bills={bills}
      />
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
          gridTemplateColumns: atLeastMediumWidth
            ? 'minmax(0, 8fr) minmax(0, 5fr)'
            : 'minmax(0, 1fr)',
          alignItems: 'start',
          gap: isNarrowWidth ? 10 : 16,
        }}
      >
        <WhereItWent
          budgetType={budgetType}
          budget={budget}
          month={month}
          bills={bills}
          onSelectMonth={onSelectMonth}
          onBudgetAction={onBudgetAction}
          onShowActivity={onShowActivity}
        />
        <OverallChart
          budget={budget}
          month={month}
          onSelectMonth={onSelectMonth}
        />
      </View>
      <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
        <Trans>
          Add, rename, hide or sort categories in the{' '}
          <Link variant="internal" to="/budget/table">
            table
          </Link>
          .
        </Trans>
      </span>
    </SheetNameProvider>
  );
}
