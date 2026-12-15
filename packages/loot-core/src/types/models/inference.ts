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
  /** null removes the saved key. */
  geminiKey?: string | null;
};

export type AiTestResult =
  | { status: 'ok'; provenance: { model: string } }
  | { status: 'none'; reason: string; problem: string | null };
