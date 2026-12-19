import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { View } from '@actual-app/components/view';
import type {
  BudgetOverTime,
  BudgetType,
} from '@actual-app/core/shared/budget-over-time';

import { SetUpFromSpendingButton } from '#components/budget/setup/SetUpFromSpendingButton';

import { CoverButton } from './CoverButton';
import { FillMonthButton } from './FillMonthButton';

type MonthActionsProps = {
  budgetType: BudgetType;
  budget: BudgetOverTime;
  month: string;
  onBudgetAction: (month: string, action: string, arg?: unknown) => void;
};

/** What can be done about the month as a whole. */
export function MonthActions({
  budgetType,
  budget,
  month,
  onBudgetAction,
}: MonthActionsProps) {
  const { isNarrowWidth } = useResponsive();
  const overspent = budget.overspent.at(0);
  const isEmpty =
    (budget.months.find(entry => entry.month === month)?.budgeted ?? 0) === 0;

  return (
    <View
      style={{
        flexDirection: isNarrowWidth ? 'column-reverse' : 'row',
        marginLeft: isNarrowWidth ? undefined : 'auto',
        gap: 8,
      }}
    >
      {isEmpty && <SetUpFromSpendingButton />}
      <FillMonthButton
        budgetType={budgetType}
        month={month}
        onBudgetAction={onBudgetAction}
      />
      {overspent && (
        <CoverButton
          // Its menu starts from the category it was opened for.
          key={overspent.id}
          category={overspent}
          month={month}
          onBudgetAction={onBudgetAction}
        />
      )}
    </View>
  );
}
