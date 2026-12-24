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
  /** `stored`: only tickers already kept on the server; no provider asked. */
  source: Exclude<MarketSource, 'close'> | 'stored';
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

/** Each trading day, or the last trading day of each week or month. */
export type MarketInterval = 'daily' | 'weekly' | 'monthly';

/** What to read of one ticker's stored history. */
export type MarketHistoryQuery = {
  symbol: string;
  /** Ending on the last stored day. Default `1y`; ignored with `from`. */
  range?: MarketHistoryRange;
  /** First and last days (YYYY-MM-DD), inclusive. */
  from?: string;
  to?: string;
  /** Default `daily`. */
  interval?: MarketInterval;
  /**
   * False reads only what is stored and asks no provider. A read-only key
   * never asks one, whatever it sends. Default true.
   */
  refresh?: boolean;
};

/** A day and its closes, for the figures of a history. */
export type MarketClose = {
  day: string;
  close: PortfolioPrice;
  adjClose: PortfolioPrice;
};

/**
 * Figures worked out from the stored daily bars of the days asked for, never
 * from the provider. Prices are exact; percents are rounded to two places.
 */
export type MarketHistorySummary = {
  first: MarketClose;
  last: MarketClose;
  /** Trading days with a stored bar. */
  days: number;
  /** Change of the close, in percent: dividends left out. */
  priceReturnPct: number;
  /** Change of the adjusted close, in percent: dividends reinvested. */
  totalReturnPct: number;
  /** The total return as a yearly rate; null under a year. */
  annualizedReturnPct: number | null;
  /** The largest fall of the adjusted close from an earlier high. */
  maxDrawdown: { pct: number; peak: string; trough: string } | null;
  highestClose: { day: string; close: PortfolioPrice };
  lowestClose: { day: string; close: PortfolioPrice };
};

export type MarketHistory = {
  instrument: MarketInstrument;
  /** The range asked for, or null when days were. */
  range: MarketHistoryRange | null;
  /** The days covered, or null when nothing is stored. */
  from: string | null;
  to: string | null;
  interval: MarketInterval;
  /** Oldest first. A week's or month's bar is dated its last trading day. */
  bars: MarketBar[];
  /** The last day stored, or null with no bars. */
  through: string | null;
  /** The provider's first day for the ticker, or null if never read. */
  historyStart: string | null;
  /** True when the provider could not be asked and stored bars were sent. */
  stale: boolean;
  /** True when no provider was asked: a read-only key, or `refresh: false`. */
  storedOnly: boolean;
  /**
   * Trading days between `from` and `to` with no stored bar, oldest first,
   * at most 100. Days after `through` are not counted here.
   */
  missingDays: string[];
  missingDayCount: number;
  summary: MarketHistorySummary | null;
};

/**
 * The short ranges of a stock's or ETF's price (Tiingo's IEX feed): `1d` is
 * the latest regular session, `5d` the latest five. A mutual fund has none:
 * it is priced once a day.
 */
export type MarketIntradayRange = '1d' | '5d';

/** One stretch of a session. `time` is when it began, an ISO time in UTC. */
export type MarketIntradayBar = {
  time: string;
  open: PortfolioPrice | null;
  high: PortfolioPrice | null;
  low: PortfolioPrice | null;
  close: PortfolioPrice;
};

/** A regular session, 9:30 to 16:00 New York time, as ISO times in UTC. */
export type MarketSession = {
  /** Its trading day in New York, `YYYY-MM-DD`. */
  day: string;
  opensAt: string;
  closesAt: string;
};

export type MarketIntradayQuery = {
  symbol: string;
  range: MarketIntradayRange;
  /**
   * How old kept bars of today's session may be, 5 (the default) to 60
   * minutes. Adding up a whole portfolio asks for one ticker each, so it
   * takes older bars to stay inside the key's hourly limit.
   */
  maxAgeMinutes?: number;
};

export type MarketIntraday = {
  instrument: MarketInstrument;
  range: MarketIntradayRange;
  /** Minutes each bar covers: 5 for `1d`, 30 for `5d`. */
  intervalMinutes: number;
  /** Oldest first, inside `sessions`. */
  bars: MarketIntradayBar[];
  /** The sessions drawn, oldest first. */
  sessions: MarketSession[];
  /**
   * The close before the first session drawn: the change is from it. The
   * stored daily close when there is one, else the last price of the session
   * before. Null when neither is known.
   */
  previousClose: PortfolioPrice | null;
  /** Whether the last session drawn is still trading. */
  isOpen: boolean;
  /** When the provider was asked, an ISO time. */
  fetchedAt: string;
  /** True when the provider could not be asked and kept bars were sent. */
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
