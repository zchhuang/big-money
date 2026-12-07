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
};

/** What the app reports after applying a plan. */
export type LedgerAcknowledgement = {
  /** Budget rows written for (or found holding) each canonical transaction. */
  transactions: Array<{ canonicalId: string; actualTransactionId: string }>;
  /** Removals that are complete: the row is deleted or never existed. */
  removals: string[];
};
