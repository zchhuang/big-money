import type { Money } from '#financial/models';

// Refunds and repayments (docs/big-money/FINANCIAL_DATA.md, Refunds and
// repayments; plans/w2-2-refunds.md): an inflow matched to the earlier
// purchase it pays back, so a budget can give it the purchase's category.

/** How long after a purchase its refund may arrive (decision 3). */
export const REFUND_WINDOW_DAYS = 90;
/** How long after a purchase a repayment may arrive (decision 3). */
export const REIMBURSEMENT_WINDOW_DAYS = 60;
/** The smallest share a repayment may be: 1/2 to 1/6 of the purchase. */
export const MAX_SHARES = 6;

/**
 * `refund`: the purchase's own counterparty paid money back.
 * `reimbursement`: a person paid back the purchase or an even share of it.
 */
export type RefundKind = 'refund' | 'reimbursement';

export type RefundSignal =
  /** The inflow and the purchase name the same counterparty. */
  | 'same-counterparty'
  /** The source calls the inflow a refund. */
  | 'refund-word'
  /** Both are in the same financial account. */
  | 'same-account';

export type RefundEvidence = {
  /** The inflow's amount. */
  amount: Money;
  /** The purchase's amount (negative). */
  purchaseAmount: Money;
  /**
   * 1: the whole purchase. 2–6: that even share of it, to the cent. 0: some
   * other part of it (a partial refund).
   */
  share: number;
  dateGapDays: number;
  signals: RefundSignal[];
  /** Neither the inflow nor the purchase had another candidate. */
  unique: boolean;
};

/** As for transfers: `proposed`, `linked`, `rejected`, `dissolved`. */
export type RefundStatus = 'proposed' | 'linked' | 'rejected' | 'dissolved';
export const LIVE_REFUND_STATUSES: readonly RefundStatus[] = [
  'proposed',
  'linked',
];
export type RefundDecider = 'automatic' | 'user' | 'source-changed';

export type RefundMatch = {
  id: string;
  kind: RefundKind;
  purchaseTransactionId: string;
  inflowTransactionId: string;
  status: RefundStatus;
  decidedBy: RefundDecider;
  evidence: RefundEvidence;
  /** Goes up with every change of status or decider. */
  revision: number;
};
