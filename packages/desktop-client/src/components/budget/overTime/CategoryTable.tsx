import { useEffect, useRef } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import type { ShareGroup } from '@actual-app/core/shared/budget-month-shares';
import type { BudgetType } from '@actual-app/core/shared/budget-over-time';
import { css } from '@emotion/css';

import { AfterBills } from './AfterBills';
import { Amount } from './Amount';
import { AssignCell } from './AssignCell';
import { LeftCell } from './LeftCell';
import { SERIES_COLORS } from './seriesColors';
import { ShareBar } from './ShareBar';
import { SHARE_COLUMNS } from './shareColumns';
import { useLinkedCategory } from './useBudgetLink';
import { useFigureLabel } from './useFigureLabel';

const rowClass = css({
  display: 'grid',
  gridTemplateColumns: SHARE_COLUMNS.desktop,
  alignItems: 'center',
  columnGap: 10,
  padding: '3px 0',
  textAlign: 'right',
  '& > [role=rowheader]': { paddingLeft: 18, textAlign: 'left' },
  [styles.narrowWidthMedia]: {
    gridTemplateColumns: SHARE_COLUMNS.phone,
    columnGap: 6,
    // There the figures are as tall as a fingertip already.
    padding: '0 0 6px',
    '& > [role=rowheader]': { paddingLeft: 0 },
  },
});

const visuallyHidden = {
  position: 'absolute',
  width: 1,
  height: 1,
  overflow: 'hidden',
  clipPath: 'inset(50%)',
} as const;

type CategoryTableProps = {
  budgetType: BudgetType;
  group: ShareGroup;
  month: string;
  onBudgetAction: (month: string, action: string, arg?: unknown) => void;
  onShowActivity: (categoryId: string) => void;
};

/** A group's categories in the month chosen, each figure ready to act on. */
export function CategoryTable({
  budgetType,
  group: { name, categories, hidden, colorIndex },
  month,
  onBudgetAction,
  onShowActivity,
}: CategoryTableProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const labelOf = useFigureLabel();
  const linked = useLinkedCategory();
  const linkedRow = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (linked) linkedRow.current?.scrollIntoView?.({ block: 'center' });
  }, [linked]);
  const color = SERIES_COLORS[colorIndex];
  const scale = Math.max(
    ...categories.map(({ spent, due, budgeted }) =>
      Math.max(spent + due, budgeted),
    ),
    0,
  );
  // On a phone the bar is the last cell, on a line of its own.
  const barCell = (category: (typeof categories)[number]) => (
    <span
      role="presentation"
      style={{ gridColumn: isNarrowWidth ? '1 / -1' : '2 / 4' }}
    >
      <ShareBar {...category} scale={scale} color={color} />
    </span>
  );
  return (
    <div
      role="table"
      aria-label={name}
      style={{ position: 'relative', fontSize: 13 }}
    >
      <div
        role="row"
        className={rowClass}
        style={{
          fontSize: 11,
          color: theme.pageTextSubdued,
          // Elsewhere the list has its headings once, above every group.
          ...(!isNarrowWidth && visuallyHidden),
        }}
      >
        <span role="columnheader" style={{ textAlign: 'left' }}>
          <Trans>Category</Trans>
        </span>
        <span role="columnheader">
          <Trans>Spent</Trans>
        </span>
        <span role="columnheader">
          <Trans>Budgeted</Trans>
        </span>
        <span role="columnheader">
          <Trans>Left</Trans>
        </span>
      </div>
      {categories.map(category => (
        <div
          key={category.id}
          ref={category.id === linked ? linkedRow : undefined}
          role="row"
          aria-current={category.id === linked ? 'true' : undefined}
          className={rowClass}
          style={
            category.id === linked
              ? { backgroundColor: theme.tableRowBackgroundHighlight }
              : undefined
          }
        >
          <span role="rowheader" style={{ overflowWrap: 'anywhere' }}>
            {category.name}
          </span>
          {!isNarrowWidth && barCell(category)}
          <span role="cell">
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
          </span>
          <span role="cell">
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
          </span>
          <span role="cell">
            <LeftCell
              budgetType={budgetType}
              category={category}
              month={month}
              onBudgetAction={onBudgetAction}
            />
            <AfterBills left={category.left} due={category.due} />
          </span>
          {isNarrowWidth && barCell(category)}
        </div>
      ))}
      {hidden && (
        <div
          role="row"
          className={rowClass}
          style={{ color: theme.pageTextSubdued }}
        >
          <span role="rowheader">
            <Trans>Hidden categories</Trans>
          </span>
          {!isNarrowWidth && <span style={{ gridColumn: '2 / 4' }} />}
          <span role="cell">
            <Amount value={hidden.spent} />
          </span>
          <span role="cell">
            <Amount value={hidden.budgeted} />
          </span>
          <span role="cell">
            <Amount value={hidden.left} />
          </span>
        </div>
      )}
    </div>
  );
}
