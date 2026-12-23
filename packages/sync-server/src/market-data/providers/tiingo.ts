// Tiingo (https://www.tiingo.com/documentation/): search, IEX quotes and
// intraday bars, and end-of-day history for US stocks, ETFs and mutual funds. The key goes in
// the Authorization header, never in a URL. Normalization only.
import type {
  MarketAssetType,
  MarketDataProvider,
  MarketInstrument,
  MarketIntradayBar,
  ProviderBar,
  ProviderInstrument,
  ProviderQuote,
} from '#market-data/models';
import { MarketDataFailure, parseSymbol } from '#market-data/models';

import { getJson, isObject, text } from './http';
import type { Fetch } from './http';
import { readDay, readPrice, readVolume } from './prices';

export const TIINGO_URL = 'https://api.tiingo.com';

const ASSET_TYPES: Record<string, MarketAssetType> = {
  stock: 'stock',
  etf: 'etf',
  'mutual fund': 'mutual-fund',
};

export function createTiingoProvider({
  apiKey,
  fetch = globalThis.fetch,
  baseUrl = TIINGO_URL,
}: {
  apiKey: string;
  fetch?: Fetch;
  baseUrl?: string;
}): MarketDataProvider {
  const headers = { Authorization: `Token ${apiKey}` };
  function url(path: string, params: Record<string, string> = {}) {
    const result = new URL(path, baseUrl);
    for (const [name, value] of Object.entries(params)) {
      result.searchParams.set(name, value);
    }
    return result;
  }

  return {
    id: 'tiingo',

    async search(query, signal) {
      const body = await getJson(
        fetch,
        url('/tiingo/utilities/search', { query }),
        headers,
        signal,
      );
      if (!Array.isArray(body)) throw new MarketDataFailure('MALFORMED');
      return body.flatMap((row): MarketInstrument[] => {
        if (!isObject(row)) return [];
        const symbol = parseSymbol(row.ticker);
        const type =
          typeof row.assetType === 'string'
            ? ASSET_TYPES[row.assetType.toLowerCase()]
            : undefined;
        // Only what Big Money can value: US stocks, ETFs and mutual funds.
        if (!symbol || !type) return [];
        if (typeof row.countryCode === 'string' && row.countryCode !== 'US') {
          return [];
        }
        return [
          {
            symbol,
            name: text(row.name),
            assetType: type,
            exchange: null,
            isActive: row.isActive !== false,
          },
        ];
      });
    },

    async quote(symbols, signal) {
      if (symbols.length === 0) return [];
      const body = await getJson(
        fetch,
        url('/iex/', { tickers: symbols.join(',') }),
        headers,
        signal,
      );
      if (!Array.isArray(body)) throw new MarketDataFailure('MALFORMED');
      const asked = new Set(symbols);
      return body.flatMap((row): ProviderQuote[] => {
        if (!isObject(row)) return [];
        const symbol = parseSymbol(row.ticker);
        // Tiingo's own last price, or IEX's where the key may see it.
        const price = readPrice(row.tngoLast) ?? readPrice(row.last);
        const asOf =
          typeof row.timestamp === 'string' &&
          Number.isFinite(Date.parse(row.timestamp))
            ? new Date(row.timestamp).toISOString()
            : null;
        if (!symbol || !asked.has(symbol) || !price || !asOf) return [];
        return [
          { symbol, price, previousClose: readPrice(row.prevClose), asOf },
        ];
      });
    },

    async describe(symbol, signal): Promise<ProviderInstrument> {
      const body = await getJson(
        fetch,
        url(`/tiingo/daily/${encodeURIComponent(symbol)}`),
        headers,
        signal,
      );
      if (!isObject(body)) throw new MarketDataFailure('MALFORMED');
      // An unknown ticker can come back as 200 with only a `detail`.
      if (!('ticker' in body)) throw new MarketDataFailure('NOT_FOUND');
      return {
        symbol: parseSymbol(body.ticker) ?? symbol,
        name: text(body.name),
        exchange: text(body.exchangeCode, 20),
        startDate: readDay(body.startDate),
        endDate: readDay(body.endDate),
      };
    },

    async dailyBars(symbol, from, to, signal) {
      const body = await getJson(
        fetch,
        url(`/tiingo/daily/${encodeURIComponent(symbol)}/prices`, {
          startDate: from,
          endDate: to,
          format: 'json',
        }),
        headers,
        signal,
      );
      if (!Array.isArray(body)) {
        if (isObject(body)) throw new MarketDataFailure('NOT_FOUND');
        throw new MarketDataFailure('MALFORMED');
      }
      const bars = body.flatMap((row): ProviderBar[] => {
        if (!isObject(row)) return [];
        const day = readDay(row.date);
        const close = readPrice(row.close);
        const adjClose = readPrice(row.adjClose);
        if (!day || day < from || day > to || !close || !adjClose) return [];
        const dividend = readPrice(row.divCash);
        const split = typeof row.splitFactor === 'number' ? row.splitFactor : 1;
        return [
          {
            day,
            open: readPrice(row.open),
            high: readPrice(row.high),
            low: readPrice(row.low),
            close,
            adjClose,
            volume: readVolume(row.volume),
            corporateAction:
              (dividend !== null && dividend.units !== '0') || split !== 1,
          },
        ];
      });
      return bars.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
    },

    async intradayBars(symbol, from, minutes, signal) {
      let body: unknown;
      try {
        body = await getJson(
          fetch,
          url(`/iex/${encodeURIComponent(symbol)}/prices`, {
            startDate: from,
            resampleFreq: `${minutes}min`,
            afterHours: 'false',
          }),
          headers,
          signal,
        );
      } catch (error) {
        // The same key reads daily prices, so a 403 here is the plan's: the
        // free plan may not include IEX's historical intraday bars.
        if (
          error instanceof MarketDataFailure &&
          error.code === 'KEY_REFUSED' &&
          error.status === 403
        ) {
          throw new MarketDataFailure('PLAN_REFUSED', { status: 403 });
        }
        throw error;
      }
      if (!Array.isArray(body)) {
        // A ticker IEX does not trade can come back as 200 with a `detail`.
        if (isObject(body)) throw new MarketDataFailure('NO_INTRADAY');
        throw new MarketDataFailure('MALFORMED');
      }
      const bars = body.flatMap((row): MarketIntradayBar[] => {
        if (!isObject(row) || typeof row.date !== 'string') return [];
        // Only a time with its zone: a bare clock would be read as ours.
        if (!/(Z|[+-]\d{2}:?\d{2})$/.test(row.date)) return [];
        const at = Date.parse(row.date);
        const close = readPrice(row.close);
        if (!Number.isFinite(at) || !close) return [];
        return [
          {
            time: new Date(at).toISOString(),
            open: readPrice(row.open),
            high: readPrice(row.high),
            low: readPrice(row.low),
            close,
          },
        ];
      });
      return bars.sort((a, b) =>
        a.time < b.time ? -1 : a.time > b.time ? 1 : 0,
      );
    },
  };
}
