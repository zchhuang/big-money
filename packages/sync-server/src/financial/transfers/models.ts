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

/**
 * A funding match (plans/w2-2-wallets.md): the out-side is a card or bank
 * row naming the wallet; the in-side is the source's unverified card
 * funding leg (`card`), or a wallet payment that did not say how it was paid
 * (`unstated`). Always proposed; never linked without the user.
 */
export type TransferFunding = {
  kind: 'card' | 'unstated';
  /** What the card charge is over the payment; zero for unstated. */
  fee: Money;
};
/** A card fee is more than 0 and at most 3% of the payment, plus a cent. */
export const CARD_FEE_PERCENT = 3n;

export type TransferEvidence = {
  /**
   * The outflow's amount. For a transfer the inflow is its exact opposite;
   * for a funding match it is the charge, and the wallet row is the
   * payment (the charge less `funding.fee` for a card).
   */
  amount: Money;
  dateGapDays: number;
  /**
   * What says it is a transfer. A funding match always has
   * `account-name`: the charge names the wallet, which detection requires.
   */
  signals: TransferSignal[];
  /**
   * Neither side has another candidate: in the window, for a transfer; among
   * funding candidates, for a funding match, which is proposed either way.
   */
  unique: boolean;
  /** Present for a funding match only; the fee follows amended rows. */
  funding?: TransferFunding;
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
