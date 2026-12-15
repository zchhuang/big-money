import type { Money } from '#financial/models';

// A count of shares, units or contracts as an exact signed decimal:
// units × 10^-scale. Never a float.
export type Quantity = { units: string; scale: number }; // Scale 0..18.
// A price per unit in a currency, with its own scale (prices often carry more
// digits than the currency's minor unit): units × 10^-scale of `code`.
export type Price = { code: string; scale: number; units: string }; // Scale 0..18.

// What a source says about a security. One canonical security per source
// alias; matching the same security across sources (by FIGI) is W5's.
// CUSIP and ISIN are licensed data and are never stored. Unlike cash
// transactions, portfolio records keep no raw source document: the connector
// keeps its own copy (plaid_records).
export type SourceSecurity = {
  externalId: string;
  name: string | null;
  ticker: string | null;
  figi: string | null;
  type: string;
  subtype: string | null;
  isCashEquivalent: boolean;
  closePrice: Price | null;
  closePriceAsOf: string | null; // Calendar date.
};
export type TaxLot = {
  quantity: Quantity;
  costBasis: Money | null;
  purchasedOn: string | null; // Calendar date.
};
// One position in one security. Quantity is a magnitude; `side` gives its
// direction, so a long and a short position in one security stay apart.
export type SourcePosition = {
  securityExternalId: string;
  side: 'long' | 'short';
  quantity: Quantity;
  price: Price | null;
  priceAsOf: string | null; // Calendar date.
  value: Money | null;
  // The position's total cost. Unknown is null, never zero.
  costBasis: Money | null;
  taxLots: TaxLot[];
};
// Everything one account holds, as read at the batch's observedAt. A security
// absent from `positions` is not held; an empty list means nothing is.
export type SourceHoldings = {
  sourceAccountId: string;
  positions: SourcePosition[];
};
export const ACTIVITY_TYPES = [
  'buy',
  'sell',
  'cancel',
  'cash',
  'fee',
  'transfer',
  'other',
] as const;
export type ActivityType = (typeof ACTIVITY_TYPES)[number];
export type SourceActivity = {
  externalId: string;
  sourceAccountId: string;
  securityExternalId: string | null; // Null for cash-only activity.
  date: string; // Calendar date supplied by the source.
  type: ActivityType;
  subtype: string | null;
  quantity: Quantity; // Signed: positive adds units, negative removes them.
  price: Price | null;
  amount: Money; // Cash effect on the account: inflow positive.
  fees: Money | null;
  description: string;
};
// Activity is always a partial read: the records the source returned for the
// window `from`..`to` (calendar dates, inclusive).
export type SourceActivityWindow = {
  window: { from: string; to: string };
  // When the source was asked, which can be long before the batch: a batch
  // sends again what an earlier read stored.
  readAt: string;
  records: SourceActivity[];
};

// Canonical records, as stored and read back.
export type Security = Omit<SourceSecurity, 'externalId'> & {
  id: string;
};
// A security's closing price on one day (the price's own date, YYYY-MM-DD).
export type DailyClose = { securityId: string; day: string; price: Price };
// The dates one connection's activity reads cover (calendar dates, inclusive),
// when the latest was made, and the date of each record it refused (null when
// that is unknown). Outside them, or after it, no activity is not known to be
// none.
export type ActivityCoverage = {
  source: { provider: string; connectionId: string };
  from: string;
  to: string;
  readAt: string;
  refusedOn: Array<string | null>;
};
export type Position = Omit<SourcePosition, 'securityExternalId'> & {
  securityId: string;
};
export type HoldingSnapshot = {
  id: string;
  accountId: string;
  source: { provider: string; connectionId: string };
  // The batch that first read these positions, and when.
  version: number;
  observedAt: string;
  // The latest batch that read the same positions again, and when; how fresh
  // the snapshot is.
  confirmedVersion: number;
  confirmedAt: string;
  positions: Position[];
};
export type Activity = Omit<
  SourceActivity,
  'externalId' | 'sourceAccountId' | 'securityExternalId'
> & {
  id: string;
  accountId: string;
  securityId: string | null;
  version: number; // The latest batch that read this record.
  source: { provider: string; connectionId: string };
  // Set when a later read of a window that covers its date left it out. The
  // record is kept, never deleted; it is for review. Cleared when it is read
  // again.
  missing: ActivityMissing | null;
};
export type ActivityMissing = {
  version: number; // The first batch that left it out.
  observedAt: string;
};
export type PortfolioSummary = {
  securities: {
    created: number;
    updated: number;
    unchanged: number;
    stale: number;
  };
  snapshots: { written: number; unchanged: number; stale: number };
  activity: {
    created: number;
    updated: number;
    unchanged: number;
    stale: number;
    missing: number; // Newly left out of a read of their window.
  };
};
