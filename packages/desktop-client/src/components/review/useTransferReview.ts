import { useEffect, useRef, useState } from 'react';

import { listen, send } from '@actual-app/core/platform/client/connection';
import type { TransferReviewItem } from '@actual-app/core/server/financial-sync/transfers';
import type { TransferDecision } from '@actual-app/core/types/models';

export type TransferOutcome =
  | 'linked'
  | 'rejected'
  | 'unlinked'
  | 'categorized'
  | 'deleted'
  | 'undone'
  /** A funding match linked, or kept apart (W2.2 slice 3). */
  | 'matched'
  | 'kept-apart';

export type TransferNotice =
  | { kind: 'outcome'; outcome: TransferOutcome; applied: boolean }
  | { kind: 'problem'; error: string };

type UndoEntry = {
  matchId: string;
  /** The match's revision after the decision. */
  revision: number;
  before: Pick<TransferReviewItem['entry'], 'status' | 'decidedBy'>;
};

// Refusals no retry gets past: such an Undo is dropped.
const STALE_UNDO = new Set([
  'financial-transfer-changed',
  'financial-transfer-not-found',
  'financial-transfer-conflict',
  'financial-transfer-decision-not-allowed',
]);

/**
 * The review queue's transfers and the user's decisions about them. Each
 * decision goes to the server, which the budget then follows; the list
 * reloads after, so what is shown is what was decided. Undo reaches the
 * decisions made on this visit, newest first.
 */
export function useTransferReview() {
  const [items, setItems] = useState<TransferReviewItem[] | null>(null);
  // A budget without the financial server (a local budget, signed out) has
  // no transfers to review: the section stays hidden.
  const [isAvailable, setIsAvailable] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [notice, setNotice] = useState<TransferNotice | null>(null);
  const [undoStack, setUndoStack] = useState<UndoEntry[]>([]);
  const generation = useRef(0);

  async function reload() {
    const current = ++generation.current;
    try {
      const result = await send('financial-transfers-review');
      if (current !== generation.current) return;
      if ('error' in result) {
        setIsAvailable(false);
        setItems([]);
      } else {
        setIsAvailable(true);
        setItems(result.data);
      }
    } catch {
      if (current === generation.current) {
        setIsAvailable(false);
        setItems([]);
      }
    }
  }

  useEffect(() => {
    void reload();
    // A bank sync, or another device, changes what is linked.
    return listen('sync-event', event => {
      if (event.type === 'applied' || event.type === 'success') void reload();
    });
  }, []);

  async function run(action: () => Promise<TransferNotice>) {
    setIsBusy(true);
    setNotice(null);
    try {
      setNotice(await action());
    } catch {
      setNotice({ kind: 'problem', error: 'unavailable' });
    } finally {
      await reload();
      setIsBusy(false);
    }
  }

  async function sendDecision(
    item: Pick<UndoEntry, 'matchId' | 'revision'>,
    decision: TransferDecision,
  ) {
    return send('financial-transfer-decide', {
      matchId: item.matchId,
      revision: item.revision,
      decision,
    });
  }

  return {
    items,
    isAvailable,
    isBusy,
    notice,
    canUndo: undoStack.length > 0,
    decide(item: TransferReviewItem, kind: 'link' | 'reject') {
      return run(async () => {
        const result = await sendDecision(
          { matchId: item.entry.matchId, revision: item.entry.revision },
          { kind },
        );
        if ('error' in result) return { kind: 'problem', error: result.error };
        setUndoStack(stack => [
          ...stack,
          {
            matchId: item.entry.matchId,
            revision: result.data.revision,
            before: {
              status: item.entry.status,
              decidedBy: item.entry.decidedBy,
            },
          },
        ]);
        const outcome: TransferOutcome = item.funding
          ? kind === 'link'
            ? 'matched'
            : 'kept-apart'
          : kind === 'link'
            ? 'linked'
            : item.state.kind === 'linked'
              ? 'unlinked'
              : 'rejected';
        return { kind: 'outcome', outcome, applied: result.data.applied };
      });
    },
    combine(
      item: TransferReviewItem,
      action: { kind: 'categorize'; category: string } | { kind: 'delete' },
    ) {
      return run(async () => {
        const result = await send('financial-transfer-combine', {
          matchId: item.entry.matchId,
          revision: item.entry.revision,
          action,
        });
        if ('error' in result) return { kind: 'problem', error: result.error };
        // Categorize both and Delete both have no Undo; an earlier decision
        // left on the stack would look like theirs.
        setUndoStack([]);
        return {
          kind: 'outcome',
          outcome: action.kind === 'delete' ? 'deleted' : 'categorized',
          applied: true,
        };
      });
    },
    undo() {
      const last = undoStack.at(-1);
      if (!last) return Promise.resolve();
      return run(async () => {
        const result = await sendDecision(last, {
          kind: 'restore',
          ...last.before,
        });
        if ('error' in result) {
          // No retry gets past these: drop the Undo, so the ones before it
          // still work.
          if (STALE_UNDO.has(result.error)) {
            setUndoStack(stack => stack.slice(0, -1));
          }
          return { kind: 'problem', error: result.error };
        }
        setUndoStack(stack => stack.slice(0, -1));
        return {
          kind: 'outcome',
          outcome: 'undone',
          applied: result.data.applied,
        };
      });
    },
  };
}
