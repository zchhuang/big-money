import { useEffect, useRef } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import type {
  BudgetType,
  OverTimeGroup,
} from '@actual-app/core/shared/budget-over-time';
import { css } from '@emotion/css';

import { Amount } from './Amount';
import { AssignCell } from './AssignCell';
import { LeftCell } from './LeftCell';
import { useLinkedCategory } from './useBudgetLink';
import { useFigureLabel } from './useFigureLabel';

const tableClass = css({
  width: '100%',
  tableLayout: 'fixed',
  borderCollapse: 'collapse',
  fontSize: 13,
  '& th, & td': {
    padding: '5px 0 5px 6px',
    borderBottom: `1px solid ${theme.tableBorder}`,
    textAlign: 'right',
    fontWeight: 400,
  },
  '& tr > :first-child': { paddingLeft: 0, textAlign: 'left' },
  '& thead th': { fontSize: 11, color: theme.pageTextSubdued },
  '& tbody tr:last-child > *': { borderBottom: 0 },
  // There the figures are as tall as a fingertip already.
  [styles.narrowWidthMedia]: { '& tbody td': { paddingBlock: 0 } },
});

type CategoryTableProps = {
  budgetType: BudgetType;
  group: OverTimeGroup;
  month: string;
  onBudgetAction: (month: string, action: string, arg?: unknown) => void;
  onShowActivity: (categoryId: string) => void;
};

/** A group's categories in the month chosen, each figure ready to act on. */
export function CategoryTable({
  budgetType,
  group: { name, categories, hidden },
  month,
  onBudgetAction,
  onShowActivity,
}: CategoryTableProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const labelOf = useFigureLabel();
  const linked = useLinkedCategory();
  const linkedRow = useRef<HTMLTableRowElement>(null);
  useEffect(() => {
    if (linked) linkedRow.current?.scrollIntoView?.({ block: 'center' });
  }, [linked]);
  return (
    <table className={tableClass} aria-label={name}>
      <colgroup>
        <col style={{ width: '31%' }} />
        <col style={{ width: '23%' }} />
        <col style={{ width: '23%' }} />
        <col style={{ width: '23%' }} />
      </colgroup>
      <thead>
        <tr>
          <th scope="col">
            <Trans>Category</Trans>
          </th>
          <th scope="col">
            <Trans>Spent</Trans>
          </th>
          <th scope="col">
            <Trans>Budgeted</Trans>
          </th>
          <th scope="col">
            <Trans>Left</Trans>
          </th>
        </tr>
      </thead>
      <tbody>
        {categories.map(category => (
          <tr
            key={category.id}
            ref={category.id === linked ? linkedRow : undefined}
            aria-current={category.id === linked ? 'true' : undefined}
          >
            <th
              scope="row"
              style={{
                overflowWrap: 'anywhere',
                ...(category.id === linked && {
                  boxShadow: `inset 3px 0 0 ${theme.warningText}`,
                  paddingLeft: 9,
                }),
              }}
            >
              {category.name}
            </th>
            <td>
              <Button
                variant="bare"
                aria-label={labelOf(
                  t('Transactions in {{name}}', { name: category.name }),
                  category.spent,
                )}
                onPress={() => onShowActivity(category.id)}
                style={{
                  minHeight: isNarrowWidth ? styles.mobileMinHeight : undefined,
                  display: 'inline-flex',
                  justifyContent: 'flex-end',
                  padding: '2px 0 2px 6px',
                  fontSize: 'inherit',
                }}
              >
                <Amount value={category.spent} />
              </Button>
            </td>
            <td>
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
            <td>
              <LeftCell
                budgetType={budgetType}
                category={category}
                month={month}
                onBudgetAction={onBudgetAction}
              />
            </td>
          </tr>
        ))}
        {hidden && (
          <tr style={{ color: theme.pageTextSubdued }}>
            <th scope="row">
              <Trans>Hidden categories</Trans>
            </th>
            <td>
              <Amount value={hidden.spent} />
            </td>
            <td>
              <Amount value={hidden.budgeted} />
            </td>
            <td>
              <Amount value={hidden.left} />
            </td>
          </tr>
        )}
      </tbody>
    </table>
  );
}
