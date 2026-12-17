import { useEffect, useRef, useState } from 'react';

import { listen, send } from '@actual-app/core/platform/client/connection';
import type {
  ReviewAiPass,
  ReviewApproval,
  ReviewBatchResult,
  ReviewErrorCode,
  ReviewQueue,
  ReviewShown,
  ReviewSplitLine,
} from '@actual-app/core/server/categorization/app';
import { useQueryClient } from '@tanstack/react-query';

import { categoryQueries } from '#budget';

import { hasSuggestion, whyLeft } from './reviewQueueModel';
import type { LeftReason, NewCategoryGroup } from './reviewQueueModel';

export type ReviewOutcome =
  | {
      kind: 'categorized';
      count: number;
      saved: ReviewBatchResult['saved'];
    }
  /** After Categorize: how many it categorized, and why each other was left. */
  | { kind: 'auto'; count: number; left: LeftReason[]; isAiStopped: boolean }
  /** A category was added, and these went in it. */
  | { kind: 'added'; name: string; count: number }
  | { kind: 'declined'; name: string }
  | { kind: 'dismissed'; count: number }
  | { kind: 'split' }
  | { kind: 'undone'; count: number };

export type ReviewProblem = {
  error: ReviewErrorCode | 'unavailable';
  count: number;
};

/** What came of Categorize on one row: why the AI stopped, if it did. */
export type ReviewRowOutcome = { id: string; stopped: ReviewAiPass['stopped'] };

/**
 * The review queue and its actions. Every action runs in the budget's
 * engine (loot-core categorization), then the queue reloads, so what is
 * shown is what the engine decided.
 */
