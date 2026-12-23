// The portfolio read models the sync server's financial module sends the
// app (W5.1): what each investment account holds and is worth, checked
// against the broker's own total. The server builds them
// (financial/portfolio/overview.ts); the screens read them.

/** An exact amount: `minor` × 10^-scale of `code`. Never a float. */
export type PortfolioMoney = { code: string; scale: number; minor: string };
/** An exact count of shares or units: `units` × 10^-scale. */
export type PortfolioQuantity = { units: string; scale: number };
/** An exact price per unit: `units` × 10^-scale of `code`. */
export type PortfolioPrice = { code: string; scale: number; units: string };

/**
 * What a position gained or lost on its price's day: the same shares at the
 * price before, taken from the price now.
 */
export type PortfolioDayChange = {
  /** The trading day of the price it is worth now. */
  on: string;
  /**
   * The day of the close it is compared with: the latest kept from a trading
   * day before `on`. Normally the trading day before.
   */
  since: string;
  /**
   * The trading days it covers (calendar days for crypto): 1 is a change for
   * one day. More when no close was kept for the days between.
   */
  sessions: number;
  amount: PortfolioMoney;
  /** The same shares at that close, for a percentage. */
  previousValue: PortfolioMoney;
};

/** Why a position's day change is not known. */
export type PortfolioDayChangeGap =
  | { reason: 'no-price' }
  /** The price has no date, and none can be worked out from a close. */
  | { reason: 'no-price-date' }
  /**
   * No close is kept from a trading day before the price's: the security is
   * new to this server, so there is nothing to compare with yet.
   * `firstClose` is the trading day of the first close kept, if any.
   */
  | { reason: 'first-close'; firstClose: string | null }
  /** Activity was not read for the whole period, so a split may be missing. */
  | { reason: 'activity' }
  /** The share count changed in a way the account's records do not explain. */
  | { reason: 'shares' }
  /** A split was reported, or the price moved by the size of one. */
  | { reason: 'split' };

/**
 * Why a position's cost is not known, or not for every share (W5.3). Big
 * Money works a cost out from the account's trades only when they explain the
 * shares held; otherwise it says why it cannot.
 */
export type PortfolioBasisGap =
  /** Some shares were held before `historyFrom`, the first day of trades read. */
  | { reason: 'before-history'; historyFrom: string }
  /** The account's trades have never been read. */
  | { reason: 'no-history' }
  /**
   * Trades were not read up to these holdings, or the broker sent one that
   * could not be stored, so one may be missing.
   */
  | { reason: 'activity' }
  /** The trades read do not add up to the shares held. */
  | { reason: 'shares' }
  /** Shares moved in from elsewhere on `on`, with no cost. */
  | { reason: 'transfer-in'; on: string }
  /** Shares bought on `on` with no price or amount. */
  | { reason: 'unpriced'; on: string }
  /**
   * A record on `on` changed the shares in a way that moves cost between
   * securities (a spin-off, a merger, an option exercised), or that cannot be
   * read (a cancel, an unknown type).
   */
  | { reason: 'corporate-action'; on: string }
  /** Short positions and options are not worked out. */
  | { reason: 'short' }
  | { reason: 'option' };

/**
 * Where a position's cost comes from (W5.3). The broker's own figure always
 * wins; Big Money's is used only when the broker sends none.
 */
export type PortfolioBasis =
  | { source: 'broker' }
  /**
   * Calculated from the account's trades, first in first out: they explain
   * every share held. `since` is the purchase day of the oldest share held.
   */
  | { source: 'derived'; since: string }
  /**
   * Calculated for `quantity` of the shares only: what the rest cost is
   * unknown, for `gap`'s reason. `costBasis` and the gain stay null.
   */
  | {
      source: 'partial';
      cost: PortfolioMoney;
      quantity: PortfolioQuantity;
      gap: PortfolioBasisGap;
    }
  | { source: 'unknown'; gap: PortfolioBasisGap };

