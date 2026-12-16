// A connection to a bank or card provider (a Plaid Item today), as the sync
// server reports it for the signed-in person's financial profile.

/** What the user can do about a connection that stopped refreshing. */
export type BankConnectionAction =
  | 'wait'
  | 'reauthorize'
  | 'reauthorize_soon'
  | 'reconnect'
  | 'fix_input'
  | 'unsupported'
  | 'configuration'
  | 'user_input';

export type BankConnectionHealth = {
  state:
    | 'pending'
    | 'healthy'
    | 'refreshing'
    | 'retrying'
    | 'stale'
    | 'action_needed';
  action: BankConnectionAction | null;
  /** A machine code for support; never shown as the explanation. */
  code: string | null;
  /** The server's own words for what went wrong. */
  message: string | null;
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
  nextRunAt: string | null;
};

export type BankConnectionEntity = {
  provider: 'plaid';
  connectionId: string;
  institution: { id: string | null; name: string | null };
  /** How often the server refreshes it; null without background jobs. */
  refreshEveryMs: number | null;
  health: BankConnectionHealth;
  /** Investment activity history; null when it has no investments. */
  history: BankConnectionHistory | null;
  /**
   * `collected` when it brings investments; `can_add` when it has an
   * investment account they could be added for ("Add investments").
   */
  investments: 'collected' | 'can_add' | null;
};

/** How fresh a connection is, and no more: what a read-only key may learn. */
export type BankConnectionFreshness = {
  provider: BankConnectionEntity['provider'];
  connectionId: string;
  institution: { name: string | null };
  health: Pick<BankConnectionHealth, 'state' | 'lastSuccessAt'>;
};

/** How far back a connection's investment activity reaches. */
export type BankConnectionHistory = {
  /** The earliest date the activity covers; null before any read. */
  from: string | null;
  /** The latest date it covers; null before any read. */
  to: string | null;
  /** How far back it can go: the two years Plaid keeps. */
  target: string;
  state: 'incomplete' | 'loading' | 'complete' | 'failed';
  /**
   * Why a `failed` load stopped, as the connector's action (`wait`,
   * `reauthorize`, `unsupported`, ...); null otherwise or when unknown. Never
   * the provider's own text.
   */
  reason: BankConnectionAction | null;
};

/**
 * A started Hosted Link session: open `url` in a new tab, then complete it
 * before `expiration` (ISO time).
 */
export type BankConnectionLink = {
  sessionId: string;
  url: string;
  expiration: string;
};
