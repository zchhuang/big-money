import { useTranslation } from 'react-i18next';

import * as monthUtils from '@actual-app/core/shared/months';

import { useLocale } from '#hooks/useLocale';
import { useUndo } from '#hooks/useUndo';

type UseMonthActionsProps = {
  month: string;
  onBudgetAction: (month: string, action: string, arg?: unknown) => void;
  /** Called once an action is chosen. */
  onClose: () => void;
};

/** What fills or clears a whole month, each with a way to undo it. */
export function useMonthActions({
  month,
  onBudgetAction,
  onClose,
}: UseMonthActionsProps) {
  const { t } = useTranslation();
  const locale = useLocale();
  const { showUndoNotification } = useUndo();
  const displayMonth = monthUtils.format(month, "MMMM ''yy", locale);

  function run(action: string, message?: string) {
    onBudgetAction(month, action);
    onClose();
    if (message) showUndoNotification({ message });
  }

  return {
    onCopyLastMonthBudget: () =>
      run(
        'copy-last',
        t(
          "{{displayMonth}} budgets have all been set to last month's budgeted amounts.",
          { displayMonth },
        ),
      ),
    onSetBudgetsToZero: () =>
      run(
        'set-zero',
        t('{{displayMonth}} budgets have all been set to zero.', {
          displayMonth,
        }),
      ),
    onSetMonthsAverage: (numberOfMonths: number) =>
      run(
        `set-${numberOfMonths}-avg`,
        numberOfMonths === 12
          ? t('{{displayMonth}} budgets have all been set to yearly average.', {
              displayMonth,
            })
          : t(
              '{{displayMonth}} budgets have all been set to {{numberOfMonths}} month average.',
              { displayMonth, numberOfMonths },
            ),
      ),
    onCheckTemplates: () => run('check-templates'),
    onApplyBudgetTemplates: () =>
      run(
        'apply-goal-template',
        t('{{displayMonth}} budget templates have been applied.', {
          displayMonth,
        }),
      ),
    onOverwriteWithBudgetTemplates: () =>
      run(
        'overwrite-goal-template',
        t('{{displayMonth}} budget templates have been overwritten.', {
          displayMonth,
        }),
      ),
    onEndOfMonthCleanup: () =>
      run(
        'cleanup-goal-template',
        t(
          '{{displayMonth}} end-of-month cleanup templates have been applied.',
          { displayMonth },
        ),
      ),
  };
}