/** One position in one security, as the account's latest snapshot holds it. */
export type PortfolioHolding = {
  securityId: string;
  /**
   * The same for one security at every broker that holds it, so its
   * positions can be shown as one. Worked out on each read and it can
   * change: never store it.
   */
  holdingId: string;
  name: string | null;
  ticker: string | null;
  type: string;
  subtype: string | null;
  /** Settled cash, a money market or sweep fund: counted in the cash line. */
  isCash: boolean;
  side: 'long' | 'short';
  /** A magnitude; `side` gives the direction. */
  quantity: PortfolioQuantity;
  price: PortfolioPrice | null;
  /** Calendar day of the price, as the broker reports it. */
  priceAsOf: string | null;
  /**
   * Quantity × price, rounded once to the currency's minor unit, half away
   * from zero; negative for a short. The broker's own value when there is no
   * price. Null when there is neither: shown as unknown, never as zero.
   */
  value: PortfolioMoney | null;
  valueFrom: 'price' | 'broker' | null;
  /**
   * The position's total cost: the broker's, or calculated from the trades
   * when the broker sends none (`basis` says which). Null is unknown.
   */
  costBasis: PortfolioMoney | null;
  /** Where `costBasis` comes from, or why it is unknown. Null for cash. */
  basis: PortfolioBasis | null;
  /**
   * Value less cost basis, for a long position with a known basis. Null is
   * unknown (no basis, no value, or a short position), never zero. Null too
   * for cash, which has no gain.
   */
  unrealizedGain: PortfolioMoney | null;
  /**
   * The trading day its price is from: a price dated on a weekend or a market
   * holiday is the last close, dated again. `priceAsOf` is the date as sent.
   * Null when unknown, and for cash.
   */
  pricedOn: string | null;
  /**
   * Null is unknown, never zero: no dated price, no close kept for the
   * trading day before, a split since, or activity not read after the price
   * was. Null too for cash, which has none.
   */
  dayChange: PortfolioDayChange | null;
  /** Why `dayChange` is null; null when it is known, and for cash. */
  dayChangeGap: PortfolioDayChangeGap | null;
  /**
   * The price moved by about the size of a split since the close before, and
   * no broker reports one. The share count may be still to come, so the value
   * can be wrong until the next trading day. The day change is then null.
   */
  isSplitSuspected: boolean;
  /** Percent of the account's total, to 2 decimals; null when unknown. */
  weight: number | null;
  /**
   * Computed value less the broker's own value for the holding, when the
   * two differ by more than one minor unit (a cent).
   */
  valueBreak: PortfolioMoney | null;
};

/**
 * The value check against the broker (W5 plan, section 4): the sum of the
 * holding values equals the broker's account total within one minor unit
 * per holding, and no holding's value is more than one off the broker's own
 * value for it. `not-checked` when there is nothing to check against.
 */
export type PortfolioReconciliation =
  | {
      status: 'reconciled' | 'unreconciled';
      brokerTotal: PortfolioMoney;
      /** When the broker's total was last updated. */
      brokerAsOf: string;
      /** The account's total less the broker's. */
      difference: PortfolioMoney;
      tolerance: PortfolioMoney;
      /** Holdings whose value is more than one minor unit off the broker's. */
      holdingBreaks: number;
    }
  | {
      status: 'not-checked';
      reason:
        | 'no-broker-total'
        | 'currency-mismatch'
        | 'values-unknown'
        | 'no-holdings';
    }
  | {
      status: 'not-checked';
      /**
       * The broker's total was not read in the same batch as the holdings
       * (another time, or another connection), so a difference would mean
       * nothing. `brokerAsOf` is the institution's time for that total.
       */
      reason: 'broker-total-stale';
      brokerAsOf: string;
    };

/**
 * Why an account's figures may be out of date: its prices are older than
 * the last weekday's close, or its connection's last refresh did not return
 * it.
 */
export type PortfolioStale = {
  reason: 'price-old' | 'not-in-last-refresh';
  /** When a connection last returned the account, if known. */
  lastSeenAt: string | null;
};

