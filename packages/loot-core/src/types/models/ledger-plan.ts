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

/** One side of a transfer, as a budget row. */
export type LedgerPlanTransferSide = {
  canonicalId: string;
  /** The budget row the server was told holds it, if any. */
  actualTransactionId: string | null;
  /** `big-money:<canonical id>`, to find the row when no ID was told. */
  importedId: string;
  /** The Actual account. */
  account: string;
};

/**
 * Two bank rows in two different budget accounts to link as one transfer, the
 * way "Make transfer" does. Listed while the server holds the match linked.
 */
export type LedgerPlanTransfer = {
  matchId: string;
  /** Changes with the match's status; sent back with the report. */
  revision: number;
  out: LedgerPlanTransferSide;
  in: LedgerPlanTransferSide;
  /** `automatic` links only rows the user has not categorized (D3). */
  decidedBy: 'automatic' | 'user';
  /**
   * A device of this budget reported the link at this revision. A device
   * whose copy lacks it has not synced with that one, and waits, though
   * not past a time limit counted from `linkedAt`.
   */
  linkedHere: boolean;
  /** When the budget's last link report reached the server (ISO 8601). */
  linkedAt: string | null;
};

/**
 * A match that is not linked (proposed, rejected, or no longer pairing),
 * listed until this budget reports it unlinked at this revision. A budget
 * undoes only a link it made itself; a transfer the user made by hand stays.
 */
export type LedgerPlanUnlink = {
  matchId: string;
  revision: number;
  out: LedgerPlanTransferSide;
  in: LedgerPlanTransferSide;
  /** A device of this budget reported the match linked at some revision. */
  linkedHere: boolean;
  /** When that report reached the server (ISO 8601), else null. */
  linkedAt: string | null;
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
  /** Missing from servers older than transfer matching. */
  transfers?: LedgerPlanTransfer[];
  unlinks?: LedgerPlanUnlink[];
};

/**
 * What a budget did with a transfer: `linked` (written now, or found linked),
 * `unlinked` (an unlink done, or found done), `unlinked-by-user` (the user
 * undid a link in the budget; the server rejects the match).
 */
export type LedgerTransferOutcome = 'linked' | 'unlinked' | 'unlinked-by-user';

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
  /** Missing from apps older than transfer matching. */
  transfers?: Array<{
    matchId: string;
    revision: number;
    outcome: LedgerTransferOutcome;
  }>;
};

/**
 * A transfer match for the review queue: a proposal, or a link the budget
 * may not have made (W2.2 PR 4). Both sides are mapped in the budget; `out`
 * and `in` say where their rows are.
 */
export type TransferReviewEntry = {
  matchId: string;
  revision: number;
  status: 'proposed' | 'linked';
  decidedBy: 'automatic' | 'user' | 'source-changed';
  signals: Array<'source-category' | 'description' | 'account-name'>;
  /** Neither side had another candidate. */
  unique: boolean;
  out: LedgerPlanTransferSide;
  in: LedgerPlanTransferSide;
  /** A device of this budget reported the link at this revision. */
  linkedHere: boolean;
  /** When a device of this budget last reported the link, if it did. */
  linkedAt: string | null;
};

/**
 * The user's decision about a match. `restore` puts back the status and
 * decider the match had before the user's last decision (Undo).
 */
export type TransferDecision =
  | { kind: 'link' }
  | { kind: 'reject' }
  | {
      kind: 'restore';
      status: 'proposed' | 'linked';
      decidedBy: 'automatic' | 'user' | 'source-changed';
    };
