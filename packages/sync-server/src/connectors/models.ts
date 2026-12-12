// Provider-neutral contracts for collecting data from a connected source.
// A connector (Plaid today; Gmail, CSV and others later) collects one
// connection's data into its own encrypted store and ingests it into the
// financial module. The refresh job runs connectors; it knows no provider.

/**
 * What the user must do about a failed collection. A permanent failure
 * stores it as the job error's `action`. A retryable one stores none (the
 * framework's retry errors carry no action); its code and message say why.
 *
 * - `wait`: nothing; the source is down or busy and the job retries.
 * - `reauthorize`: sign in again (update mode for Plaid).
 * - `reauthorize_soon`: the current consent expires soon. Not a failure.
 * - `reconnect`: the connection is gone; connect the account again.
 * - `fix_input`: a manual source (a file, an email) could not be read.
 * - `unsupported`: the institution or product cannot be collected.
 * - `configuration`: the server is misconfigured (keys, products).
 * - `user_input`: the source is waiting for the user (MFA, a choice).
 */
export type ConnectorAction =
  | 'wait'
  | 'reauthorize'
  | 'reauthorize_soon'
  | 'reconnect'
  | 'fix_input'
  | 'unsupported'
  | 'configuration'
  | 'user_input';

/**
 * A provider error reduced to what may be stored and shown. `code` is the
 * provider's machine code or one of ours; never a provider's message.
 */
export type ConnectorFailure = {
  code: string;
  action: ConnectorAction;
  retryable: boolean;
  retryAfterMs?: number;
};

/** One product or data set collected in a run. */
export type CollectedProduct = { product: string; updated: number };

export type CollectOutcome = {
  collected: CollectedProduct[];
  /** Products the connection has that this run did not collect, and why. */
  // not_ready: the provider is still preparing it; the next run tries again.
  // not_due: read recently enough that this run leaves it.
  // failed: an optional read failed; the next scheduled run tries again.
  skipped: {
    product: string;
    reason:
      | 'not_configured'
      | 'not_supported'
      | 'not_ready'
      | 'not_due'
      | 'failed';
  }[];
};

/**
 * A connector bound to one owner. Every store behind it is already scoped to
 * that owner, so a connection id from another owner is not found.
 */
export type Connector = {
  provider: string;
  /**
   * Collects one connection and ingests what changed. Idempotent: a rerun
   * after a crash or a lost lease must not duplicate records. Resolves only
   * when the collected data was both stored and ingested.
   */
  collect: (
    connectionId: string,
    signal: AbortSignal,
  ) => Promise<CollectOutcome>;
  /** Maps anything `collect` throws to a safe, actionable failure. */
  classify: (error: unknown) => ConnectorFailure;
};

/**
 * The code every connector uses when its data was stored but could not be
 * ingested into the financial module: our failure, not the provider's.
 */
export const INGESTION_FAILED = 'INGESTION_FAILED';

/**
 * The code a connector uses when another run stored newer data for the same
 * connection first, so this run's write was refused. Retrying collects again.
 */
export const COLLECTION_CONFLICT = 'COLLECTION_CONFLICT';

export type RefreshPayload = { provider: string; connectionId: string };