/** One investment account: its latest snapshot, valued and checked. */
export type PortfolioAccountSummary = {
  accountId: string;
  name: string;
  currency: { code: string; scale: number };
  /** The budget account it is mapped to in this budget, if any. */
  actualAccountId: string | null;
  /** `no-holdings`: no source has reported its holdings yet. */
  state: 'valued' | 'no-holdings';
  /** The connection the snapshot came from. */
  source: { provider: string; connectionId: string } | null;
  /** When the snapshot was first read, and last read again unchanged. */
  observedAt: string | null;
  asOf: string | null;
  /** The oldest price date among its holdings. */
  priceAsOf: string | null;
  /**
   * Sum of the known holding values; partial when `unknownValues` > 0.
   * Null with no holdings, or when no holding's value is known: unknown,
   * never zero.
   */
  total: PortfolioMoney | null;
  /** Settled cash plus money market and sweep funds; part of `total`. */
  cash: PortfolioMoney | null;
  /**
   * Sum of the known gains: null when no holding's gain is known (never
   * zero), partial when both `knownBasis` and `unknownBasis` are above 0.
   */
  unrealizedGain: PortfolioMoney | null;
  holdings: number;
  /** Holdings with neither a price nor a broker value. */
  unknownValues: number;
  /** Non-cash holdings whose gain is known. */
  knownBasis: number;
  /** Non-cash holdings whose gain is unknown. */
  unknownBasis: number;
  /** Of `knownBasis`, those whose cost was calculated from the trades. */
  derivedBasis: number;
  /** Of `unknownBasis`, those whose cost is known for some shares only. */
  partialBasis: number;
  stale: PortfolioStale | null;
  reconciliation: PortfolioReconciliation;
};

/** The accounts of one currency added up. */
export type PortfolioTotals = {
  currency: { code: string; scale: number };
  /**
   * Sum of the known account totals; partial when `unknownValues` > 0.
   * Null when no account's value is known: unknown, never zero.
   */
  total: PortfolioMoney | null;
  cash: PortfolioMoney | null;
  /** As an account's: null when no gain is known, partial when some are. */
  unrealizedGain: PortfolioMoney | null;
  /** Valued accounts in the sum. */
  accounts: number;
  unknownValues: number;
  knownBasis: number;
  unknownBasis: number;
  derivedBasis: number;
  partialBasis: number;
  unreconciled: number;
  stale: number;
};

/** Every investment account of the profile, and their totals by currency. */
export type PortfolioOverview = {
  accounts: PortfolioAccountSummary[];
  totals: PortfolioTotals[];
  /**
   * What each account mapped in this budget was worth, by `accountId`, on the
   * days every holding had a value, the oldest first. The month's row in the
   * budget is worked out from the same days, so Wealth can tell it apart by
   * day. Only `/portfolio/overview` sends it, and only a server that knows it.
   */
  dailyValues?: Record<string, PortfolioDailyValue[]>;
};

/** An account's value on a day it changed, in its currency's minor units. */
export type PortfolioDailyValue = { date: string; minor: string };

/**
 * The account's value on each day its current snapshot changed (see
 * FINANCIAL_DATA.md, Value history). The value holds until the next point.
 */
export type PortfolioValuePoint = {
  /** YYYY-MM-DD, a UTC date: not the user's local day. */
  date: string;
  /** Null when no holding's value was known that day. */
  value: PortfolioMoney | null;
  unknownValues: number;
};

/**
 * An account's value point, with the money put in since `addedSince`, the last
 * earlier day whose records add up with this one's. Days in between have
 * something not posted or not settled yet, and no `added` of their own.
 */
export type PortfolioAccountPoint = PortfolioValuePoint & {
  /**
   * Net of what was taken out. The rest of the change in value is the
   * market's: prices, dividends, interest and fees. Null is unknown, never
   * zero: the activity of those days was not read, does not add up to what
   * changed, or cannot be told apart. Null on the first point, which has
   * nothing before it.
   */
  added: PortfolioMoney | null;
  /** The date of an earlier point; null with `added`. */
  addedSince: string | null;
};

/** A point of every account together. */
export type PortfolioHistoryPoint = PortfolioValuePoint & {
  /** As an account's; null when any account's is unknown. 0 on the first. */
  added: PortfolioMoney | null;
  addedSince: string | null;
  /**
   * The first value of the accounts first read on this day. It is in `value`
   * and was neither added that day nor made by the market. Null when one of
   * those values is unknown.
   */
  started: PortfolioMoney | null;
};

