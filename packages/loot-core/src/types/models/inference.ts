/**
 * A profile's AI settings (sync server `/inference`, W11). The API key only
 * ever goes to the server: what comes back says whether there is one.
 */
export type AiSettings = {
  enabled: boolean;
  provider: 'gemini' | 'local';
  /** How Google bills the key's project, by the owner's own word. */
  geminiTier: 'free' | 'paid';
  geminiModel: string;
  localAddress: string | null;
  localModel: string | null;
  /** The most calls a day, which starts at midnight Pacific. */
  dailyCap: number;
  /**
   * The owner agreed that business names go to Google's free tier. Another
   * key, tier or provider takes it back.
   */
  freeMerchantConsent: boolean;
  /**
   * The owner agreed that the name on any bank transaction may be sent, also
   * a person's. Taken back with the one above.
   */
  sendAllNames: boolean;
  hasGeminiKey: boolean;
  /** Only the server owner may use a model server on their own network. */
  canUseLocal: boolean;
  /** Calls made today and this month. */
  usage: { today: number; month: number };
};

/** What a change leaves out stays. A new key counts as free again. */
export type AiSettingsChange = {
  enabled?: boolean;
  provider?: AiSettings['provider'];
  geminiTier?: AiSettings['geminiTier'];
  geminiModel?: string;
  localAddress?: string;
  localModel?: string;
  dailyCap?: number;
  /** Only on its own, never beside a key, tier or provider. */
  freeMerchantConsent?: boolean;
  /** Likewise, and on the free tier only after the one above. */
  sendAllNames?: boolean;
  /** null removes the saved key. */
  geminiKey?: string | null;
};

export type AiTestResult =
  | { status: 'ok'; provenance: { model: string } }
  | { status: 'none'; reason: string; problem: string | null };

/** Why the model layer did not answer, in its own codes. */
export type AiFailure = { reason: string; problem: string | null };

/** The server's answer about which category each transaction belongs in. */
export type AiCategories = {
  /**
   * By bank transaction ID; `value` is a name that was sent. `skipped`: not a
   * business the server may ask about. A missing one was not reached, for the
   * reason in `stopped`.
   */
  answers: Record<
    string,
    | { kind: 'answer'; value: string }
    | { kind: 'abstained' | 'invalid' | 'skipped' }
  >;
  stopped: AiFailure | null;
  provenance: { model: string; task: string; version: number } | null;
  /** Names this round in the server's log. */
  round?: string;
};

/**
 * What the app did with a round, for the server's log only
 * (docs/big-money/LOGS.md): counts and codes, never a name or an amount.
 */
export type AiAppReport = {
  step: 'asked' | 'applied';
  /** Review was open, the person pressed Categorize, or bank sync brought some. */
  trigger: 'review' | 'chosen' | 'arrivals';
  /** Uncategorized transactions asked about. */
  waiting?: number;
  /** Suggestions the owner's own rules made, with no model. */
  by_rule?: number;
  suggested?: number;
  applied?: number;
  failed?: number;
  /** Still uncategorized. */
  left?: number;
  stopped?:
    | 'off'
    | 'not-allowed'
    | 'rate-limited'
    | 'unavailable'
    | 'invalid-output'
    | 'no-server'
    | 'too-many-categories'
    | null;
  round?: string | null;
};

/** The server's answer about what to call each transaction's business. */
export type AiNames = AiCategories;
