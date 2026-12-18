import { useTranslation } from 'react-i18next';

import { send } from '@actual-app/core/platform/client/connection';
import type { MoneyOwedEntity } from '@actual-app/core/types/models';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { v4 as uuidv4 } from 'uuid';

import { useUndo } from '#hooks/useUndo';
import { addNotification } from '#notifications/notificationsSlice';
import { useDispatch } from '#redux';

import { moneyOwedQueries } from './queries';

/**
 * Each change says what it did, with an Undo: the app's undo takes it back,
 * and on a phone that is the only way to.
 */
function useMoneyOwedMutation<Args>(
  change: (args: Args) => Promise<unknown>,
  done: string,
) {
  const queryClient = useQueryClient();
  const dispatch = useDispatch();
  const { t } = useTranslation();
  const { showUndoNotification } = useUndo();

  return useMutation({
    mutationFn: change,
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: moneyOwedQueries.all(),
      });
      showUndoNotification({ message: done });
    },
    onError: error => {
      dispatch(
        addNotification({
          notification: {
            id: uuidv4(),
            type: 'error',
            message: t('What is owed could not be saved.'),
            pre: error.message,
          },
        }),
      );
    },
  });
}

/** Marks a transaction as owed back, or changes what is owed on it. */
export function useSetMoneyOwed() {
  const { t } = useTranslation();
  return useMoneyOwedMutation(
    (
      record: Pick<MoneyOwedEntity, 'id' | 'person' | 'amount'> &
        Partial<Pick<MoneyOwedEntity, 'repaid' | 'method'>>,
    ) => send('money-owed-set', record),
    t('What is owed is saved.'),
  );
}

/** Records a repayment: all that is left unless an amount is given. */
export function useRepayMoneyOwed() {
  const { t } = useTranslation();
  return useMoneyOwedMutation(
    (args: { id: string; amount?: number }) => send('money-owed-repay', args),
    t('Marked as paid back.'),
  );
}

export function useDeleteMoneyOwed() {
  const { t } = useTranslation();
  return useMoneyOwedMutation(
    (args: { id: string }) => send('money-owed-delete', args),
    t('No longer marked as owed.'),
  );
}
