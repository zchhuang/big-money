import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { listen, send } from '@actual-app/core/platform/client/connection';
import type {
  NameLeftReason,
  PayeeNameSuggestions,
} from '@actual-app/core/server/payees/suggest-names';
import type { AiFailure } from '@actual-app/core/types/models';
import { useQueryClient } from '@tanstack/react-query';

import { useUndo } from '#hooks/useUndo';
import { payeeQueries } from '#payees';

export type RenameAllOutcome = {
  named: number;
  joined: number;
  left: NameLeftReason[];
  stopped: AiFailure | null;
};

/**
 * Renames every payee that still goes by the bank's wording, without showing
 * the names first: what the AI suggests, then the rest tidied, as one change
 * that Undo takes back. Like Categorize all in Review, it changes nothing for
 * someone who left the page before the answer came.
 */
export function useRenameAllPayees() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { showUndoNotification } = useUndo();
  const [isRenaming, setIsRenaming] = useState(false);
  const [outcome, setOutcome] = useState<RenameAllOutcome | null>(null);
  const [hasFailed, setHasFailed] = useState(false);
  const isRunning = useRef(false);
  const isGone = useRef(false);

  useEffect(() => {
    isGone.current = false;
    // What was said may not be true any more.
    const unlisten = listen('undo-event', () => setOutcome(null));
    return () => {
      isGone.current = true;
      unlisten();
    };
  }, []);

  async function renameAll() {
    if (isRunning.current) return;
    isRunning.current = true;
    setIsRenaming(true);
    setOutcome(null);
    setHasFailed(false);
    try {
      let found: PayeeNameSuggestions;
      try {
        found = await send('payees-suggest-names', { isUnseen: true });
      } catch {
        // Names can still be tidied without an answer.
        found = {
          suggestions: [],
          left: [],
          stopped: { reason: 'unavailable', problem: null },
        };
      }
      if (isGone.current) return;
      const { named, joined, payeeIds } = await send('payees-apply-names', {
        names: found.suggestions.map(({ name, payees }) => ({
          name,
          payeeIds: payees.map(payee => payee.id),
        })),
        isAll: true,
      });
      void queryClient.invalidateQueries({ queryKey: payeeQueries.lists() });
      const renamed = new Set(payeeIds);
      setOutcome({
        named,
        joined,
        left: found.left
          .filter(({ id }) => !renamed.has(id))
          .map(({ why }) => why),
        stopped: found.stopped,
      });
      if (named > 0) {
        showUndoNotification({
          message:
            named === 1
              ? t('Renamed 1 payee.')
              : t('Renamed {{count}} payees.', { count: named }),
        });
      }
    } catch {
      setHasFailed(true);
    } finally {
      isRunning.current = false;
      setIsRenaming(false);
    }
  }

  return { renameAll, isRenaming, outcome, hasFailed };
}
