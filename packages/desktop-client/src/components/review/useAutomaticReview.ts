import { useEffect, useRef, useState } from 'react';

import { listen, send } from '@actual-app/core/platform/client/connection';
import type { AutomaticBatch } from '@actual-app/core/server/categorization/app';

/** What was categorized automatically of late, kept up with the budget. */
export function useAutomaticReview() {
  const [batches, setBatches] = useState<AutomaticBatch[]>([]);
  const [isBusy, setIsBusy] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);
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

  return {
    batches,
    isBusy,
    hasFailed,
    undo: async (ids: string[]) => {
      setIsBusy(true);
      setHasFailed(false);
      try {
        await send('categorization-automatic-undo', { ids });
      } catch {
        setHasFailed(true);
      } finally {
        await reload();
        setIsBusy(false);
      }
    },
  };
}
