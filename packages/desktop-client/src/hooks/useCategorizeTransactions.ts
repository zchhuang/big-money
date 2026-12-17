import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { send } from '@actual-app/core/platform/client/connection';
import type { ReviewAiPass } from '@actual-app/core/server/categorization/app';

import {
  describeAiProblem,
  describeReviewOutcome,
} from '#components/review/reviewMessages';
import { hasSuggestion, whyLeft } from '#components/review/reviewQueueModel';
import { addNotification } from '#notifications/notificationsSlice';
import { useDispatch } from '#redux';

import { useNavigate } from './useNavigate';
import { useUndo } from './useUndo';

type CategorizeOptions = { ids: string[]; onSuccess: () => void };

/**
 * Categorize, outside Review: asks the AI about the uncategorized ones among
 * these transactions, then applies what is suggested, as one change that the
 * app's Undo takes back. A message says how it went.
 */
export function useCategorizeTransactions() {
  const { t } = useTranslation();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { showUndoNotification } = useUndo();
  const [isCategorizing, setIsCategorizing] = useState(false);
  const isRunning = useRef(false);
  const isGone = useRef(false);

  useEffect(() => {
    isGone.current = false;
    return () => {
      isGone.current = true;
    };
  }, []);

  function say(message: string, isFixedInSettings = false) {
    dispatch(
      addNotification({
        notification: {
          type: 'message',
          timeout: 10000,
          message,
          ...(isFixedInSettings && {
            button: {
              title: t('Open Settings'),
              action: () => void navigate('/settings/general'),
            },
          }),
        },
      }),
    );
  }

  async function askAi(only: string[]): Promise<ReviewAiPass['stopped']> {
    try {
      let pass: ReviewAiPass;
      do {
        pass = await send('categorization-ask-ai', { only });
      } while (pass.hasMore && !isGone.current);
      return pass.stopped;
    } catch {
      // What is already suggested can still be applied.
      return { reason: 'unavailable', problem: null };
    }
  }

  async function categorize({ ids, onSuccess }: CategorizeOptions) {
    if (isRunning.current) return;
    isRunning.current = true;
    setIsCategorizing(true);
    try {
      // A split transaction stands for its parts.
      const wanted = new Set(ids);
      const open = (await send('categorization-queue')).items
        .filter(
          item =>
            wanted.has(item.id) ||
            (item.parentId !== null && wanted.has(item.parentId)),
        )
        .map(item => item.id);
      if (open.length === 0) {
        say(
          t(
            'Nothing to categorize: these have a category already, or need none, like transfers.',
          ),
        );
        return;
      }

      const stopped = await askAi(open);
      // Leaving the page before the answer came means nothing is changed.
      if (isGone.current) return;
      const { count, left } = await send('categorization-apply-suggestions', {
        ids: open,
      });
      if (count > 0) onSuccess();

      // What was left says why, once the suggestions are applied.
      const asked = new Set(open);
      const reasons =
        left > 0
          ? (
              await send('categorization-queue').catch(() => ({ items: [] }))
            ).items
              .filter(item => asked.has(item.id) && !hasSuggestion(item))
              .map(whyLeft)
          : [];
      const problem =
        left > 0 && stopped ? describeAiProblem(t, stopped, true) : null;
      const message = [
        describeReviewOutcome(t, {
          kind: 'auto',
          count,
          left: reasons,
          isAiStopped: stopped !== null,
        }),
        problem?.text,
      ]
        .filter(Boolean)
        .join(' ');
      if (count > 0) showUndoNotification({ message });
      else if (message) say(message, problem?.isFixedInSettings);
    } catch {
      dispatch(
        addNotification({
          notification: {
            type: 'error',
            message: t('These transactions could not be categorized.'),
          },
        }),
      );
    } finally {
      isRunning.current = false;
      if (!isGone.current) setIsCategorizing(false);
    }
  }

  return { categorize, isCategorizing };
}
