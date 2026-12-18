import { useEffect, useRef, useState } from 'react';

import { listen, send } from '@actual-app/core/platform/client/connection';
import type {
  AutomaticBatch,
  ReviewBatchResult,
} from '@actual-app/core/server/categorization/app';

/** What came of the last action on the list, for its status line. */
export type AppliedOutcome =
  | { kind: 'changed'; saved: ReviewBatchResult['saved'] }
  | { kind: 'confirmed'; count: number }
  | { kind: 'undone'; count: number }
  /** Changed or undone elsewhere since: left as it is. */
  | { kind: 'moved-on' }
  | { kind: 'failed' };

/**
 * What was categorized without anyone seeing it of late, kept up with the
 * budget: each can be changed, undone or confirmed on its own.
 */
export function useAutomaticReview() {
  const [batches, setBatches] = useState<AutomaticBatch[]>([]);
  const [isBusy, setIsBusy] = useState(false);
  const [outcome, setOutcome] = useState<AppliedOutcome | null>(null);
  const generation = useRef(0);

  async function reload() {
    const current = ++generation.current;
    try {
      const next = await send('categorization-automatic');
      if (current === generation.current) setBatches(next ?? []);
    } catch {
      // What is on screen stays; the queue below says if nothing can be read.
    }
  }

  useEffect(() => {
    void reload();
    return listen('sync-event', event => {
      if (event.type === 'applied') void reload();
    });
  }, []);

  async function run(work: () => Promise<AppliedOutcome>) {
    setIsBusy(true);
    setOutcome(null);
    try {
      setOutcome(await work());
    } catch {
      setOutcome({ kind: 'failed' });
    } finally {
      await reload();
      setIsBusy(false);
    }
  }

  return {
    batches,
    isBusy,
    outcome,
    undo: (ids: string[]) =>
      run(async () => {
        const { undone } = await send('categorization-automatic-undo', {
          ids,
        });
        return undone > 0
          ? { kind: 'undone', count: undone }
          : { kind: 'moved-on' };
      }),
    confirm: (ids: string[]) =>
      run(async () => {
        const { confirmed } = await send('categorization-automatic-confirm', {
          ids,
        });
        return { kind: 'confirmed', count: confirmed };
      }),
    change: (id: string, category: string) =>
      run(async () => {
        const result = await send('categorization-automatic-change', {
          id,
          category,
        });
        if (!result) return { kind: 'moved-on' };
        if (result.applied.length === 0) return { kind: 'failed' };
        return { kind: 'changed', saved: result.saved };
      }),
  };
}