export function useReviewQueue() {
  const queryClient = useQueryClient();
  const [queue, setQueue] = useState<ReviewQueue | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [problem, setProblem] = useState<ReviewProblem | null>(null);
  const [outcome, setOutcome] = useState<ReviewOutcome | null>(null);
  // Undo reaches only changes made on this visit to the page: older batches
  // stay in the journal, but undoing them days later would surprise anyone.
  const [madeBatches, setMadeBatches] = useState<string[]>([]);
  const generation = useRef(0);
  const [isAskingAi, setIsAskingAi] = useState(false);
  const [aiStopped, setAiStopped] = useState<ReviewAiPass['stopped']>(null);
  // What Categorize is working on: one transaction's ID, or everything.
  const [autoTarget, setAutoTarget] = useState<string | 'all' | null>(null);
  const isAuto = useRef(false);
  // The row Categorize was last pressed on, until the next action.
  const [rowOutcome, setRowOutcome] = useState<ReviewRowOutcome | null>(null);
  // Off is worth mentioning only to someone who pressed Categorize.
  const [hasAskedForAi, setHasAskedForAi] = useState(false);
  const ai = useRef({ isRunning: false, isWanted: false, isGone: false });

  async function reload() {
    const current = ++generation.current;
    try {
      const next = await send('categorization-queue');
      if (current === generation.current) setQueue(next);
    } catch {
      if (current === generation.current) {
        setProblem({ error: 'unavailable', count: 0 });
        setQueue(queue => queue ?? { items: [], undo: null });
      }
    }
  }

  /**
   * Asks the AI about what is in the queue, a round at a time, showing each
   * round's suggestions as they come. The queue is already on screen and
   * usable; a round that fails leaves it as it is.
   */
  async function askAi() {
    ai.current.isWanted = true;
    if (ai.current.isRunning) return;
    ai.current.isRunning = true;
    // Only worth saying once it takes a moment: with AI off it does not.
    const slow = setTimeout(() => setIsAskingAi(true), 400);
    try {
      while (ai.current.isWanted && !ai.current.isGone) {
        ai.current.isWanted = false;
        const pass = await send('categorization-ask-ai');
        if (ai.current.isGone) return;
        setAiStopped(pass.stopped);
        if (pass.changed > 0) await reload();
        if (pass.hasMore) ai.current.isWanted = true;
      }
    } catch {
      // Suggestions are extra; the queue says so itself if it cannot be read.
    } finally {
      clearTimeout(slow);
      ai.current.isRunning = false;
      if (!ai.current.isGone) setIsAskingAi(false);
    }
  }

  useEffect(() => {
    const asking = ai.current;
    asking.isGone = false;
    void reload().then(askAi);
    // Other devices and other screens change transactions too.
    const unlisten = listen('sync-event', event => {
      if (event.type === 'applied') void reload().then(askAi);
    });
    return () => {
      asking.isGone = true;
      unlisten();
    };
  }, []);

  async function run(
    action: () => Promise<{
      outcome: ReviewOutcome | null;
      failed: { error: ReviewErrorCode }[];
    }>,
  ) {
    setIsBusy(true);
    setProblem(null);
    setOutcome(null);
    setRowOutcome(null);
    try {
      const result = await action();
      setOutcome(result.outcome);
      if (result.failed.length > 0) {
        setProblem({
          error: result.failed[0].error,
          count: result.failed.length,
        });
      }
    } catch {
      setProblem({ error: 'unavailable', count: 0 });
    } finally {
      await reload();
      setIsBusy(false);
    }
  }

  const undoable =
    queue?.undo && madeBatches.includes(queue.undo.batch) ? queue.undo : null;

  return {
    queue,
    /** The latest change this visit made and can still undo, if any. */
    undoable,
    isBusy,
    problem,
    outcome,
    /** The row Categorize last worked on, to say there what came of it. */
    rowOutcome,
    isAskingAi,
    /** Why the AI could not answer, or null when it could. */
    aiStopped,
    hasAskedForAi,
    autoTarget,
    reload,
    categorize(items: ReviewApproval[]) {
      return run(async () => {
        const result = await send('categorization-approve', {
          items,
          seen: true,
        });
        if (result.applied.length > 0) {
          setMadeBatches(batches => [...batches, result.batch]);
        }
        return {
          outcome:
            result.applied.length > 0
              ? {
                  kind: 'categorized',
                  count: result.applied.length,
                  saved: result.saved,
                }
              : null,
          failed: result.failed,
        };
      });
    },
    /**
     * Categorizes these transactions without showing the suggestions first:
     * asks the AI about the ones that have none, then accepts what there is,
     * as one change that Undo takes back. The queue stays usable while the AI
     * thinks, and a choice made meanwhile stands.
     */
    async categorizeAutomatically(target: string | 'all', ids: string[]) {
      if (isAuto.current || ids.length === 0) return;
      isAuto.current = true;
      setAutoTarget(target);
      setHasAskedForAi(true);
      setProblem(null);
      setOutcome(null);
      setRowOutcome(null);
      let stopped: ReviewAiPass['stopped'] = null;
      try {
        let hasMore = true;
        while (hasMore && !ai.current.isGone) {
          const pass = await send('categorization-ask-ai', { only: ids });
          stopped = pass.stopped;
          hasMore = pass.hasMore;
        }
      } catch {
        // What is already suggested can still be accepted.
        stopped = { reason: 'unavailable', problem: null };
      }
      try {
        // Leaving the page before the answer came means nothing is changed.
        if (ai.current.isGone) return;
        setAiStopped(stopped);
        await run(async () => {
          const wanted = new Set(ids);
          const open = (await send('categorization-queue')).items.filter(item =>
            wanted.has(item.id),
          );
          const items = open.flatMap(item =>
            hasSuggestion(item) && item.suggestion
              ? [{ id: item.id, shown: item.suggestion.category }]
              : [],
          );
          const result =
            items.length > 0
              ? await send('categorization-approve', { items })
              : null;
          if (result && result.applied.length > 0) {
            setMadeBatches(batches => [...batches, result.batch]);
          }
          return {
            outcome: {
              kind: 'auto',
              count: result?.applied.length ?? 0,
              left: open.filter(item => !hasSuggestion(item)).map(whyLeft),
              isAiStopped: stopped !== null,
            },
            failed: result?.failed ?? [],
          };
        });
        if (target !== 'all') setRowOutcome({ id: target, stopped });
      } finally {
        isAuto.current = false;
        setAutoTarget(null);
      }
    },
    /**
     * Adds a standard category and puts in it what was shown for it. Undo
     * takes the transactions out again; the category stays. `name` is what
     * the person calls it, when they changed it.
     */
    addCategory(
      { key, name: standard, items }: NewCategoryGroup,
      name: string,
    ) {
      return run(async () => {
        const added = await send(
          'categorization-add-category',
          name === standard ? { key } : { key, name },
        );
        if ('error' in added) {
          return { outcome: null, failed: [{ error: 'unknown' }] };
        }
        await queryClient.invalidateQueries({
          queryKey: categoryQueries.lists(),
        });
        const result = await send('categorization-approve', {
          items: items.map(({ id }) => ({ id, category: added.id })),
        });
        if (result.applied.length > 0) {
          setMadeBatches(batches => [...batches, result.batch]);
        }
        return {
          // One they had already was not added, only used.
          outcome:
            'isExisting' in added && added.isExisting
              ? {
                  kind: 'categorized',
                  count: result.applied.length,
                  saved: result.saved,
                }
              : { kind: 'added', name, count: result.applied.length },
          failed: result.failed,
        };
        // The new category can be the answer for others that are left.
      }).then(askAi);
    },
    declineCategory({ key, name }: NewCategoryGroup) {
      return run(async () => {
        await send('categorization-decline-category', { key });
        return { outcome: { kind: 'declined', name }, failed: [] };
      });
    },
    dismiss(items: ReviewShown[]) {
      return run(async () => {
        const { failed } = await send('categorization-reject', { items });
        const count = items.length - failed.length;
        return {
          outcome: count > 0 ? { kind: 'dismissed', count } : null,
          failed,
        };
      });
    },
    split(id: string, lines: ReviewSplitLine[]) {
      return run(async () => {
        const result = await send('categorization-split', { id, lines });
        if ('error' in result) {
          return { outcome: null, failed: [{ error: result.error }] };
        }
        setMadeBatches(batches => [...batches, result.batch]);
        return { outcome: { kind: 'split' }, failed: result.failed };
      });
    },
    undo() {
      const batch = undoable?.batch;
      if (!batch) return Promise.resolve();
      return run(async () => {
        const result = await send('categorization-undo', { batch });
        return {
          outcome:
            result.undone > 0 ? { kind: 'undone', count: result.undone } : null,
          failed: result.error ? [{ error: result.error }] : [],
        };
      });
    },
  };
}
