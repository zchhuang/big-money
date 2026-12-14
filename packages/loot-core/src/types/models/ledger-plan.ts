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
  /** Sent for investment accounts by servers older than W5.1 M2. */
  | 'not-a-cash-account'
  /**
   * An investment account's latest holdings include one with no value (no
   * price, or a price in another currency), so its market value is not
   * known (W5.1 M2).
   */
  | 'value-incomplete'
  /**
   * Set by the app, never the server (W5.1 M2): an investment account's
   * budget account is on budget, so its value is not written or compared.
   */
  | 'on-budget';

/**
 * The starting balance of one bank account in its budget account: the bank's
 * current balance less the posted rows the plan imports for it, dated no
 * later than any of them. Import ID `big-money:opening:<financial account>`.
 * Pending rows are left out on both sides.
 */
export type LedgerPlanOpening = {
  financialAccountId: string;
  /**
   * The opening of an investment account's tracking account (W5.1): the
   * value of its first holdings snapshot. Written only to an off-budget
   * account. Missing from servers older than W5.1 M2.
   */
  tracking?: boolean;
  /**
   * The budget row the server was told holds this opening, if any. A device
   * that lacks it has not synced with the one that wrote it, and must not
   * write a second.
   */
  actualTransactionId: string | null;
  transaction: PlannedTransaction;
};

/**
 * One month's change in an investment account's market value (W5.1), as a
 * row of its off-budget tracking account: the month's closing snapshot
 * total less the previous month's (the first month: less the first
 * snapshot, which the opening carries). Dated on the month's closing
 * snapshot; import ID `big-money:valuation:<financial account>:<YYYY-MM>`.
 * Followed like an opening until the user reconciles it. A month with no
 * change has no row.
 */
export type LedgerPlanValuation = {
  financialAccountId: string;
  /** YYYY-MM. */
  month: string;
  /** The budget row the server was told holds it, if any. */
  actualTransactionId: string | null;
  transaction: PlannedTransaction;
  /**
   * No read in the month valued every holding, so its change is unknown:
   * the row is held (`value-incomplete`), neither written nor changed.
   */
  incomplete?: boolean;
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
/**
 * A transfer that funds a wallet payment (W2.2 slice 3): `card`, a card
 * charge with a fee; `unstated`, a bank debit for a payment whose receipt
 * did not say how it was paid. Its in-side is the derived funding leg
 * (`walletRows`), never the source's own leg. `fee` is in the charge's
 * currency, `0` for unstated.
 */
export type LedgerPlanFunding = {
  kind: 'card' | 'unstated';
  fee: { code: string; scale: number; minor: string };
};

/**
 * A wallet row a linked funding match adds to the budget, owned by the match
 * and found by `importedId` (`big-money:funding:<match>`,
 * `big-money:fee:<match>`, `big-money:payment:<match>`). Listed exactly while
 * the match is linked: a derived row of this kind that the list no longer
 * names is deleted. Re-reading the source never changes one.
 */
export type LedgerPlanWalletRow = {
  matchId: string;
  revision: number;
  /** `funding`: the leg the charge links to; `fee`; `payment`: unstated. */
  kind: 'funding' | 'fee' | 'payment';
  importedId: string;
  transaction: PlannedTransaction;
};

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
  /** Present for a funding match; its in-side is a derived wallet row. */
  funding?: LedgerPlanFunding;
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
  /** Present for a funding match; its in-side is a derived wallet row. */
  funding?: LedgerPlanFunding;
};

/**
 * A refund or repayment and the purchase it pays back, both rows in this
 * budget (W2.2 slice 2). The budget gives the inflow the purchase's
 * category, and follows it, until the user sets the inflow's category by
 * hand. Listed while the server holds the match linked.
 */
export type LedgerPlanRefund = {
  matchId: string;
  /** Changes with the match's status; sent back with the report. */
  revision: number;
  kind: 'refund' | 'reimbursement';
  purchase: LedgerPlanTransferSide;
  inflow: LedgerPlanTransferSide;
  decidedBy: 'automatic' | 'user';
  /** A device of this budget reported it applied at this revision. */
  appliedHere: boolean;
  /** When the budget's last applied report reached the server (ISO 8601). */
  appliedAt: string | null;
};

/**
 * A refund match that is not linked, listed until this budget reports it
 * unapplied at this revision, so a category the budget gave the inflow is
 * taken back.
 */
