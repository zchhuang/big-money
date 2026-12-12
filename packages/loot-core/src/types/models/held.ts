/**
 * Why the bank sync holds a bank transaction back instead of writing or
 * changing it, among the reasons the user can act on (W2.3 slice 2,
 * plans/w2-3-held.md). Rows the user deleted, and an account with a
 * starting balance of its own, are the user's choice and not listed.
 */
export type HeldListReason =
  | 'locked'
  | 'split'
  | 'missing-row'
  | 'duplicate-rows'
  | 'mapping-conflict'
  | 'account-unavailable'
  /** An investment account's value rows go only to an off-budget account. */
  | 'on-budget'
  /**
   * No read in the month valued every holding, so the month's change in
   * market value is unknown and is not written (W5.1).
   */
  | 'value-incomplete';

/** A transaction's figures, as the bank reports it or the budget holds it. */
export type HeldFigures = {
  /** Calendar day, YYYY-MM-DD. */
  date: string;
  /** Integer hundredths. */
  amount: number;
  pending: boolean;
};

/** One bank transaction the sync holds back, as the held list shows it. */
export type HeldRow = {
  /**
   * What the bank wants: a change or a new row (`transaction`), to remove
   * the row (`removal`), the account's Starting Balance (`opening`), or a
   * month's change in an investment account's value (`valuation`, W5.1).
   */
  kind: 'transaction' | 'removal' | 'opening' | 'valuation';
  reason: HeldListReason;
  /**
   * The canonical transaction, `opening:<financial account>`, or
   * `valuation:<financial account>:<YYYY-MM>`.
   */
  key: string;
  /** The budget account it is in, or would go to; null when unknown. */
  account: string | null;
  /** The budget row the sync found, if any. */
  rowId: string | null;
  /** The bank's version; null for a removal. */
  bank: (HeldFigures & { payee: string }) | null;
  /** The budget's version; null when there is no row here. */
  budget: HeldFigures | null;
};

/** The held list as of a moment: worked out from the bank's latest plan. */
export type HeldReview = {
  /** When the list was worked out (ISO time). */
  asOf: string;
  rows: HeldRow[];
};
