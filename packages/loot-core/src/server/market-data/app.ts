// Public market data (W5.8): calls to the sync server's /market-data routes.
// Prices and history belong to no one, and the provider keys to the signed-in
// person's financial profile, so only the session token is sent, no budget.
import * as asyncStorage from '#platform/server/asyncStorage';
import { createApp } from '#server/app';
import { PostError } from '#server/errors';
import { getJSON, patch, post } from '#server/post';
import { getServer } from '#server/server-config';
import type {
  MarketDataSettings,
  MarketDataSettingsChange,
  MarketHistory,
  MarketHistoryQuery,
  MarketIntraday,
  MarketIntradayQuery,
  MarketQuotes,
  MarketSearchResult,
} from '#types/models';

type Result<T> = { data: T } | { error: string };

async function call<T>(
  send: (url: string, headers: Record<string, string>) => Promise<T>,
): Promise<Result<T>> {
  const token = await asyncStorage.getItem('user-token');
  if (!token) return { error: 'unauthorized' };
  const server = getServer();
  if (!server) return { error: 'no-server' };
  try {
    const data = await send(`${server.BASE_SERVER}/market-data`, {
      'X-ACTUAL-TOKEN': token,
    });
    return { data };
  } catch (error) {
    if (error instanceof PostError) return { error: error.reason };
    throw error;
  }
}

/** Whether the profile has saved each provider key; never the key. */
async function getMarketDataSettings() {
  return call<MarketDataSettings>((url, headers) =>
    getJSON(`${url}/settings`, headers),
  );
}

/** Saves (a string) or removes (null) a provider key. */
async function setMarketDataSettings(change: MarketDataSettingsChange) {
  return call<MarketDataSettings>((url, headers) =>
    patch(`${url}/settings`, change, headers),
  );
}

/** US stocks, ETFs and mutual funds whose ticker or name matches. */
async function searchMarket({ query }: { query: string }) {
  return call<MarketSearchResult>((url, headers) =>
    post(`${url}/search`, { query }, headers),
  );
}

/** The latest price of each ticker, at most 50. */
async function getMarketQuotes({ symbols }: { symbols: string[] }) {
  return call<MarketQuotes>((url, headers) =>
    post(`${url}/quote`, { symbols }, headers),
  );
}

/**
 * A ticker's daily bars kept on the server, over a range or between two days,
 * as days, weeks or months, with its missing days and figures. The server
 * brings it up to date first (the first time: its whole history), unless
 * `refresh` is false or the session is a read-only key.
 */
async function getMarketHistory(query: MarketHistoryQuery) {
  return call<MarketHistory>((url, headers) =>
    post(`${url}/history`, query, headers),
  );
}

/**
 * The latest session (`1d`) or five (`5d`) of a stock or ETF, from Tiingo's
 * IEX feed. Never stored; `market-data-plan-refused` when the key's plan has
 * no intraday prices, `market-data-no-intraday` for a mutual fund.
 */
async function getMarketIntraday(query: MarketIntradayQuery) {
  return call<MarketIntraday>((url, headers) =>
    post(`${url}/intraday`, query, headers),
  );
}

export type MarketDataHandlers = {
  'market-data-settings-get': typeof getMarketDataSettings;
  'market-data-settings-set': typeof setMarketDataSettings;
  'market-data-search': typeof searchMarket;
  'market-data-quotes': typeof getMarketQuotes;
  'market-data-history': typeof getMarketHistory;
  'market-data-intraday': typeof getMarketIntraday;
};

export const app = createApp<MarketDataHandlers>();
app.method('market-data-settings-get', getMarketDataSettings);
app.method('market-data-settings-set', setMarketDataSettings);
app.method('market-data-search', searchMarket);
app.method('market-data-quotes', getMarketQuotes);
app.method('market-data-history', getMarketHistory);
app.method('market-data-intraday', getMarketIntraday);
