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
  confidence: number;
  explanation: string;
  source: 'correction' | 'local-model';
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
};

export type ReviewState = {
  version: 1;
  scope: string;
  entries: ReviewEntry[];
  decisions: Decision[];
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
