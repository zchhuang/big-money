import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { View } from '@actual-app/components/view';
import type { BudgetType } from '@actual-app/core/shared/budget-over-time';

import { useBudgetActions } from '#budget';
import { FillMonthButton } from '#components/budget/overTime/FillMonthButton';
import { SetUpFromSpendingButton } from '#components/budget/setup/SetUpFromSpendingButton';

type NoBudgetActionsProps = { budgetType: BudgetType; month: string };

/** How to give a month its budget, as on Over time and Table. */
export function NoBudgetActions({ budgetType, month }: NoBudgetActionsProps) {
  const { isNarrowWidth } = useResponsive();
  const applyBudgetAction = useBudgetActions();
  return (
    <View
      style={{
        flexDirection: isNarrowWidth ? 'column-reverse' : 'row',
        marginLeft: isNarrowWidth ? undefined : 'auto',
        gap: 8,
      }}
    >
      <SetUpFromSpendingButton />
      <FillMonthButton
        budgetType={budgetType}
        month={month}
        onBudgetAction={(target, type, args) =>
          // The menu names its actions as plain strings.
          applyBudgetAction.mutate({
            month: target,
            type,
            args,
          } as Parameters<typeof applyBudgetAction.mutate>[0])
        }
      />
    </View>
  );
}
