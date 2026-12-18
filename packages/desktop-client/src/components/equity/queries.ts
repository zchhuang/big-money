import { send } from '@actual-app/core/platform/client/connection';
import type { EquityOverview } from '@actual-app/core/types/models';
import { queryOptions } from '@tanstack/react-query';

// As the portfolio: a budget the server does not serve, or a server without
// the vault key, has no equity to show, and the page says so. Any other
// failure is shown with its reason, never as no equity.
const NOT_SERVED = new Set([
  'unauthorized',
  'budget-not-synced',
  'no-server',
  'financial-not-configured',
]);

export type EquityState =
  | { kind: 'unavailable' }
  | { kind: 'ready'; overview: EquityOverview };

/** A failure the page shows with its reason. */
export class EquityError extends Error {
  constructor(readonly reason: string) {
    super(reason);
  }
}

export const equityQueries = {
  all: () => ['equity'],
  overview: () =>
    queryOptions<EquityState>({
      queryKey: [...equityQueries.all(), 'overview'],
      queryFn: async () => {
        const result = await send('equity-overview-get');
        if ('error' in result) {
          if (NOT_SERVED.has(result.error)) return { kind: 'unavailable' };
          throw new EquityError(result.error);
        }
        return { kind: 'ready', overview: result.data };
      },
      // Vesting moves with the day: asked again on coming back to the app.
      refetchOnWindowFocus: true,
      staleTime: 60_000,
    }),
};