export type LedgerPlanRefundUndo = {
  matchId: string;
  revision: number;
  kind: 'refund' | 'reimbursement';
  purchase: LedgerPlanTransferSide;
  inflow: LedgerPlanTransferSide;
  /** A device of this budget reported the match applied at some revision. */
  appliedHere: boolean;
  appliedAt: string | null;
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
    /**
     * The Actual account the source account is mapped to. Missing from
     * servers older than the held list (W2.3 slice 2).
     */
    account?: string;
    actualTransactionId: string | null;
    importedId: string;
    removalAcknowledged: boolean;
  }>;
  excluded: Array<{ canonicalId: string; reason: LedgerPlanExclusionReason }>;
  /** Missing from servers older than W2.2: no openings, no balance check. */
  openings?: LedgerPlanOpening[];
  /** One per Actual account with a mapped bank account, sorted by account. */
  balances?: LedgerPlanBalance[];
  /** Missing from servers older than W5.1 M2. */
  valuations?: LedgerPlanValuation[];
  /** Missing from servers older than transfer matching. */
  transfers?: LedgerPlanTransfer[];
  unlinks?: LedgerPlanUnlink[];
  /** Missing from servers older than refund matching. */
  refunds?: LedgerPlanRefund[];
  refundUndos?: LedgerPlanRefundUndo[];
  /** Missing from servers older than funding matches (W2.2 slice 3). */
  walletRows?: LedgerPlanWalletRow[];
};

/**
 * What a budget did with a refund match: `applied` (the inflow has the
 * purchase's category, or the budget holds it as the user's), `unapplied`
 * (the category the budget gave is taken back, or was never given).
 */
export type LedgerRefundOutcome = 'applied' | 'unapplied';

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
  /** Budget rows holding each valuation row. Missing before W5.1 M2. */
  valuations?: Array<{
    financialAccountId: string;
    month: string;
    actualTransactionId: string;
  }>;
  /** Missing from apps older than transfer matching. */
  transfers?: Array<{
    matchId: string;
    revision: number;
    outcome: LedgerTransferOutcome;
  }>;
  /** Missing from apps older than refund matching. */
  refunds?: Array<{
    matchId: string;
    revision: number;
    outcome: LedgerRefundOutcome;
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
  /**
   * A funding match (W2.2 slice 3): `out` is the card charge or bank debit,
   * `in` the funding leg the link would write in the wallet (not in the
   * budget until then), and `wallet` the payment as the source has it.
   */
  funding?: LedgerPlanFunding & {
    wallet: {
      /** YYYY-MM-DD. */
      date: string;
      /** The payment's size in hundredths, positive. */
      amount: number;
      description: string;
    };
  };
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

export type RefundSignal = 'same-counterparty' | 'refund-word' | 'same-account';

/**
 * A refund match for the review queue: a proposal, or an automatic link the
 * user has not confirmed. Both rows are mapped in the budget.
 */
export type RefundReviewEntry = {
  matchId: string;
  revision: number;
  kind: 'refund' | 'reimbursement';
  status: 'proposed' | 'linked';
  decidedBy: 'automatic' | 'user' | 'source-changed';
  signals: RefundSignal[];
  /** 1: the whole purchase; 2–6: that even share; 0: another part. */
  share: number;
  /** Neither row had another candidate. */
  unique: boolean;
  purchase: LedgerPlanTransferSide;
  inflow: LedgerPlanTransferSide;
  appliedHere: boolean;
  appliedAt: string | null;
};

/** The user's decision about a refund match; as for transfers. */
export type RefundDecision = TransferDecision;

/**
 * One step of undoing a "Pays back…" pick: a decision on a match the pick
 * changed, at the revision the pick left it at. The server returns them in
 * the order they apply: the picked match first, then the matches it took
 * the inflow from.
 */
export type RefundUndoStep = {
  matchId: string;
  revision: number;
  decision: RefundDecision;
};

/**
 * What mapping one financial account to an Actual account would plan for it,
 * before the mapping is saved (W2.3, plans/w2-3-history.md). Rows and opening
 * are the plan's own, limited to this account.
 */
export type MappingPreview = {
  upserts: LedgerPlan['upserts'];
  openings: LedgerPlanOpening[];
  /** Removals still to apply to this account's rows. */
  deletions: LedgerPlan['deletions'];
  /** Links between this account's rows and another mapped account's. */
  transfers: LedgerPlanTransfer[];
  /** Wallet rows those links, or the target account, hold. */
  walletRows: LedgerPlanWalletRow[];
  /**
   * A hash of all of the above, without the Actual account's ID and the
   * bank balance (the opening carries it). Sent
   * back with the mapping, which is refused (`financial-preview-changed`)
   * when they changed since.
   */
  revision: string;
  /**
   * In a preview of a replacement (W2.3 slice 4): the replaced account's
   * rows in this budget, each its canonical transaction and budget row,
   * and its opening row. Not part of the revision. Missing otherwise, and
   * from servers older than slice 4 M2b.
   */
  replaced?: {
    rows: Array<{ canonicalId: string; actualTransactionId: string }>;
    opening: string | null;
    /**
     * `start-date`: the old account has more row links than the undo keeps
     * (20,000), so undoing it puts back only its start date.
     */
    undo: 'exact' | 'start-date';
  };
};
