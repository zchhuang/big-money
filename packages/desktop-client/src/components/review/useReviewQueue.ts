import { useEffect, useRef, useState } from 'react';

import { listen, send } from '@actual-app/core/platform/client/connection';
import type {
  ReviewAiPass,
  ReviewApproval,
  ReviewErrorCode,
  ReviewQueue,
  ReviewShown,
  ReviewSplitLine,
} from '@actual-app/core/server/categorization/app';

export type ReviewOutcome =
  | { kind: 'categorized'; count: number }
  | { kind: 'dismissed'; count: number }
  | { kind: 'split' }
  | { kind: 'undone'; count: number };

export type ReviewProblem = {
  error: ReviewErrorCode | 'unavailable';
  count: number;
};

/**
 * The review queue and its actions. Every action runs in the budget's
 * engine (loot-core categorization), then the queue reloads, so what is
 * shown is what the engine decided.
 */
export function useReviewQueue() {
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
    isAskingAi,
    /** Why the AI could not answer, or null when it could. */
    aiStopped,
    reload,
    categorize(items: ReviewApproval[]) {
      return run(async () => {
        const result = await send('categorization-approve', { items });
        if (result.applied.length > 0) {
          setMadeBatches(batches => [...batches, result.batch]);
        }
        return {
          outcome:
            result.applied.length > 0
              ? { kind: 'categorized', count: result.applied.length }
              : null,
          failed: result.failed,
        };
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
