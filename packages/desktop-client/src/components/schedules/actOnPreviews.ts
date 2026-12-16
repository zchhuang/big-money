import { send } from '@actual-app/core/platform/client/connection';
import type { TransactionEntity } from '@actual-app/core/types/models';
import { t } from 'i18next';

import { addNotification } from '#notifications/notificationsSlice';
import type { AppDispatch } from '#redux/store';

export type PreviewAction =
  | 'skip'
  | 'post-transaction'
  | 'post-transaction-today'
  | 'complete';

/** A row for a date to come is `preview/<schedule id>/<date>`. */
export function parsePreviewId(id: TransactionEntity['id']) {
  const [, scheduleId, date = ''] = id.split('/');
  return { scheduleId, date };
}

/**
 * Posts or skips the dates these rows of an account show, oldest first, as only
 * the first date owed can be. The engine checks each, and says no to one that is
 * already paid.
 */
export async function actOnPreviews(
  action: PreviewAction,
  ids: readonly TransactionEntity['id'][],
  dispatch: AppDispatch,
) {
  const rows = ids
    .map(parsePreviewId)
    .sort((a, b) => a.date.localeCompare(b.date));
  let hasRefusal = false;
  for (const { scheduleId: id, date } of rows) {
    if (action === 'complete') {
      await send('schedule/update', { schedule: { id, completed: true } });
      continue;
    }
    const refusal =
      action === 'skip'
        ? await send('schedule/skip-next-date', { id, date })
        : await send('schedule/post-transaction', {
            id,
            date,
            today: action === 'post-transaction-today',
          });
    hasRefusal ||= refusal != null;
  }
  if (hasRefusal) {
    dispatch(
      addNotification({
        notification: {
          type: 'warning',
          message:
            rows.length === 1
              ? t(
                  'Nothing was done. This date is already paid, or an earlier one comes first. Schedules shows what is owed.',
                )
              : t(
                  'Some dates were left alone. They are already paid, or an earlier one comes first. Schedules shows what is owed.',
                ),
        },
      }),
    );
  }
}
