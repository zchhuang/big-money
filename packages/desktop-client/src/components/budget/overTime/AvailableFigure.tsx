import { useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { Popover } from '@actual-app/components/popover';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

import { ToBudgetMovementMenu } from '#components/budget/envelope/ToBudgetMovementMenu';

import { Amount } from './Amount';
import type { BudgetType } from './overTimeModel';

type AvailableFigureProps = {
  budgetType: BudgetType;
  value: number;
  month: string;
  onBudgetAction: (month: string, action: string, arg?: unknown) => void;
};

/**
 * Envelope: the money with no category yet; press it to assign, hold or
 * cover. Tracking: what the month has saved.
 */
export function AvailableFigure({
  budgetType,
  value,
  month,
  onBudgetAction,
}: AvailableFigureProps) {
  const { t } = useTranslation();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const close = () => setIsOpen(false);
  const color = value < 0 ? theme.budgetNumberNegative : theme.pageText;
  const labelStyle = { fontSize: 12, color: theme.pageTextSubdued };

  if (budgetType === 'tracking') {
    return (
      <View>
        <span style={labelStyle}>
          <Trans>Saved</Trans>
        </span>
        <span style={{ fontSize: 22, fontWeight: 500, color }}>
          <Amount value={value} />
        </span>
      </View>
    );
  }
  return (
    <View style={{ alignItems: 'flex-start' }}>
      <span style={labelStyle}>
        {value < 0 ? <Trans>Overbudgeted</Trans> : <Trans>To budget</Trans>}
      </span>
      <Button
        ref={triggerRef}
        variant="bare"
        aria-label={t('To budget')}
        onPress={() => setIsOpen(true)}
        style={{ padding: 0, borderRadius: 2, fontSize: 22, fontWeight: 500 }}
      >
        <span
          style={{
            color,
            borderBottom: `1px dotted ${theme.pageTextSubdued}`,
          }}
        >
          <Amount value={value} />
        </span>
      </Button>
      <Popover
        triggerRef={triggerRef}
        placement="bottom"
        isOpen={isOpen}
        onOpenChange={close}
        style={{ width: 220 }}
      >
        <ToBudgetMovementMenu
          month={month}
          onBudgetAction={onBudgetAction}
          onClose={close}
        />
      </Popover>
    </View>
  );
}
