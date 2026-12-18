import { useEffect, useRef, useState } from 'react';

import { listen, send } from '@actual-app/core/platform/client/connection';
import type { HeldReview } from '@actual-app/core/types/models';

// A budget the financial server does not serve, or a server with no bank
// connections set up, has nothing held: the section stays hidden rather
// than reporting a problem.
const NOT_SERVED = new Set([
  'unauthorized',
  'budget-not-synced',
  'no-server',
  'financial-not-configured',
]);

// `local`: the budget's own engine failed or gave nothing, not the server.
export type HeldState =
  | { kind: 'loading' }
  | { kind: 'hidden' }
  | { kind: 'problem'; error: string }
  | { kind: 'ready'; review: HeldReview };

/**
 * What bank sync would hold back if it ran now (W2.3 slice 2), read when
 * Review opens and again after each sync. Nothing here writes; the list
 * changes once the user changes the rows themselves. A list that cannot be
 * read is a problem to show, never an empty list.
 */
export function useHeldReview() {
  const [state, setState] = useState<HeldState>({ kind: 'loading' });
  const generation = useRef(0);

  async function reload() {
    const current = ++generation.current;
    let next: HeldState;
    try {
      const result = await send('financial-held-review');
      if (!result) {
        next = { kind: 'problem', error: 'local' };
      } else if ('error' in result) {
        next = NOT_SERVED.has(result.error)
          ? { kind: 'hidden' }
          : { kind: 'problem', error: result.error };
      } else {
        next = { kind: 'ready', review: result.data };
      }
    } catch {
      next = { kind: 'problem', error: 'local' };
    }
    if (current === generation.current) setState(next);
  }

  useEffect(() => {
    void reload();
    // A bank sync, or another device, changes what is held.
    return listen('sync-event', event => {
      if (event.type === 'applied' || event.type === 'success') void reload();
    });
  }, []);

  return { state, reload };
}
