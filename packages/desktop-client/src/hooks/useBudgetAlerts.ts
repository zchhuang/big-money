import { useEffect } from 'react';

import { listen, send } from '@actual-app/core/platform/client/connection';
import { useQueryClient } from '@tanstack/react-query';

import { alertQueries } from '#components/alerts/queries';

/** A bank refresh and its categories change the budget many times over. */
const SETTLED_AFTER_MS = 5000;
/** Days pass too: a month ends, and a budget stops being spent too soon. */
const REPEAT_EVERY_MS = 60 * 60_000;

/**
 * Tells the server which budgets are close to their limit or over it, whenever
 * the budget here changes. The server cannot read a budget, so while no app is
 * open nothing is found.
 */
export function useBudgetAlerts() {
  const queryClient = useQueryClient();
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    function report() {
      timer = undefined;
      send('alerts-budget-report').then(
        ({ sent }) => {
          if (sent) {
            void queryClient.invalidateQueries({
              queryKey: alertQueries.all(),
            });
          }
        },
        // It is tried again with the next change, or within the hour.
        (error: unknown) => console.warn('Budget alerts not reported', error),
      );
    }
    function settle() {
      clearTimeout(timer);
      timer = setTimeout(report, SETTLED_AFTER_MS);
    }
    settle();
    const repeat = setInterval(settle, REPEAT_EVERY_MS);
    const unlisten = [
      listen('cells-changed', settle),
      listen('sync-event', ({ type }) => {
        if (type === 'success') settle();
      }),
    ];
    return () => {
      clearTimeout(timer);
      clearInterval(repeat);
      for (const stop of unlisten) stop();
    };
  }, [queryClient]);
}
