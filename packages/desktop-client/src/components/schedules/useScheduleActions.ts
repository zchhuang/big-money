import { useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { send } from '@actual-app/core/platform/client/connection';
import type { ScheduleEntity } from '@actual-app/core/types/models';

import { useNavigate } from '#hooks/useNavigate';
import { useUndo } from '#hooks/useUndo';
import { pushModal } from '#modals/modalsSlice';
import { addNotification } from '#notifications/notificationsSlice';
import { useDispatch } from '#redux';

/** Everything a person can do to one schedule. */
export function useScheduleActions({ id }: Pick<ScheduleEntity, 'id'>) {
  const { t } = useTranslation();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { isNarrowWidth } = useResponsive();
  const { showUndoNotification } = useUndo();

  async function run(change: () => Promise<unknown>, done?: string) {
    try {
      const result = await change();
      if (isRefused(result)) {
        dispatch(
          addNotification({
            notification: {
              type: 'warning',
              message: t(
                'This schedule has changed since, so nothing was done. Check its dates and try again.',
              ),
            },
          }),
        );
        return;
      }
      if (done) {
        showUndoNotification({ message: done });
      }
    } catch (error) {
      console.error('Failed to change a schedule:', error);
      dispatch(
        addNotification({
          notification: {
            type: 'error',
            message: t('That change was not saved. Please try again.'),
          },
        }),
      );
    }
  }

  return {
    edit: () => {
      if (isNarrowWidth) {
        void navigate(`/schedules/${id}`);
      } else {
        dispatch(
          pushModal({ modal: { name: 'schedule-edit', options: { id } } }),
        );
      }
    },
    post: (date: string) =>
      run(
        () => send('schedule/post-transaction', { id, date }),
        t('Transaction posted.'),
      ),
    postToday: (date: string) =>
      run(
        () => send('schedule/post-transaction', { id, date, today: true }),
        t('Transaction posted.'),
      ),
    skip: (date: string) =>
      run(
        () => send('schedule/skip-next-date', { id, date }),
        t('Date skipped.'),
      ),
    complete: () =>
      run(
        () => send('schedule/update', { schedule: { id, completed: true } }),
        t('Schedule completed.'),
      ),
    restart: () =>
      run(() =>
        send('schedule/update', {
          schedule: { id, completed: false },
          resetNextDate: true,
        }),
      ),
    remove: () =>
      run(
        () => send('schedule/delete', { id }),
        t('Schedule deleted successfully'),
      ),
  };
}

/** The date named was no longer the one to act on. */
function isRefused(result: unknown) {
  return typeof result === 'object' && result != null && 'error' in result;
}
