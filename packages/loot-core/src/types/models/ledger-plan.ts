// The contract between the sync server's financial module and the app's
// ledger coordinator: what the budget should contain for mapped accounts.
// The server builds it (financial/projection.ts); the app applies it
// (server/financial-sync/).

/** A row the server wants in the budget. */
export type PlannedTransaction = {
  /** The Actual account the source account is mapped to. */
  account: string;
  /** Calendar day, YYYY-MM-DD. */
  date: string;
  /** Integer hundredths, Actual's representation. Outflows are negative. */
  amount: number;
  /** `big-money:<canonical id>`; stable across pending-to-posted. */
  imported_id: string;
  /** The description the source reported. */
  imported_payee: string;
  /** The bank still reports this transaction as pending. */
  pending: boolean;
};

export type LedgerPlanExclusionReason =
  | 'unverified'
  | 'unmapped-account'
  | 'before-import-start'
  | 'currency-mismatch'
  | 'amount-not-representable';

/** Why a budget account has no bank balance to compare with. */
export type LedgerPlanBalanceUnavailableReason =
  /** The source reports no balance for the account. */
  | 'balance-unknown'
  /** The balance is in another currency than the budget. */
  | 'currency-mismatch'
  /** The balance has more precision than Actual's hundredths, or is too big. */
  | 'amount-not-representable'
  /** Investment balances are valued by the portfolio model, not rows. */
  | 'not-a-cash-account';

/**
 * The starting balance of one bank account in its budget account: the bank's
 * current balance less the posted rows the plan imports for it, dated no
 * later than any of them. Import ID `big-money:opening:<financial account>`.
 * Pending rows are left out on both sides.
 */
export type LedgerPlanOpening = {
  financialAccountId: string;
  /**
   * The budget row the server was told holds this opening, if any. A device
   * that lacks it has not synced with the one that wrote it, and must not
   * write a second.
   */
  actualTransactionId: string | null;
  transaction: PlannedTransaction;
};

/** What the bank says a budget account should hold. */
export type LedgerPlanBalance = {
  /** The Actual account. */
  account: string;
  /**
   * Integer hundredths: the sum of the balances of every bank account mapped
   * to it. Null when any of them has no usable balance.
   */
  bankBalance: number | null;
  /** The oldest of their as-of times; null with `bankBalance`. */
  asOf: string | null;
  unavailable: Array<{
    financialAccountId: string;
    reason: LedgerPlanBalanceUnavailableReason;
  }>;
};

export type LedgerPlan = {
  upserts: Array<{
    canonicalId: string;
    /** The budget row the server was last told about, if any. */
    actualTransactionId: string | null;
    transaction: PlannedTransaction;
  }>;
  /**
   * Transactions the source removed in a mapped account. `actualTransactionId`
   * is null when no row was acknowledged; the row, if one was written, is
   * found by `importedId`. Removals stay listed after they are acknowledged
   * (`removalAcknowledged`), so a row that reaches this budget late, from a
   * device whose sync had not finished, is still deleted.
   */
  deletions: Array<{
    canonicalId: string;
    actualTransactionId: string | null;
    importedId: string;
    removalAcknowledged: boolean;
  }>;
  excluded: Array<{ canonicalId: string; reason: LedgerPlanExclusionReason }>;
  /** Missing from servers older than W2.2: no openings, no balance check. */
  openings?: LedgerPlanOpening[];
  /** One per Actual account with a mapped bank account, sorted by account. */
  balances?: LedgerPlanBalance[];
};

/** What the app reports after applying a plan. */
export type LedgerAcknowledgement = {
  /** Budget rows written for (or found holding) each canonical transaction. */
  transactions: Array<{ canonicalId: string; actualTransactionId: string }>;
  /** Removals that are complete: the row is deleted or never existed. */
  removals: string[];
  /**
   * Budget rows written for (or found holding) each opening, by financial
   * account. Missing from apps older than W2.2.
   */
  openings?: Array<{ financialAccountId: string; actualTransactionId: string }>;
};
