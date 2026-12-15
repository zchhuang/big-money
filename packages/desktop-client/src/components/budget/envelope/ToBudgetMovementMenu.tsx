import { useRef, useState } from 'react';

import { useFormat } from '#hooks/useFormat';
import { envelopeBudget } from '#spreadsheet/bindings';

import { ToBudgetMenu } from './budgetsummary/ToBudgetMenu';
import { CoverMenu } from './CoverMenu';
import { useEnvelopeSheetValue } from './EnvelopeBudgetComponents';
import { HoldMenu } from './HoldMenu';
import { TransferMenu } from './TransferMenu';

type ToBudgetMovementMenuProps = {
  month: string;
  onBudgetAction: (month: string, action: string, arg?: unknown) => void;
  onClose: () => void;
};

/** What can be done with the money that has no category yet. */
export function ToBudgetMovementMenu({
  month,
  onBudgetAction,
  onClose,
}: ToBudgetMovementMenuProps) {
  const format = useFormat();
  const [menuStep, _setMenuStep] = useState('actions');
  const availableValue = useEnvelopeSheetValue(envelopeBudget.toBudget) ?? 0;

  const ref = useRef<HTMLSpanElement>(null);
  // Keep focus inside the popover when the step changes.
  function setMenuStep(step: string) {
    ref.current?.focus();
    _setMenuStep(step);
  }

  return (
    <span tabIndex={-1} ref={ref}>
      {menuStep === 'actions' && (
        <ToBudgetMenu
          onTransfer={() => setMenuStep('transfer')}
          onCover={() => setMenuStep('cover')}
          onHoldBuffer={() => setMenuStep('buffer')}
          onResetHoldBuffer={() => {
            onBudgetAction(month, 'reset-hold');
            onClose();
          }}
          month={month}
          onBudgetAction={onBudgetAction}
        />
      )}
      {menuStep === 'buffer' && (
        <HoldMenu
          onClose={onClose}
          onSubmit={amount => {
            onBudgetAction(month, 'hold', { amount });
          }}
        />
      )}
      {menuStep === 'transfer' && (
        <TransferMenu
          initialAmount={availableValue}
          onClose={onClose}
          onSubmit={(amount, categoryId) => {
            onBudgetAction(month, 'transfer-available', {
              amount,
              category: categoryId,
            });
          }}
        />
      )}
      {menuStep === 'cover' && (
        <CoverMenu
          showToBeBudgeted={false}
          initialAmount={availableValue}
          onClose={onClose}
          onSubmit={(amount, categoryId) => {
            onBudgetAction(month, 'cover-overbudgeted', {
              category: categoryId,
              amount,
              currencyCode: format.currency.code,
            });
          }}
        />
      )}
    </span>
  );
}
