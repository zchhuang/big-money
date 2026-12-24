import type { MarketAssetType } from './market-data';
import type { PortfolioMoney, PortfolioQuantity } from './portfolio';

// The trade log (W5): orders a person places at their broker (Fidelity), as
// they logged them by hand, kept on the sync server and owned by their
// financial profile (sync server `/trade-orders`). Big Money never places an
// order. Everything the person entered is sealed there. Whether an order was
// filled is read later from the broker's activity (plan step 8): an order
// keeps the IDs of the activity that filled it, empty until then.

export type TradeOrderSide = 'buy' | 'sell' | 'sell-short' | 'buy-to-cover';

export type TradeOrderType =
  | 'market'
  | 'limit'
  | 'stop'
  | 'stop-limit'
  | 'trailing-stop';

export type TradeOrderStatus =
  | 'planned'
  | 'placed'
  | 'partially-filled'
  | 'filled'
  | 'cancelled'
  | 'expired'
  | 'rejected';

/** The statuses a person sets by hand; the rest come from fills. */
export type TradeOrderHandStatus = Extract<
  TradeOrderStatus,
  'planned' | 'placed' | 'cancelled' | 'rejected'
>;

/** How much: a number of shares (fractions allowed) or a dollar amount. */
export type TradeOrderSize =
  | { kind: 'shares'; quantity: PortfolioQuantity }
  | { kind: 'amount'; amount: PortfolioMoney };

/** A trailing stop follows the price by an amount or by a percent. */
export type TradeOrderTrail =
  | { kind: 'amount'; amount: PortfolioMoney }
  /** Decimal text, such as `5` or `2.5`. */
  | { kind: 'percent'; percent: string };

/** The order type and the prices it needs, each exact. */
export type TradeOrderPricing =
  | { type: 'market' }
  | { type: 'limit'; limit: PortfolioMoney }
  | { type: 'stop'; stop: PortfolioMoney }
  | { type: 'stop-limit'; stop: PortfolioMoney; limit: PortfolioMoney }
  | { type: 'trailing-stop'; trail: TradeOrderTrail };

export type TradeOrderTimeInForce =
  | { kind: 'day' }
  | { kind: 'gtc' }
  /** The last day it is good for, `YYYY-MM-DD`. */
  | { kind: 'good-till'; date: string };

export type TradeOrder = {
  id: string;
  /** The investment account it is for: a portfolio account's `accountId`. */
  accountId: string;
  /** The ticker, in capitals. */
  symbol: string;
  /** What market data said it was; null when it was typed in. */
  assetType: MarketAssetType | null;
  side: TradeOrderSide;
  size: TradeOrderSize;
  pricing: TradeOrderPricing;
  timeInForce: TradeOrderTimeInForce;
  status: TradeOrderStatus;
  /** When it was placed at the broker, an ISO time; null while planned. */
  placedAt: string | null;
  /** The broker's order number, when the person has it. */
  brokerOrderId: string | null;
  /** Why: the person's reason for the trade. */
  rationale: string | null;
  notes: string | null;
  /** The watchlist item it was planned from, if any. */
  watchlistItemId: string | null;
  /** The investment activity that filled it (plan step 8); empty until then. */
  fillActivityIds: string[];
  /** ISO times. */
  createdAt: string;
  updatedAt: string;
  /**
   * Worked out on each read, never stored: a day or good-till order still
   * placed after the close of its last trading day has most likely expired.
   */
  isLikelyExpired: boolean;
};

/**
 * What the person enters for an order. Prices, the quantity and the amount
 * are decimal text; the server checks the prices the order type needs.
 */
export type TradeOrderDraft = {
  accountId: string;
  symbol: string;
  assetType: MarketAssetType | null;
  side: TradeOrderSide;
  size:
    | { kind: 'shares'; quantity: string }
    | { kind: 'amount'; amount: string };
  type: TradeOrderType;
  limitPrice: string | null;
  stopPrice: string | null;
  trail:
    | { kind: 'amount'; amount: string }
    | { kind: 'percent'; percent: string }
    | null;
  timeInForce: TradeOrderTimeInForce['kind'];
  /** For `good-till`: the last day, `YYYY-MM-DD`. */
  goodTill: string | null;
  status: TradeOrderHandStatus;
  /** An ISO time; when placed without one, the server uses now. */
  placedAt: string | null;
  brokerOrderId: string | null;
  rationale: string | null;
  notes: string | null;
  watchlistItemId: string | null;
};
