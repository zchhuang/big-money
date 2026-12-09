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
