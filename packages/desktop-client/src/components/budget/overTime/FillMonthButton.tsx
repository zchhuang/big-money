import { useRef, useState } from 'react';
import { Trans } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { SvgExpandArrow } from '@actual-app/components/icons/v0';
import { Popover } from '@actual-app/components/popover';
import { styles } from '@actual-app/components/styles';
import type { BudgetType } from '@actual-app/core/shared/budget-over-time';

import { BudgetMonthMenu as EnvelopeMonthMenu } from '#components/budget/envelope/budgetsummary/BudgetMonthMenu';
import { BudgetMonthMenu as TrackingMonthMenu } from '#components/budget/tracking/budgetsummary/BudgetMonthMenu';
import { useMonthActions } from '#components/budget/useMonthActions';
import { useNavigate } from '#hooks/useNavigate';

type FillMonthButtonProps = {
  budgetType: BudgetType;
  month: string;
  onBudgetAction: (month: string, action: string, arg?: unknown) => void;
};

/** Budget the whole month at once: suggestions, copy, averages or zero. */
export function FillMonthButton({
  budgetType,
  month,
  onBudgetAction,
}: FillMonthButtonProps) {
  const { isNarrowWidth } = useResponsive();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const navigate = useNavigate();
  const { onEndOfMonthCleanup, ...fillActions } = useMonthActions({
    month,
    onBudgetAction,
    onClose: () => setIsOpen(false),
  });
  const actions = {
    ...fillActions,
    onSuggestFromSpending: () => void navigate('/budget/suggest'),
  };
  return (
    <>
      <Button
        ref={triggerRef}
        onPress={() => setIsOpen(true)}
        style={{
          gap: 6,
          minHeight: isNarrowWidth ? styles.mobileMinHeight : undefined,
        }}
      >
        <Trans>Fill the month</Trans>
        <SvgExpandArrow width={7} height={7} />
      </Button>
      <Popover
        triggerRef={triggerRef}
        placement="bottom end"
        isOpen={isOpen}
        onOpenChange={setIsOpen}
      >
        {budgetType === 'tracking' ? (
          <TrackingMonthMenu {...actions} />
        ) : (
          <EnvelopeMonthMenu
            {...actions}
            onEndOfMonthCleanup={onEndOfMonthCleanup}
          />
        )}
      </Popover>
    </>
  );
}
