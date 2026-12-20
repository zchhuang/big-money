import { Trans } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';

import { Link } from '#components/common/Link';
import { SheetNameProvider } from '#hooks/useSheetName';

import { MonthActions } from './MonthActions';
import { MonthLineSection } from './MonthLineSection';
import { OverallChart } from './OverallChart';
import { OverTimeHeader } from './OverTimeHeader';
import type { OverTimeState } from './useBudgetOverTime';
import { useMonthBills } from './useMonthBills';
import { useMonthSpending } from './useMonthSpending';
import { useShowActivity } from './useShowActivity';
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
  const today = monthUtils.currentDay();
  const bills = useMonthBills(month, today);
  // What is kept outside the month (L064) is not spending. "Where it went"
  // shows it as a row of its own, so it has the budget as it is.
  const spending = useMonthSpending(budget);
  const onShowActivity = useShowActivity(month);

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
      <MonthLineSection
        budgetType={budgetType}
        budget={spending}
        month={month}
        today={today}
        bills={bills}
      />
      {isNarrowWidth && (
        <MonthActions
          budgetType={budgetType}
          budget={spending}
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
          budget={spending}
          month={month}
          onSelectMonth={onSelectMonth}
        />
      </View>
      <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
        <Trans>
          Add, rename, hide or sort categories in the{' '}
          <Link variant="internal" to="/budget/classic">
            classic table
          </Link>
          .
        </Trans>
      </span>
    </SheetNameProvider>
  );
}
