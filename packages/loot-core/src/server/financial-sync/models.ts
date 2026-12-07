// Big Money ledger coordinator: the contract between the sync server's ledger
// plan and the budget. See docs/big-money/FINANCIAL_DATA.md.

/** A row the server wants in the budget, as the ledger plan sends it. */
export type PlannedTransaction = {
  account: string;
  date: string;
  /** Integer hundredths, Actual's representation. */
  amount: number;
  /** `big-money:<canonical id>`; stable across pending-to-posted. */
  imported_id: string;
  imported_payee: string;
  pending: boolean;
};

export type LedgerPlan = {
  upserts: Array<{
    canonicalId: string;
    /** The budget row the server was last told about, if any. */
    actualTransactionId: string | null;
    transaction: PlannedTransaction;
  }>;
  deletions: Array<{ canonicalId: string; actualTransactionId: string }>;
};

/** What the budget currently holds for a row, deleted rows included. */
export type BudgetRow = {
  id: string;
  account: string;
  imported_id: string | null;
  date: string;
  amount: number;
  cleared: boolean;
  pending: boolean;
  reconciled: boolean;
  tombstone: boolean;
};

/** Only the fields the bank owns. Category, payee and notes stay the user's. */
export type BankFieldChanges = Partial<
  Pick<BudgetRow, 'date' | 'amount' | 'pending' | 'cleared'>
>;

export type HeldReason =
  /** The user reconciled the row; a sync never changes it. */
  | 'locked'
  /** The user deleted the row; it stays deleted. */
  | 'deleted-by-user'
  /** The server knows a row this budget does not have yet: sync first. */
  | 'missing-row'
  /** Two live rows carry the same import ID. */
  | 'duplicate-rows';

/**
 * The operations a sync performs. Writes happen first; acknowledgements are
 * sent only after the writes are saved. Added rows are acknowledged by the
 * applier once their new IDs are known.
 */
export type SyncDecision = {
  adds: Array<{ canonicalId: string; transaction: PlannedTransaction }>;
  updates: Array<{
    canonicalId: string;
    id: string;
    changes: BankFieldChanges;
  }>;
  deletes: Array<{ canonicalId: string; id: string }>;
  acknowledgements: Array<{ canonicalId: string; id: string }>;
  acknowledgedDeletions: string[];
  held: Array<{ canonicalId: string; id: string | null; reason: HeldReason }>;
};
