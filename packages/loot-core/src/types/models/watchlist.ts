import type { MarketAssetType } from './market-data';
import type { PortfolioMoney } from './portfolio';

// Watchlists (W5): named lists of tickers a person follows, kept on the sync
// server and owned by their financial profile (sync server `/watchlists`).
// The list's name and every item, its ticker included, are sealed there.
// Prices and whether a ticker is held are never stored with them: the app
// reads them from market data and the holdings on each visit.

/** A price to watch for: the price falling to it, or rising to it. */
export type WatchlistTargetDirection = 'below' | 'above';

export type WatchlistTarget = {
  direction: WatchlistTargetDirection;
  /** Exact, in minor units of at least the currency's scale. */
  price: PortfolioMoney;
};

export type WatchlistItem = {
  id: string;
  /** The ticker, in capitals. */
  symbol: string;
  /** What it was when it was added; null when market data did not say. */
  assetType: MarketAssetType | null;
  /** The person's note or thesis; null when there is none. */
  note: string | null;
  target: WatchlistTarget | null;
  /** An ISO time. */
  addedAt: string;
};

export type Watchlist = {
  id: string;
  name: string;
  /** An ISO time. */
  createdAt: string;
  /** Oldest first. */
  items: WatchlistItem[];
};

/** What the person edits on an item. The price is decimal text. */
export type WatchlistItemChange = {
  note: string | null;
  target: { direction: WatchlistTargetDirection; price: string } | null;
};
