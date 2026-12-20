// Alpha Vantage (https://www.alphavantage.co/documentation/), the fallback
// for search and quotes only: SYMBOL_SEARCH and GLOBAL_QUOTE. Its free tier
// is small, and history comes from Tiingo alone. The API takes the key only
// as a query parameter, so no URL of this file is ever logged.
import type {
  MarketAssetType,
  MarketInstrument,
  ProviderQuote,
  QuoteProvider,
} from '#market-data/models';
import { MarketDataFailure, parseSymbol } from '#market-data/models';

import { getJson, isObject, text } from './http';
import type { Fetch } from './http';
import { readDay, readPrice } from './prices';

export const ALPHA_VANTAGE_URL = 'https://www.alphavantage.co';

const ASSET_TYPES: Record<string, MarketAssetType> = {
  equity: 'stock',
  etf: 'etf',
  'mutual fund': 'mutual-fund',
};

// A refusal comes back as 200 with one of these instead of data. Their text
// is never read: any of them means "not now".
function refusal(body: Record<string, unknown>) {
  if ('Note' in body || 'Information' in body) {
    return new MarketDataFailure('RATE_LIMITED', { retryAfterMs: 60 * 60_000 });
  }
  if ('Error Message' in body) return new MarketDataFailure('NOT_FOUND');
  return null;
}

export function createAlphaVantageProvider({
  apiKey,
  fetch = globalThis.fetch,
  baseUrl = ALPHA_VANTAGE_URL,
}: {
  apiKey: string;
  fetch?: Fetch;
  baseUrl?: string;
}): QuoteProvider {
  async function query(params: Record<string, string>, signal?: AbortSignal) {
    const url = new URL('/query', baseUrl);
    for (const [name, value] of Object.entries(params)) {
      url.searchParams.set(name, value);
    }
    url.searchParams.set('apikey', apiKey);
    const body = await getJson(fetch, url, {}, signal);
    if (!isObject(body)) throw new MarketDataFailure('MALFORMED');
    const refused = refusal(body);
    if (refused) throw refused;
    return body;
  }

  return {
    id: 'alphavantage',

    async search(keywords, signal) {
      const body = await query({ function: 'SYMBOL_SEARCH', keywords }, signal);
      const matches = body.bestMatches;
      if (!Array.isArray(matches)) throw new MarketDataFailure('MALFORMED');
      return matches.flatMap((row): MarketInstrument[] => {
        if (!isObject(row)) return [];
        const symbol = parseSymbol(row['1. symbol']);
        const type =
          typeof row['3. type'] === 'string'
            ? ASSET_TYPES[row['3. type'].toLowerCase()]
            : undefined;
        if (!symbol || !type || row['4. region'] !== 'United States') {
          return [];
        }
        return [
          {
            symbol,
            name: text(row['2. name']),
            assetType: type,
            exchange: null,
            isActive: true,
          },
        ];
      });
    },

    // One request a symbol: the endpoint takes one at a time.
    async quote(symbols, signal) {
      const quotes: ProviderQuote[] = [];
      for (const symbol of symbols) {
        let body: Record<string, unknown>;
        try {
          body = await query({ function: 'GLOBAL_QUOTE', symbol }, signal);
        } catch (error) {
          if (
            error instanceof MarketDataFailure &&
            error.code === 'NOT_FOUND'
          ) {
            continue;
          }
          throw error;
        }
        const row = body['Global Quote'];
        if (!isObject(row)) continue;
        const price = readPrice(row['05. price']);
        const day = readDay(row['07. latest trading day']);
        if (parseSymbol(row['01. symbol']) !== symbol || !price || !day) {
          continue;
        }
        quotes.push({
          symbol,
          price,
          previousClose: readPrice(row['08. previous close']),
          asOf: day,
        });
      }
      return quotes;
    },
  };
}
