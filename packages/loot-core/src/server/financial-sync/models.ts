// Big Money ledger coordinator: applies the sync server's ledger plan to the
// budget. The plan contract is shared with the server in
// types/models/ledger-plan.ts. See docs/big-money/FINANCIAL_DATA.md.
import type {
  LedgerPlanBalance,
  LedgerPlanOpening,
  LedgerPlanValuation,
  PlannedTransaction,
} from '#types/models';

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
  /** The user split this transaction; its children carry the amounts. */
  is_parent: boolean;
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
  | 'duplicate-rows'
  /** The server has this transaction tied to a different budget row. */
  | 'mapping-conflict'
  /** The bank changed the amount of a row the user split. */
  | 'split'
  /** The row's account is closed, deleted or not in this budget. */
  | 'account-unavailable'
  /** Actual's import did not write the row (applier only). */
  | 'not-imported';

/**
 * The operations a sync performs. Writes happen first; acknowledgements are
 * sent only after the writes are saved. Added rows are acknowledged once
 * their new IDs are known.
 */
export type SyncDecision = {
  adds: Array<{ canonicalId: string; transaction: PlannedTransaction }>;
  updates: Array<{
    canonicalId: string;
    id: string;
    changes: BankFieldChanges;
    /** Changes the children of a split row must follow. */
    isParent: boolean;
  }>;
  deletes: Array<{ canonicalId: string; id: string }>;
  acknowledgements: Array<{ canonicalId: string; id: string }>;
  acknowledgedDeletions: string[];
  held: Array<{ canonicalId: string; id: string | null; reason: HeldReason }>;
};

/** Why an opening row was not written or changed. */
export type OpeningHeldReason =
  | Extract<
      HeldReason,
      | 'locked'
      | 'deleted-by-user'
      | 'missing-row'
      | 'duplicate-rows'
      | 'split'
      | 'account-unavailable'
    >
  /** The account holds rows the user entered or imported another way, so
   * it has a starting balance of its own; the balance check shows any
   * difference instead. */
  | 'own-history'
  /** An investment account's tracking rows go only to an off-budget
   * account, so a market move is never income or spending (W5.1). */
  | 'on-budget';

/** What to do with the plan's opening rows. */
export type OpeningDecision = {
  adds: LedgerPlanOpening[];
  updates: SyncDecision['updates'];
  /** Rows found holding an opening the server has no row for yet. */
  acknowledgements: Array<{ financialAccountId: string; id: string }>;
  held: Array<{
    financialAccountId: string;
    id: string | null;
    reason: OpeningHeldReason;
  }>;
};

/** Why a valuation row was not written or changed. */
export type ValuationHeldReason =
  | Exclude<OpeningHeldReason, 'own-history'>
  /** The month's change is unknown: a holding had no value. */
  | 'value-incomplete';

/** What to do with the plan's valuation rows (W5.1). */
export type ValuationDecision = {
  adds: LedgerPlanValuation[];
  updates: SyncDecision['updates'];
  /** Rows found holding a valuation the server has no row for yet. */
  acknowledgements: Array<{
    financialAccountId: string;
    month: string;
    id: string;
  }>;
  held: Array<{
    financialAccountId: string;
    month: string;
    id: string | null;
    reason: ValuationHeldReason;
  }>;
};

/** One budget account set against what the bank says it holds. */
export type BalanceCheck = LedgerPlanBalance & {
  /** The account's balance without pending rows, in hundredths. */
  budgetBalance: number;
  /** The total of its pending rows. */
  pending: number;
  /** `budgetBalance - bankBalance`; null when the bank balance is unknown. */
  difference: number | null;
};

/** The check shown on an account, read from the budget as it is now. */
export type BankBalanceCheck = BalanceCheck & {
  /**
   * Whether a Starting Balance row Big Money wrote is live and not
   * reconciled, so the next sync moves it to the bank's balance.
   */
  openingFollows: boolean;
  /**
   * Whether the last sync held a Starting Balance another device wrote that
   * this budget has not received yet. Until it arrives, the difference is
   * that row and no adjustment is offered.
   */
  openingWaiting: boolean;
  /**
   * Whether an investment account's monthly row the last sync held, because
   * another device wrote it or two copies exist, is still not here as one
   * row (W5.1). As with the opening, no adjustment is offered until it is.
   */
  valuationWaiting: boolean;
  /**
   * An investment account's tracking account (W5.1): the rows in it that
   * Big Money did not write, such as a transfer from checking. Its market
   * value already counts money moved in, so each is counted twice.
   */
  trackingTransfers: number;
  /**
   * An investment account's tracking account: how far the months the user
   * reconciled are from the market value bank sync would write, in
   * hundredths. Reconciled months are never changed. 0 when none differ.
   */
  reconciledValuationDifference: number;
};
