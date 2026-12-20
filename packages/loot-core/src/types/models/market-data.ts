import type { PortfolioPrice } from './portfolio';

/**
 * Public market data (sync server `/market-data`, W5.8): any US stock, ETF or
 * mutual fund, looked up by ticker, with its daily price history kept on the
 * server. Prices are exact decimals, never floats.
 */
export type MarketAssetType = 'stock' | 'etf' | 'mutual-fund';

/** Where a figure came from. `close` is the latest stored daily close. */
export type MarketSource = 'tiingo' | 'alphavantage' | 'close';

export type MarketInstrument = {
  /** The ticker, in capitals. */
  symbol: string;
  name: string | null;
  /** Null until a search has said what it is. */
  assetType: MarketAssetType | null;
  exchange: string | null;
  /** False for a ticker that is no longer quoted. */
  isActive: boolean;
};

export type MarketSearchResult = {
  instruments: MarketInstrument[];
  source: Exclude<MarketSource, 'close'>;
};

export type MarketQuote = {
  symbol: string;
  price: PortfolioPrice;
  previousClose: PortfolioPrice | null;
  /** An ISO time, or a calendar date when the source gives only the day. */
  asOf: string;
  source: MarketSource;
};

export type MarketQuotes = {
  quotes: MarketQuote[];
  /** Symbols no source could price. */
  missing: string[];
};

/** How far back a history reaches from its last day. */
export type MarketHistoryRange =
  | '1m'
  | '3m'
  | '6m'
  | 'ytd'
  | '1y'
  | '5y'
  | 'max';

/** One trading day. `adjClose` is adjusted for splits and dividends. */
export type MarketBar = {
  day: string;
  open: PortfolioPrice | null;
  high: PortfolioPrice | null;
  low: PortfolioPrice | null;
  close: PortfolioPrice;
  adjClose: PortfolioPrice;
  volume: number | null;
};

export type MarketHistory = {
  instrument: MarketInstrument;
  range: MarketHistoryRange;
  bars: MarketBar[];
  /** The last day stored, or null with no bars. */
  through: string | null;
  /** True when the provider could not be asked and stored bars were sent. */
  stale: boolean;
};

/** Which keys the profile has saved. The keys themselves never come back. */
export type MarketDataSettings = {
  hasTiingoKey: boolean;
  hasAlphaVantageKey: boolean;
};

/** A string saves a key, null removes it; a field left out stays. */
export type MarketDataSettingsChange = {
  tiingoKey?: string | null;
  alphaVantageKey?: string | null;
};
