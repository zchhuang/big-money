import { useEffect, useEffectEvent } from 'react';
import { useTranslation } from 'react-i18next';

import { send } from '@actual-app/core/platform/client/connection';
import { useQueryClient } from '@tanstack/react-query';

import { addNotification } from '#notifications/notificationsSlice';
import { payeeQueries } from '#payees';
import { useDispatch } from '#redux';

import { useSyncedPref } from './useSyncedPref';

/**
 * Tidies the names payees still have from the bank and says so, with a way
 * back: when the budget opens, and when the person turns the setting on. Only
 * once the budget is up to date, as a name given on another device must be
 * known here first, or this would replace it.
 */
export function useTidyPayeeNames({ isUpToDate }: { isUpToDate: boolean }) {
  const { t } = useTranslation();
  const dispatch = useDispatch();
  const queryClient = useQueryClient();
  const [tidyBankNames = 'true'] = useSyncedPref('tidy-bank-names');
  const isOn = String(tidyBankNames) === 'true';

  function reload() {
    return queryClient.invalidateQueries({ queryKey: payeeQueries.lists() });
  }

  const tidyPayeeNames = useEffectEvent(async () => {
    try {
      const { tidied, shared } = await send('payees-tidy-names');
      if (tidied === 0) return;
      void reload();
      const done =
        tidied === 1
          ? t('Tidied the name of 1 payee from your bank.')
          : t('Tidied the names of {{count}} payees from your bank.', {
              count: tidied,
            });
      const rest =
        shared === 0
          ? ''
          : shared === 1
            ? t('1 more would share a name: Rename all in Payees joins it.')
            : t(
                '{{count}} more would share a name: Rename all in Payees joins them.',
                { count: shared },
              );
      dispatch(
        addNotification({
          notification: {
            type: 'message',
            timeout: 10000,
            message: [done, rest].filter(Boolean).join(' '),
            button: {
              title: t('Undo'),
              action: async () => {
                await send('payees-tidied-undo');
                await reload();
              },
            },
          },
        }),
      );
    } catch {
      // The names stay as they were, until the next time the budget opens.
    }
  });

  useEffect(() => {
    if (isUpToDate && isOn) void tidyPayeeNames();
  }, [isUpToDate, isOn]);
}
