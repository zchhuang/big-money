import { useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { theme } from '@actual-app/components/theme';
import type {
  BudgetType,
  OverTimeCategory,
} from '@actual-app/core/shared/budget-over-time';

import { Amount } from '#components/budget/overTime/Amount';
import { AssignCell } from '#components/budget/overTime/AssignCell';
import { LeftCell } from '#components/budget/overTime/LeftCell';
import { useFigureLabel } from '#components/budget/overTime/useFigureLabel';

import { focusTint } from './gridColors';

type FocusCellsProps = {
  budgetType: BudgetType;
  category: OverTimeCategory;
  month: string;
  onBudgetAction: (month: string, action: string, arg?: unknown) => void;
  onShowActivity: (categoryId: string) => void;
};

const cell = { backgroundColor: focusTint };

/** The month chosen: what a category was given, spent and has left. */
export function FocusCells({
  budgetType,
  category,
  month,
  onBudgetAction,
  onShowActivity,
}: FocusCellsProps) {
  const { t } = useTranslation();
  const labelOf = useFigureLabel();
  return (
    <>
      <td style={{ ...cell, borderLeft: `1px solid ${theme.pageTextSubdued}` }}>
        <AssignCell
          name={category.name}
          value={category.budgeted}
          onAssign={amount =>
            onBudgetAction(month, 'budget-amount', {
              category: category.id,
              amount,
            })
          }
        />
      </td>
      <td style={cell}>
        <Button
          variant="bare"
          aria-label={labelOf(
            t('Transactions in {{name}}', { name: category.name }),
            category.spent,
          )}
          onPress={() => onShowActivity(category.id)}
          style={{
            display: 'inline-flex',
            justifyContent: 'flex-end',
            padding: '2px 0 2px 6px',
            fontSize: 'inherit',
            color:
              category.spent > category.budgeted
                ? theme.budgetNumberNegative
                : undefined,
          }}
        >
          <Amount value={category.spent} />
        </Button>
      </td>
      <td style={cell}>
        <LeftCell
          budgetType={budgetType}
          category={category}
          month={month}
          onBudgetAction={onBudgetAction}
        />
      </td>
    </>
  );
}
