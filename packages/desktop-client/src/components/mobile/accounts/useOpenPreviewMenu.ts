import type { TransactionEntity } from '@actual-app/core/types/models';

import { actOnPreviews } from '#components/schedules/actOnPreviews';
import type { PreviewAction } from '#components/schedules/actOnPreviews';
import { collapseModals, pushModal } from '#modals/modalsSlice';
import { useDispatch } from '#redux';

/** What can be done to a date to come, from its row in an account. */
export function useOpenPreviewMenu() {
  const dispatch = useDispatch();

  return (transactionId: TransactionEntity['id']) => {
    const act = async (action: PreviewAction) => {
      await actOnPreviews(action, [transactionId], dispatch);
      dispatch(collapseModals({ rootModalName: 'scheduled-transaction-menu' }));
    };
    dispatch(
      pushModal({
        modal: {
          name: 'scheduled-transaction-menu',
          options: {
            transactionId,
            onPost: (_id, today = false) =>
              void act(today ? 'post-transaction-today' : 'post-transaction'),
            onSkip: () => void act('skip'),
            onComplete: () => void act('complete'),
          },
        },
      }),
    );
  };
}