/** The accounts of one currency, added up day by day. */
export type PortfolioHistory = {
  currency: { code: string; scale: number };
  points: PortfolioHistoryPoint[];
};

/** Every position of every investment account, with the overview. */
export type PortfolioHoldings = PortfolioOverview & {
  /** One per account, security and side; the largest value first. */
  positions: Array<PortfolioHolding & { accountId: string }>;
  history: PortfolioHistory[];
};

/** One thing that happened in an account: a trade, a deposit, a dividend. */
export type PortfolioActivity = {
  id: string;
  accountId: string;
  /** Calendar day, as the broker reports it. */
  date: string;
  type: 'buy' | 'sell' | 'cancel' | 'cash' | 'fee' | 'transfer' | 'other';
  /** The broker's own finer word for it. */
  subtype: string | null;
  /** As a holding's; null when it is about cash alone. */
  holdingId: string | null;
  ticker: string | null;
  name: string | null;
  /** It is about cash or a sweep fund, not an investment. */
  isCash: boolean;
  /** Signed: positive adds units, negative removes them, 0 neither. */
  quantity: PortfolioQuantity;
  price: PortfolioPrice | null;
  /** What it did to the account's cash: in is positive. */
  amount: PortfolioMoney;
};

/** One account's holdings, value history and activity. */
export type PortfolioAccountDetail = {
  account: PortfolioAccountSummary;
  holdings: PortfolioHolding[];
  history: PortfolioAccountPoint[];
  /** The newest first; without what its source no longer reports. */
  activity: PortfolioActivity[];
  /** The last day activity was read for; null when it never was. */
  activityThrough: string | null;
};

/** Shares bought together, at what they are worth now. */
export type PortfolioLot = {
  accountId: string;
  side: 'long' | 'short';
  /**
   * False when the broker sends no lots: this is then the whole position,
   * with no purchase date, or a lot calculated from the trades.
   */
  isReported: boolean;
  /**
   * Calculated from the account's trades (W5.3), first in first out. A
   * derived lot with no purchase date and no cost is the shares held before
   * the trades read.
   */
  isDerived: boolean;
  purchasedOn: string | null;
  quantity: PortfolioQuantity;
  /** Each null is unknown, never zero. */
  cost: PortfolioMoney | null;
  value: PortfolioMoney | null;
  unrealizedGain: PortfolioMoney | null;
};

/** What the shares held of one security were worth and cost, by day. */
export type PortfolioHoldingHistory = {
  currency: { code: string; scale: number };
  points: Array<{
    date: string;
    /** Null when any part of it is not known. */
    value: PortfolioMoney | null;
    cost: PortfolioMoney | null;
  }>;
};

/** A closing price kept for a holding, on its trading day. */
export type PortfolioClose = { day: string; price: PortfolioPrice };

/** One security at every investment account that holds it, or did. */
export type PortfolioHoldingDetail = {
  holdingId: string;
  name: string | null;
  ticker: string | null;
  /** Every investment account, and their totals: for names and shares. */
  accounts: PortfolioAccountSummary[];
  totals: PortfolioTotals[];
  /** Empty when it is no longer held. */
  positions: PortfolioHoldings['positions'];
  lots: PortfolioLot[];
  history: PortfolioHoldingHistory[];
  /**
   * The closing prices kept for it, the newest first, at most 400 of
   * them: what its day change is worked out from, and its price chart. One
   * per trading day the server read; days it did not read are missing.
   */
  closes: PortfolioClose[];
  /** The newest first. */
  activity: PortfolioActivity[];
  /**
   * The days each account's activity was read for, from its connection: an
   * account whose activity was never read is not listed. A day outside these
   * may have trades nobody sent.
   */
  activityCoverage: PortfolioActivityCoverage[];
};

/** The days one account's activity covers, both inclusive. */
export type PortfolioActivityCoverage = {
  accountId: string;
  from: string;
  to: string;
  /** A record was refused, so a day in the span is missing some. */
  hasRefused: boolean;
};
