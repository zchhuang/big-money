import { useTranslation } from 'react-i18next';

import { send } from '@actual-app/core/platform/client/connection';
import { useMutation } from '@tanstack/react-query';

import { useUndo } from '#hooks/useUndo';

export type BudgetToSet = { category: string; amount: number; was: number };

/** Sets the month's budgets in one step, which one undo takes back. */
export function useSetBudgets(month: string) {
  const { t } = useTranslation();
  const { showUndoNotification } = useUndo();
  return useMutation({
    mutationFn: (amounts: BudgetToSet[]) =>
      send('budget/set-amounts', { month, amounts }),
    // The budget is on this device.
    networkMode: 'always',
    onSuccess: (conflict, amounts) => {
      if (conflict) return;
      showUndoNotification({
        message:
          amounts.length === 1
            ? t('One budget changed.')
            : t('{{count}} budgets changed.', { count: amounts.length }),
      });
    },
  });
}
