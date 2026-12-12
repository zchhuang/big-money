import { useEffect, useRef, useState } from 'react';

import { listen, send } from '@actual-app/core/platform/client/connection';
import type {
  RefundHeldReason,
  RefundReviewItem,
} from '@actual-app/core/server/financial-sync/refunds';
import type { RefundUndoStep } from '@actual-app/core/types/models';

export type RefundOutcome =
  | 'matched'
  | 'picked'
  | 'rejected'
  | 'unmatched'
  | 'undone';

export type RefundNotice =
  | {
      kind: 'outcome';
      outcome: RefundOutcome;
      applied: boolean;
      /** Why the budget left the category as it was, if it held it. */
      held?: RefundHeldReason | null;
      /** Undo stopped short: why the server refused a later step. */
      incomplete?: string | null;
    }
  | { kind: 'problem'; error: string };

/** What puts the matches one decision or pick changed back, in order. */
type UndoEntry = RefundUndoStep[];

// Refusals that no retry gets past: the Undo is dropped, so the ones
// before it still work.
const STALE_UNDO = new Set([
  'financial-refund-changed',
  'financial-refund-not-found',
  'financial-refund-conflict',
  'financial-refund-decision-not-allowed',
]);

/**
 * The review queue's refunds and repayments, the user's decisions about
 * them, and "Pays back…" picks. Each goes to the server, which the budget
 * then follows; the list reloads after, so what is shown is what was
 * decided. Undo reaches the decisions and picks made on this visit, newest
 * first.
 */
export function useRefundReview() {
  const [items, setItems] = useState<RefundReviewItem[] | null>(null);
  // A budget without the financial server (a local budget, signed out) has
  // no refunds to review: the section and "Pays back…" stay hidden.
  const [isAvailable, setIsAvailable] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [notice, setNotice] = useState<RefundNotice | null>(null);
  const [undoStack, setUndoStack] = useState<UndoEntry[]>([]);
  const generation = useRef(0);

  async function reload() {
    const current = ++generation.current;
    try {
      const result = await send('financial-refunds-review');
      if (current !== generation.current) return;
      if (!result || 'error' in result) {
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
    // A bank sync, or another device, changes what is matched.
    return listen('sync-event', event => {
      if (event.type === 'applied' || event.type === 'success') void reload();
    });
  }, []);

  async function run(action: () => Promise<RefundNotice>) {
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

  return {
    items,
    isAvailable,
    isBusy,
    notice,
    canUndo: undoStack.length > 0,
    decide(item: RefundReviewItem, kind: 'link' | 'reject') {
      return run(async () => {
        const result = await send('financial-refund-decide', {
          matchId: item.entry.matchId,
          revision: item.entry.revision,
          decision: { kind },
        });
        if ('error' in result) return { kind: 'problem', error: result.error };
        setUndoStack(stack => [
          ...stack,
          [
            {
              matchId: item.entry.matchId,
              revision: result.data.revision,
              decision: {
                kind: 'restore',
                status: item.entry.status,
                decidedBy: item.entry.decidedBy,
              },
            },
          ],
        ]);
        const outcome: RefundOutcome =
          kind === 'link'
            ? 'matched'
            : item.state.kind === 'applied'
              ? 'unmatched'
              : 'rejected';
        return {
          kind: 'outcome',
          outcome,
          applied: result.data.applied,
          held: result.data.held,
        };
      });
    },
    /** "Pays back…": the user matches a bank inflow to a purchase. */
    pick(purchaseId: string, inflowId: string) {
      return run(async () => {
        const result = await send('financial-refund-pick', {
          purchaseId,
          inflowId,
        });
        if ('error' in result) return { kind: 'problem', error: result.error };
        // The server says what takes the pick back: the picked match, then
        // any match it took the inflow from. A pick that changed nothing
        // has nothing to undo.
        const steps = result.data.undo;
        if (steps.length > 0) setUndoStack(stack => [...stack, steps]);
        return {
          kind: 'outcome',
          outcome: 'picked',
          applied: result.data.applied,
          held: result.data.held,
        };
      });
    },
    undo() {
      const last = undoStack.at(-1);
      if (!last) return Promise.resolve();
      return run(async () => {
        const result = await send('financial-refund-undo', { steps: last });
        if ('error' in result) {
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
          held: result.data.held,
          incomplete: result.data.incomplete,
        };
      });
    },
  };
}

export type RefundReview = ReturnType<typeof useRefundReview>;
