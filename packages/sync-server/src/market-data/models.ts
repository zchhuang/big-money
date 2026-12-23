// Public market data (W5.8, docs/big-money/MARKET_DATA.md): the contract
// every provider adapter meets, and the failures it reports. No storage, no
// transport. Prices are the portfolio's exact decimals, never floats.
import type {
  MarketAssetType,
  MarketBar,
  MarketHistoryRange,
  MarketInstrument,
  MarketInterval,
  MarketIntradayBar,
  MarketIntradayRange,
  MarketQuote,
} from '@actual-app/core/types/models';

import type { Price } from '#financial/portfolio/models';

export type {
  MarketAssetType,
  MarketBar,
  MarketHistoryRange,
  MarketInstrument,
  MarketInterval,
  MarketIntradayBar,
  MarketIntradayRange,
  MarketQuote,
};

export type ProviderId = 'tiingo' | 'alphavantage';

export const HISTORY_RANGES = [
  '1m',
  '3m',
  '6m',
  'ytd',
  '1y',
  '5y',
  'max',
] as const satisfies readonly MarketHistoryRange[];

export const INTRADAY_RANGES = [
  '1d',
  '5d',
] as const satisfies readonly MarketIntradayRange[];

export const INTERVALS = [
  'daily',
  'weekly',
  'monthly',
] as const satisfies readonly MarketInterval[];

/** A quote as a provider gives it, before it is cached. */
export type ProviderQuote = Omit<MarketQuote, 'source'>;

/** A day as a provider gives it. `corporateAction`: a split or a dividend. */
export type ProviderBar = MarketBar & { corporateAction: boolean };

/** What a provider knows of one ticker's daily history. */
export type ProviderInstrument = {
  symbol: string;
  name: string | null;
  exchange: string | null;
  /** First and last days it has prices for; null when it has none. */
  startDate: string | null;
  endDate: string | null;
};

/** Search and quotes: what every provider offers. */
export type QuoteProvider = {
  id: ProviderId;
  search: (query: string, signal?: AbortSignal) => Promise<MarketInstrument[]>;
  /** Symbols it cannot price are left out. */
  quote: (symbols: string[], signal?: AbortSignal) => Promise<ProviderQuote[]>;
};

/** A provider of daily history too (Tiingo). */
export type MarketDataProvider = QuoteProvider & {
  describe: (
    symbol: string,
    signal?: AbortSignal,
  ) => Promise<ProviderInstrument>;
  /** Days from `from` to `to`, inclusive, oldest first. */
  dailyBars: (
    symbol: string,
    from: string,
    to: string,
    signal?: AbortSignal,
  ) => Promise<ProviderBar[]>;
  /**
   * Regular-session bars of `minutes` each, from New York's `from` day to
   * now, oldest first. A plan without intraday data refuses with
   * `PLAN_REFUSED`; a ticker with none (a mutual fund) gives none.
   */
  intradayBars: (
    symbol: string,
    from: string,
    minutes: number,
    signal?: AbortSignal,
  ) => Promise<MarketIntradayBar[]>;
};

export const FAILURE_CODES = [
  /** No key saved for any provider that could answer. */
  'NO_KEY',
  /** The provider refused the key. */
  'KEY_REFUSED',
  /** Our own limit, kept under the provider's free tier. */
  'LIMIT_REACHED',
  /** The provider said too many requests. */
  'RATE_LIMITED',
  'NOT_FOUND',
  /** The key works, but its plan does not include this data (intraday). */
  'PLAN_REFUSED',
  /** The ticker has no intraday prices: a mutual fund, or none traded. */
  'NO_INTRADAY',
  /** Nothing stored, and no provider was to be asked. */
  'NOT_STORED',
  'UNAVAILABLE',
  'MALFORMED',
  'ABORTED',
] as const;
export type FailureCode = (typeof FAILURE_CODES)[number];

/**
 * Why a market-data request failed, like a connector's `ConnectorFailure`:
 * our own code and whether trying later can help. It never carries a
 * provider's message, which is not stored or logged.
 */
export class MarketDataFailure extends Error {
  readonly code: FailureCode;
  readonly retryable: boolean;
  readonly retryAfterMs: number | null;
  readonly status: number | null;

  constructor(
    code: FailureCode,
    options: { retryAfterMs?: number | null; status?: number | null } = {},
  ) {
    super(`market-data-${code.toLowerCase().replace(/_/g, '-')}`);
    this.name = 'MarketDataFailure';
    this.code = code;
    this.retryable = RETRYABLE.has(code);
    this.retryAfterMs = options.retryAfterMs ?? null;
    this.status = options.status ?? null;
  }
}

const RETRYABLE = new Set<FailureCode>([
  'LIMIT_REACHED',
  'RATE_LIMITED',
  'UNAVAILABLE',
]);

export function isMarketDataFailure(
  error: unknown,
): error is MarketDataFailure {
  return error instanceof MarketDataFailure;
}

/** A ticker as stored: capitals, digits, `.`, `-` and `^`, at most 12. */
export function parseSymbol(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const symbol = value.trim().toUpperCase();
  return /^[A-Z0-9^][A-Z0-9.\-^]{0,11}$/.test(symbol) ? symbol : null;
}

/** The price in its shortest decimal form, for storage: `units` × 10^-scale. */
export function priceToDecimal(price: Price): string {
  const negative = price.units.startsWith('-');
  const digits = (negative ? price.units.slice(1) : price.units).padStart(
    price.scale + 1,
    '0',
  );
  const whole = digits.slice(0, digits.length - price.scale);
  const fraction = digits.slice(digits.length - price.scale).replace(/0+$/, '');
  return `${negative ? '-' : ''}${whole}${fraction ? `.${fraction}` : ''}`;
}
