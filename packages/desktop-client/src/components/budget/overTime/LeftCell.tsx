import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { SvgArrowThinRight } from '@actual-app/components/icons/v1';
import { Popover } from '@actual-app/components/popover';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import type {
  BudgetType,
  OverTimeCategory,
} from '@actual-app/core/shared/budget-over-time';

import { BalanceMovementMenu } from '#components/budget/envelope/BalanceMovementMenu';
import { BalanceMenu } from '#components/budget/tracking/BalanceMenu';

import { Amount } from './Amount';
import { useFigureLabel } from './useFigureLabel';

type LeftCellProps = {
  budgetType: BudgetType;
  category: OverTimeCategory;
  month: string;
  onBudgetAction: (month: string, action: string, arg?: unknown) => void;
};

/** What a category has left; press it to move money, or to cover it. */
export function LeftCell({
  budgetType,
  category: { id, name, left, rollsOver },
  month,
  onBudgetAction,
}: LeftCellProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const labelOf = useFigureLabel();
  const label = labelOf(t('Left in {{name}}', { name }), left);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const close = () => setIsOpen(false);
  return (
    <>
      <Button
        ref={triggerRef}
        variant="bare"
        aria-label={rollsOver ? t('{{label}}, rolls over', { label }) : label}
        onPress={() => setIsOpen(true)}
        style={{
          minHeight: isNarrowWidth ? styles.mobileMinHeight : undefined,
          display: 'inline-flex',
          justifyContent: 'flex-end',
          padding: isNarrowWidth ? '2px 0' : '2px 0 2px 6px',
          borderRadius: 2,
          fontSize: 'inherit',
          color: left < 0 ? theme.budgetNumberNegative : undefined,
        }}
      >
        {left < 0 && <span aria-hidden>!&nbsp;</span>}
        <span style={{ borderBottom: `1px dotted ${theme.pageTextSubdued}` }}>
          <Amount value={left} />
        </span>
        {rollsOver && (
          <SvgArrowThinRight
            aria-hidden
            style={{ width: 8, height: 8, marginLeft: 3 }}
          />
        )}
      </Button>
      <Popover
        triggerRef={triggerRef}
        placement="bottom end"
        isOpen={isOpen}
        onOpenChange={close}
        style={{ minWidth: 200 }}
      >
        {budgetType === 'tracking' ? (
          <BalanceMenu
            categoryId={id}
            onCarryover={flag => {
              onBudgetAction(month, 'carryover', { category: id, flag });
              close();
            }}
          />
        ) : (
          <BalanceMovementMenu
            categoryId={id}
            month={month}
            onBudgetAction={onBudgetAction}
            onClose={close}
          />
        )}
      </Popover>
    </>
  );
}
