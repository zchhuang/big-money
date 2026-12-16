import { send } from '@actual-app/core/platform/client/connection';
import type {
  PortfolioAccountDetail,
  PortfolioHoldingDetail,
  PortfolioHoldings,
} from '@actual-app/core/types/models';
import { queryOptions } from '@tanstack/react-query';

// As the alerts inbox: a budget the server does not serve (signed out, no
// server, not synced), or a server with no bank connections set up, has no
// portfolio to show; the page says so. Any other failure is a problem to
// show, never an empty portfolio.
const NOT_SERVED = new Set([
  'unauthorized',
  'budget-not-synced',
  'no-server',
  'financial-not-configured',
]);

export type PortfolioState =
  | { kind: 'unavailable' }
  | { kind: 'ready'; portfolio: PortfolioHoldings };

export type AccountState =
  | { kind: 'unavailable' }
  /** No such account, or not this profile's: the server does not say which. */
  | { kind: 'not-found' }
  | { kind: 'ready'; detail: PortfolioAccountDetail };

export type HoldingState =
  | { kind: 'unavailable' }
  /** No such holding, or not this profile's: the server does not say which. */
  | { kind: 'not-found' }
  | { kind: 'ready'; detail: PortfolioHoldingDetail };

const NOT_FOUND = new Set([
  'financial-portfolio-holding-not-found',
  'financial-account-not-found',
  'financial-portfolio-account-not-investment',
]);

/** A failure the page shows with its reason. */
export class PortfolioError extends Error {
  constructor(readonly reason: string) {
    super(reason);
  }
}

export const portfolioQueries = {
  all: () => ['portfolio'],
  holdings: () =>
    queryOptions<PortfolioState>({
      queryKey: [...portfolioQueries.all(), 'holdings'],
      queryFn: async () => {
        const result = await send('portfolio-holdings-get');
        if ('error' in result) {
          if (NOT_SERVED.has(result.error)) return { kind: 'unavailable' };
          throw new PortfolioError(result.error);
        }
        return { kind: 'ready', portfolio: result.data };
      },
      // Holdings change only when a connection is read: the figures are
      // asked for again when the person comes back to the app.
      refetchOnWindowFocus: true,
      staleTime: 60_000,
    }),
  account: (id: string) =>
    queryOptions<AccountState>({
      queryKey: [...portfolioQueries.all(), 'account', id],
      queryFn: async () => {
        const result = await send('portfolio-account-get', { id });
        if ('error' in result) {
          if (NOT_SERVED.has(result.error)) return { kind: 'unavailable' };
          if (NOT_FOUND.has(result.error)) return { kind: 'not-found' };
          throw new PortfolioError(result.error);
        }
        return { kind: 'ready', detail: result.data };
      },
      refetchOnWindowFocus: true,
      staleTime: 60_000,
    }),
  holding: (id: string) =>
    queryOptions<HoldingState>({
      queryKey: [...portfolioQueries.all(), 'holding', id],
      queryFn: async () => {
        const result = await send('portfolio-holding-get', { id });
        if ('error' in result) {
          if (NOT_SERVED.has(result.error)) return { kind: 'unavailable' };
          if (NOT_FOUND.has(result.error)) return { kind: 'not-found' };
          throw new PortfolioError(result.error);
        }
        return { kind: 'ready', detail: result.data };
      },
      refetchOnWindowFocus: true,
      staleTime: 60_000,
    }),
};
