import { send } from '@actual-app/core/platform/client/connection';
import type {
  MarketHistory,
  MarketHistoryQuery,
  MarketIntraday,
  MarketIntradayQuery,
  MarketQuote,
  MarketQuotes,
  MarketSearchResult,
  PortfolioAccountDetail,
  PortfolioHoldingDetail,
  PortfolioHoldings,
  TradeOrder,
  Watchlist,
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

/**
 * Why market data has nothing to show. `no-key`: no Tiingo key is saved;
 * `not-found`: no provider knows the ticker; `limit`: the key's hourly or
 * daily allowance is spent; `plan`: the key's Tiingo plan has no intraday
 * prices; `no-intraday`: the ticker has none (a mutual fund); anything else
 * (an outage, no server) is `unavailable`.
 */
export type MarketGap =
  | 'no-key'
  | 'not-found'
  | 'limit'
  | 'plan'
  | 'no-intraday'
  | 'unavailable';

const GAPS: Record<string, MarketGap> = {
  'market-data-no-key': 'no-key',
  'market-data-not-found': 'not-found',
  'market-data-not-stored': 'not-found',
  'market-data-rate-limited': 'limit',
  'market-data-plan-refused': 'plan',
  'market-data-no-intraday': 'no-intraday',
};

function gapOf(error: string): MarketGap {
  return GAPS[error] ?? 'unavailable';
}

/**
 * A ticker's market prices (W5.8), or why there are none: the charts then
 * draw what the broker sent. Never an error: a chart is not worth one.
 */
export type MarketState =
  | { kind: 'ready'; history: MarketHistory }
  | { kind: 'none'; reason: MarketGap };

export type IntradayState =
  | { kind: 'ready'; intraday: MarketIntraday }
  | { kind: 'none'; reason: MarketGap };

export type MarketSearchState =
  | { kind: 'ready'; result: MarketSearchResult }
  | { kind: 'none'; reason: MarketGap };

export type QuoteState =
  | { kind: 'ready'; quote: MarketQuote }
  | { kind: 'none'; reason: MarketGap };

export type QuotesState =
  | { kind: 'ready'; quotes: ReadonlyMap<string, MarketQuote> }
  | { kind: 'none'; reason: MarketGap };

/** The server prices at most 50 tickers a request. */
const QUOTES_PER_REQUEST = 50;

export const marketQueries = {
  all: () => ['market-data'],
  history: (query: MarketHistoryQuery) =>
    queryOptions<MarketState>({
      queryKey: [...marketQueries.all(), 'history', query],
      queryFn: async () => {
        const result = await send('market-data-history', query);
        if ('error' in result) {
          return { kind: 'none', reason: gapOf(result.error) };
        }
        return { kind: 'ready', history: result.data };
      },
      // Closes are daily: asked again after an hour, or when it is opened.
      staleTime: 60 * 60_000,
      retry: false,
    }),
  intraday: (query: MarketIntradayQuery) =>
    queryOptions<IntradayState>({
      queryKey: [...marketQueries.all(), 'intraday', query],
      queryFn: async () => {
        const result = await send('market-data-intraday', query);
        if ('error' in result) {
          return { kind: 'none', reason: gapOf(result.error) };
        }
        return { kind: 'ready', intraday: result.data };
      },
      // A bar every five minutes; the server keeps them as long.
      staleTime: (query.maxAgeMinutes ?? 5) * 60_000,
      retry: false,
    }),
  search: (query: string) =>
    queryOptions<MarketSearchState>({
      queryKey: [...marketQueries.all(), 'search', query.toLowerCase()],
      queryFn: async () => {
        const result = await send('market-data-search', { query });
        if ('error' in result) {
          return { kind: 'none', reason: gapOf(result.error) };
        }
        return { kind: 'ready', result: result.data };
      },
      // Each search spends one of the key's requests.
      staleTime: 60 * 60_000,
      retry: false,
    }),
  quote: (symbol: string) =>
    queryOptions<QuoteState>({
      queryKey: [...marketQueries.all(), 'quote', symbol],
      queryFn: async () => {
        const result = await send('market-data-quotes', { symbols: [symbol] });
        if ('error' in result) {
          return { kind: 'none', reason: gapOf(result.error) };
        }
        const quote = result.data.quotes[0];
        return quote
          ? { kind: 'ready', quote }
          : { kind: 'none', reason: 'not-found' };
      },
      // The server keeps a quote two minutes while trading.
      staleTime: 2 * 60_000,
      retry: false,
    }),
  /** Several tickers' prices, fifty a request; a ticker not priced is left out. */
  quotes: (symbols: readonly string[]) =>
    queryOptions<QuotesState>({
      queryKey: [...marketQueries.all(), 'quotes', [...symbols].sort()],
      queryFn: async () => {
        const found = new Map<string, MarketQuote>();
        const unique = [...new Set(symbols)];
        for (let at = 0; at < unique.length; at += QUOTES_PER_REQUEST) {
          const result: { data: MarketQuotes } | { error: string } = await send(
            'market-data-quotes',
            {
              symbols: unique.slice(at, at + QUOTES_PER_REQUEST),
            },
          );
          if ('error' in result) {
            if (found.size > 0) break;
            return { kind: 'none', reason: gapOf(result.error) };
          }
          for (const quote of result.data.quotes) {
            found.set(quote.symbol, quote);
          }
        }
        return { kind: 'ready', quotes: found };
      },
      staleTime: 2 * 60_000,
      retry: false,
    }),
};

/**
 * Why there are no watchlists to show: no server or no session
 * (`unavailable`), or a server without the key that seals them
 * (`not-configured`). Any other failure is a problem to show.
 */
export type WatchlistsState =
  | { kind: 'unavailable' }
  | { kind: 'not-configured' }
  | { kind: 'ready'; watchlists: Watchlist[] };

export const watchlistQueries = {
  all: () => ['watchlists'],
  list: () =>
    queryOptions<WatchlistsState>({
      queryKey: [...watchlistQueries.all(), 'list'],
      queryFn: async () => {
        const result = await send('watchlists-get');
        if ('error' in result) {
          if (result.error === 'watchlists-not-configured') {
            return { kind: 'not-configured' };
          }
          if (NOT_SERVED.has(result.error)) return { kind: 'unavailable' };
          throw new PortfolioError(result.error);
        }
        return { kind: 'ready', watchlists: result.data };
      },
      refetchOnWindowFocus: true,
    }),
};

/**
 * Why there is no trade log to show: no server or no session
 * (`unavailable`), or a server without the key that seals it
 * (`not-configured`). Any other failure is a problem to show.
 */
export type TradeOrdersState =
  | { kind: 'unavailable' }
  | { kind: 'not-configured' }
  | { kind: 'ready'; orders: TradeOrder[] };

export const tradeOrderQueries = {
  all: () => ['trade-orders'],
  list: () =>
    queryOptions<TradeOrdersState>({
      queryKey: [...tradeOrderQueries.all(), 'list'],
      queryFn: async () => {
        const result = await send('trade-orders-get');
        if ('error' in result) {
          if (result.error === 'trade-orders-not-configured') {
            return { kind: 'not-configured' };
          }
          if (NOT_SERVED.has(result.error)) return { kind: 'unavailable' };
          throw new PortfolioError(result.error);
        }
        return { kind: 'ready', orders: result.data };
      },
      // "Likely expired" is worked out when the log is read: coming back
      // to the app reads it again.
      refetchOnWindowFocus: true,
    }),
};
