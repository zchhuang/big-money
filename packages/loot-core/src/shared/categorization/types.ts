// Categorization review (W3): the shared contract between the CLI
// (`actual categorize`) and the app's review queue. Both run the same engine
// (review.ts) over their own ledger adapter and feedback store.

export type ReviewTransaction = {
  id: string;
  account: string;
  payee: string | null;
  merchant: string;
  amount: number;
  date: string;
  category: string | null;
  importedId?: string;
  eligible: boolean;
};

export type ReviewCategory = { id: string; name: string; income: boolean };

export type Suggestion = {
  category: string;
  /** Left out by `ai`: a model's own number says little. */
  confidence?: number;
  explanation: string;
  /**
   * `local-model` is the CLI's; `ai` came through the server (W11). `rule`:
   * one of the person's rules, made since the transaction arrived.
   */
  source: 'correction' | 'local-model' | 'ai' | 'rule';
  model?: string;
  promptVersion?: string;
};

export type ReviewEntryState =
  | 'pending'
  | 'suggested'
  | 'rejected'
  | 'retry'
  | 'abstained';

export type ReviewEntry = {
  transactionId: string;
  fingerprint: string;
  state: ReviewEntryState;
  suggestion?: Suggestion;
  attempts: number;
  retryAt?: number;
  /**
   * Categories an AI or a rule suggested and the person turned down. Unlike the rest of
   * the entry they outlive a change to the transaction, such as a pending
   * charge posting, so the same suggestion does not come back.
   */
  dismissed?: string[];
  /**
   * The model and categories an AI was asked with when it gave no usable
   * answer (`abstained`, `retry`). With others it may be asked again.
   */
  askedWith?: string;
  /**
   * With `abstained`, or while it is asked about again: none of the person's
   * categories fits, and an AI would use this one of the standard set (its
   * key), which they do not have.
   */
  newCategory?: string;
};

/** What the person's rules say of one version of a transaction. */
export type RuleVerdict = {
  transactionId: string;
  fingerprint: string;
  /** Null when the rule does something else, such as a split. */
  category: string | null;
};

/** What an AI said about one version of a transaction. */
export type AiAnswer = {
  transactionId: string;
  fingerprint: string;
  /** `invalid`: no usable answer, so it is asked again, later and less. */
  answer:
    | { kind: 'category'; category: string; model: string; version: string }
    | { kind: 'abstained' }
    /** The key of a standard category the person does not have. */
    | { kind: 'new-category'; key: string }
    | { kind: 'invalid' };
};

export type DecisionStatus =
  | 'applying'
  | 'applied'
  | 'undoing'
  | 'undone'
  | 'conflicted';

export type Decision = {
  id: string;
  transactionId: string;
  account: string;
  payee: string | null;
  direction: 'income' | 'expense';
  previous: string | null;
  category: string;
  fingerprint: string;
  suggestion?: Suggestion;
  status: DecisionStatus;
  createdAt: string;
  /** Decisions made together (a bulk edit or a split) share one batch. */
  batch?: string;
  /** Set when the review split this parent to make the decision. */
  splitParent?: string;
  /** Accepted by a person who had the suggestion on screen. */
  seen?: true;
};

/** A category rule a batch of decisions made or changed, for its undo. */
export type SavedRule = {
  batch: string;
  ruleId: string;
  category: string;
  /** The category the rule set before, or null when it is new. */
  previous: string | null;
};

export type ReviewState = {
  version: 1;
  scope: string;
  entries: ReviewEntry[];
  decisions: Decision[];
  /** The app's only: the CLI makes no rules. */
  savedRules?: SavedRule[];
  /** Standard categories (keys) an AI suggested adding and the person declined. */
  declinedCategories?: string[];
};

export type ReviewLedger<T extends ReviewTransaction = ReviewTransaction> = {
  transactions(): Promise<T[]>;
  categories(): Promise<ReviewCategory[]>;
  setCategory(transactionId: string, category: string | null): Promise<void>;
};

export type ReviewPersistence = {
  state: ReviewState;
  /** Persists `state`. The engine awaits it before writing to the ledger. */
  save(): void | Promise<void>;
};

export type LocalModel = {
  suggest(
    transaction: ReviewTransaction,
    categories: ReviewCategory[],
  ): Promise<Suggestion | null>;
};

export type QueueItem<T extends ReviewTransaction = ReviewTransaction> = T &
  ReviewEntry;
