import { send } from '@actual-app/core/platform/client/connection';
import type { AlertInbox, AlertSettings } from '@actual-app/core/types/models';
import { queryOptions } from '@tanstack/react-query';

// A budget the server does not serve (signed out, no server, not synced)
// has no inbox: the page says so and the navigation shows no count. Any
// other failure is a problem to show, never an empty inbox.
const NOT_SERVED = new Set(['unauthorized', 'budget-not-synced', 'no-server']);

export type InboxState =
  | { kind: 'unavailable' }
  | { kind: 'ready'; inbox: AlertInbox };

/** A failure the page shows with its reason. */
export class InboxError extends Error {
  constructor(readonly reason: string) {
    super(reason);
  }
}

export const ALERTS_POLL_MS = 60_000;

export const alertQueries = {
  all: () => ['alerts'],
  /** Null when the server has no alerts for this budget. */
  settings: () =>
    queryOptions<AlertSettings | null>({
      queryKey: [...alertQueries.all(), 'settings'],
      queryFn: async () => {
        const result = await send('alerts-settings-get');
        if ('error' in result) {
          if (
            NOT_SERVED.has(result.error) ||
            result.error === 'alerts-disabled'
          ) {
            return null;
          }
          throw new InboxError(result.error);
        }
        return result.data;
      },
    }),
  inbox: () =>
    queryOptions<InboxState>({
      queryKey: [...alertQueries.all(), 'inbox'],
      queryFn: async () => {
        const result = await send('alerts-get');
        if ('error' in result) {
          if (NOT_SERVED.has(result.error)) return { kind: 'unavailable' };
          throw new InboxError(result.error);
        }
        return { kind: 'ready', inbox: result.data };
      },
      // The server raises alerts in the background: ask again now and
      // then, and whenever the person comes back to the app.
      refetchInterval: ALERTS_POLL_MS,
      refetchOnWindowFocus: true,
      staleTime: 15_000,
    }),
};
