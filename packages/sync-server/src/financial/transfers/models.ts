import type { Money } from '#financial/models';

// Transfers between a profile's own accounts (docs/big-money/FINANCIAL_DATA.md,
// Transfers): an outflow in one account and the opposite inflow in another,
// recorded as one match so a budget can link the two rows.

/** How far apart, in calendar days, the two sides of a transfer may be (D5). */
export const TRANSFER_WINDOW_DAYS = 5;
/** A bank's side of a wallet movement can post a week later (decision 2). */
export const WALLET_TRANSFER_WINDOW_DAYS = 7;

/** What says a pair is a transfer, besides the amounts and dates. */
export type TransferSignal =
  /** The source categorized a side as a transfer or a card payment. */
  | 'source-category'
  /** A description says "transfer", "xfer" or "payment". */
  | 'description'
  /** A description names the other account. */
  | 'account-name';

export type TransferEvidence = {
  /** The outflow's amount; the inflow is its exact opposite. */
  amount: Money;
  dateGapDays: number;
  signals: TransferSignal[];
  /** Neither side has another candidate in the window. */
  unique: boolean;
};

/**
 * `proposed`: waits for the user. `linked`: budgets link the rows.
 * `rejected`: the user said no; never proposed again. `dissolved`: the
 * transactions no longer pair (a side was removed or changed); may pair again.
 */
export type TransferStatus = 'proposed' | 'linked' | 'rejected' | 'dissolved';
export const LIVE_TRANSFER_STATUSES: readonly TransferStatus[] = [
  'proposed',
  'linked',
];

/** Who made the latest decision about a match. */
export type TransferDecider = 'automatic' | 'user' | 'source-changed';

export type TransferMatch = {
  id: string;
  outTransactionId: string;
  inTransactionId: string;
  status: TransferStatus;
  decidedBy: TransferDecider;
  evidence: TransferEvidence;
  /** Goes up with every change of status, so a budget's report is current. */
  revision: number;
};
