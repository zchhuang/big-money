import { useTranslation } from 'react-i18next';

import { send } from '@actual-app/core/platform/client/connection';
import type { MoneyOwedEntity } from '@actual-app/core/types/models';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { v4 as uuidv4 } from 'uuid';

import { addNotification } from '#notifications/notificationsSlice';
import { useDispatch } from '#redux';

import { moneyOwedQueries } from './queries';

function useMoneyOwedMutation<Args>(change: (args: Args) => Promise<unknown>) {
  const queryClient = useQueryClient();
  const dispatch = useDispatch();
  const { t } = useTranslation();

  return useMutation({
    mutationFn: change,
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: moneyOwedQueries.all() }),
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
  return useMoneyOwedMutation(
    (
      record: Pick<MoneyOwedEntity, 'id' | 'person' | 'amount'> &
        Partial<Pick<MoneyOwedEntity, 'repaid' | 'method'>>,
    ) => send('money-owed-set', record),
  );
}

/** Records a repayment: all that is left unless an amount is given. */
export function useRepayMoneyOwed() {
  return useMoneyOwedMutation((args: { id: string; amount?: number }) =>
    send('money-owed-repay', args),
  );
}

export function useDeleteMoneyOwed() {
  return useMoneyOwedMutation((args: { id: string }) =>
    send('money-owed-delete', args),
  );
}
