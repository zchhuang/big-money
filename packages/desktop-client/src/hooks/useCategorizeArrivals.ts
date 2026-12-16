import { useTranslation } from 'react-i18next';

import { send } from '@actual-app/core/platform/client/connection';

import { addNotification } from '#notifications/notificationsSlice';
import { useDispatch } from '#redux';

import { useNavigate } from './useNavigate';

/**
 * Categorizes what bank sync just added, if the person turned that on in
 * Settings, and says so with a way to see it. The server side decides; trouble
 * leaves the transactions in Review, as with the setting off.
 */
export function useCategorizeArrivals() {
  const { t } = useTranslation();
  const dispatch = useDispatch();
  const navigate = useNavigate();

  return async function categorizeArrivals(ids: string[]) {
    if (ids.length === 0) return;
    try {
      const { count } = await send('categorization-arrivals', { ids });
      if (count === 0) return;
      dispatch(
        addNotification({
          notification: {
            type: 'message',
            timeout: 10000,
            message: t('Categorized {{count}} new transactions.', {
              count,
              defaultValue_one: 'Categorized {{count}} new transaction.',
            }),
            button: {
              title: t('See them'),
              action: () =>
                void navigate('/review', { state: { showAutomatic: true } }),
            },
          },
        }),
      );
    } catch {
      // They wait in Review.
    }
  };
}
