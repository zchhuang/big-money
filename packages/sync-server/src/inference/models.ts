// Types of the model layer (W11, docs/big-money/INFERENCE.md). A feature names
// a task and gets a checked answer or `none`; it never sends a prompt, picks a
// model or reaches a provider itself.

/** What a task's input holds. Every task declares exactly one. */
export type DataClass =
  /** Nothing from the owner. */
  | 'none'
  /** Business names, money in or out, category names. */
  | 'merchant'
  /** As `merchant`, but any name on a transaction, a person's included. */
  | 'names'
  /** Amounts, dates, balances, anything else about people. */
  | 'financial';

export const PROVIDERS = ['gemini', 'local'] as const;
export type ProviderId = (typeof PROVIDERS)[number];

/** The owner's word for how Google bills the key's project. */
export const GEMINI_TIERS = ['free', 'paid'] as const;
export type GeminiTier = (typeof GEMINI_TIERS)[number];

export type NoneReason =
  | 'off'
  | 'not-allowed'
  | 'rate-limited'
  | 'unavailable'
  | 'invalid-output';

/**
 * What exactly went wrong, in our own words, for Settings. Never the
 * provider's text.
 */
export type Problem =
  /** The free tier may be sent this only once the owner has agreed. */
  | 'consent-needed'
  | 'key-missing'
  | 'key-refused'
  | 'billing'
  | 'model-missing'
  | 'model-unknown'
  | 'address-missing'
  | 'address-not-local'
  | 'address-owner-only'
  | 'redirected'
  | 'timeout'
  | 'unreachable'
  | 'provider-error'
  | 'request-refused'
  | 'daily-cap'
  | 'provider-quota'
  | 'provider-busy'
  | 'too-large'
  | 'malformed'
  | 'cut-short';

export type Failure = { reason: NoneReason; problem: Problem | null };

export type Provenance = {
  provider: ProviderId;
  model: string;
  task: string;
  version: number;
};

export type TaskResult<T> =
  | { status: 'ok'; value: T; provenance: Provenance }
  | ({ status: 'none' } & Failure);

/** A JSON Schema object, as both providers take it. */
export type OutputSchema = Record<string, unknown>;

/** One task: its prompt, its checks, and what it is allowed to carry. */
export type TaskDefinition<Input, Output> = {
  id: string;
  /** Raised whenever the prompt, the schema or the check changes. */
  version: number;
  dataClass: DataClass;
  /** How many things one call asks about, for the usage record. */
  countItems: (input: Input) => number;
  prompt: (input: Input) => { system: string; input: string };
  schema: OutputSchema;
  maxOutputTokens: number;
  /** The answer, or null when it is not one this task accepts. */
  check: (output: unknown, input: Input) => Output | null;
};

/**
 * A task that asks about many things at once, a batch per call, and whose
 * answer about each is remembered.
 */
export type ItemTask<Item, Context, Answer> = TaskDefinition<
  { items: Item[]; context: Context },
  Array<ItemAnswer<Answer>>
> & {
  batchSize: number;
  /** Everything the answer about `item` depends on, besides the model. */
  cacheKey: (item: Item, context: Context) => string;
};

/** The answer about one thing. `abstained`: the model was not sure. */
export type ItemAnswer<Answer> =
  | { kind: 'answer'; value: Answer }
  | { kind: 'abstained' }
  /** Missing, or not one the task accepts. Not remembered. */
  | { kind: 'invalid' };

/** What an adapter translates into its provider's request. */
export type ModelRequest = {
  model: string;
  system: string;
  input: string;
  schema: OutputSchema;
  maxOutputTokens: number;
};

export type ModelReply =
  | { kind: 'text'; text: string; inputTokens: number; outputTokens: number }
  | { kind: 'failed'; failure: Failure };

export type ProviderRequest = {
  url: string;
  headers: Record<string, string>;
  body: unknown;
};

export type InferenceSettings = {
  enabled: boolean;
  provider: ProviderId;
  geminiTier: GeminiTier;
  geminiModel: string;
  localAddress: string | null;
  localModel: string | null;
  dailyCap: number;
  /**
   * The owner agreed that business names go to Google's free tier. It is
   * about one key, so another key, tier or provider takes it back.
   */
  freeMerchantConsent: boolean;
  /**
   * The owner agreed that every bank transaction's name may be sent, also one
   * that can be a person's. Taken back with, and as, the one above.
   */
  sendAllNames: boolean;
};

/** What the app is told: never the key, only whether there is one. */
export type InferenceSettingsView = InferenceSettings & {
  hasGeminiKey: boolean;
  /** Only the server owner may point the server at an address. */
  canUseLocal: boolean;
  usage: { today: number; month: number };
};
