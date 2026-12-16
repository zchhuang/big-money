import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

import { addNotification } from '#notifications/notificationsSlice';
import type { Notification } from '#notifications/notificationsSlice';
import { useDispatch } from '#redux';
import { redo, undo } from '#undo';

type UndoActions = {
  undo: () => void;
  redo: () => void;
  /** Says what changed, with a button that undoes it. */
  showUndoNotification: (undoNotification: Notification) => void;
};

const timeout = 10000;

export function useUndo(): UndoActions {
  const dispatch = useDispatch();
  const { t } = useTranslation();

  const showUndoNotification = useCallback(
    (notification: Notification) => {
      dispatch(
        addNotification({
          notification: {
            type: 'message',
            timeout,
            isUndo: true,
            button: {
              title: t('Undo'),
              action: undo,
            },
            ...notification,
          },
        }),
      );
    },
    [dispatch, t],
  );

  return { undo, redo, showUndoNotification };
}
