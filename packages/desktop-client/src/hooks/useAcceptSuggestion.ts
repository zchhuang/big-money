import { useTranslation } from 'react-i18next';

import { send } from '@actual-app/core/platform/client/connection';
import { useQueryClient } from '@tanstack/react-query';

import { addNotification } from '#notifications/notificationsSlice';
import { useDispatch } from '#redux';

import { useCategoriesById } from './useCategories';
import { REVIEW_SUMMARY_KEY, useReviewSummary } from './useReviewSummary';
import { useUndo } from './useUndo';

/**
 * Accepts the category Review suggests for one transaction, from any
 * account's table: the same choice as Accept in the review lane, on the
 * app's undo. Null until the suggestions are known.
 */
export function useAcceptSuggestion(): ((id: string) => Promise<void>) | null {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const dispatch = useDispatch();
  const { showUndoNotification } = useUndo();
  const { data: categories } = useCategoriesById();
  const suggestions = useReviewSummary()?.suggestions;
  if (!suggestions) return null;
  return async (id: string) => {
    const shown = suggestions[id];
    if (!shown) return;
    const result = await send('categorization-approve', {
      items: [{ id, shown }],
      seen: true,
    });
    await queryClient.invalidateQueries({ queryKey: REVIEW_SUMMARY_KEY });
    if (result.applied.length > 0) {
      showUndoNotification({
        message: t('Categorized as {{category}}.', {
          category: categories?.list[shown]?.name ?? '',
          interpolation: { escapeValue: false },
        }),
      });
    } else {
      dispatch(
        addNotification({
          notification: {
            type: 'error',
            message: t(
              'Not changed: the transaction was categorized elsewhere, or its suggestion changed.',
            ),
          },
        }),
      );
    }
  };
}
