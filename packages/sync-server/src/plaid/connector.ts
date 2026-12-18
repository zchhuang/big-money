// Plaid as a connector: collects one Item with the products it actually has
// and maps Plaid errors to provider-neutral actions.
import type {
  CollectOutcome,
  Connector,
  ConnectorAction,
  ConnectorFailure,
} from '#connectors/models';
import { COLLECTION_CONFLICT, INGESTION_FAILED } from '#connectors/models';
import type { SourceIngestionResult } from '#financial/models';

import type { PlaidConfig } from './config';
import { isConsented, itemProducts } from './item-products';
import type { PlaidService } from './service';
import { plaidErrorCode, plaidErrorType, PRODUCT_UNAVAILABLE } from './service';

// Products a refresh collects, in order. Auth and Identity are read on
// demand. Investment activity follows holdings, once a day and when they changed.
const refreshed = ['transactions', 'investments', 'liabilities'] as const;
type RefreshedProduct = (typeof refreshed)[number];

const CODE = /^[A-Z0-9_]{1,64}$/;

const permanent: Record<string, ConnectorAction> = {
  ITEM_LOGIN_REQUIRED: 'reauthorize',
  USER_PERMISSION_REVOKED: 'reauthorize',
  ADDITIONAL_CONSENT_REQUIRED: 'reauthorize',
  INSUFFICIENT_CREDENTIALS: 'reauthorize',
  INVALID_CREDENTIALS: 'reauthorize',
  INVALID_MFA: 'reauthorize',
  ITEM_LOCKED: 'reauthorize',
  USER_SETUP_REQUIRED: 'reauthorize',
  ACCESS_NOT_GRANTED: 'reauthorize',
  NO_ACCOUNTS: 'reauthorize',
  ITEM_NOT_FOUND: 'reconnect',
  ITEM_NOT_SUPPORTED: 'unsupported',
  MFA_NOT_SUPPORTED: 'unsupported',
  INVALID_ACCESS_TOKEN: 'reconnect',
  INSTITUTION_NO_LONGER_SUPPORTED: 'unsupported',
  INSTITUTION_NOT_SUPPORTED: 'unsupported',
  PRODUCTS_NOT_SUPPORTED: 'unsupported',
  PRODUCT_NOT_ENABLED: 'configuration',
  INVALID_API_KEYS: 'configuration',
  UNAUTHORIZED_ENVIRONMENT: 'configuration',
  INVALID_PRODUCT: 'configuration',
};

// Plaid's answer when one product has nothing to collect for this Item. The
// other products are still collected.

// Plaid rejected the request itself; retrying sends the same request.
const requestErrorTypes = new Set(['INVALID_REQUEST', 'INVALID_INPUT']);

class IngestionFailed extends Error {
  constructor() {
    super('plaid-ingestion-failed');
    this.name = 'IngestionFailed';
  }
}

export function createPlaidConnector({
  service,
  config,
  scope,
}: {
  service: PlaidService;
  config: PlaidConfig;
  /** The financial profile every store call is bound to (PROFILES.md). */
  scope: string;
}): Connector {
  const configured = new Set<string>([
    ...config.products,
    ...config.optionalProducts,
    // A brokerage Link initializes Investments though it is only consented
    // by default; the Item's own products still decide what is collected.
    ...config.consentedProducts,
  ]);
  // Ingestion runs after each stored step. A failed ingestion does not stop
  // collection: the provider data is stored, the run reports the failure,
  // and the retry ingests everything stored so far.
  async function collectProduct(
    itemId: string,
    product: RefreshedProduct,
    ingested: (result: SourceIngestionResult) => void,
    signal: AbortSignal,
  ) {
    if (product === 'transactions') {
      const result = await service.syncTransactions(scope, itemId, signal);
      ingested(result.ingestion);
      return result.updated;
    }
    const result = await service.snapshot(scope, itemId, product, signal);
    ingested(result.ingestion);
    return result.updated;
  }
  // Investment activity, once its holdings were read: a trailing window once a
  // day, and whenever those holdings changed. Not ready yet is skipped and tried on the next run.
  async function collectActivity(
    itemId: string,
    outcome: CollectOutcome,
    ingested: (result: SourceIngestionResult) => void,
    signal: AbortSignal,
  ) {
    const product = 'investment_activity';
    try {
      const result = await service.refreshActivity(scope, itemId, signal);
      if (!result) {
        outcome.skipped.push({ product, reason: 'not_due' });
        return;
      }
      ingested(result.ingestion);
      outcome.collected.push({ product, updated: result.updated });
    } catch (error) {
      const code = plaidErrorCode(error);
      if (code === 'PRODUCT_NOT_READY') {
        outcome.skipped.push({ product, reason: 'not_ready' });
        return;
      }
      if (code && PRODUCT_UNAVAILABLE.has(code)) {
        outcome.skipped.push({ product, reason: 'not_supported' });
        return;
      }
      // A cancelled run, or an Item the person must repair, fails the run.
      // Anything else (rate limits, outages, pages that shifted) waits for
      // the next scheduled refresh: the daily read stays due, and retrying
      // the job would repeat every other product's reads.
      if (signal.aborted || (code && permanent[code])) throw error;
      outcome.skipped.push({ product, reason: 'failed' });
    }
  }
  return {
    provider: 'plaid',
    async collect(itemId, signal) {
      // One Item only: another Item that cannot be read must not stop this one.
      let products = itemProducts(service.metadata(scope, itemId));
      // Left by a Link completion that stopped before reading the Item.
      // Update mode completes it again and records the products.
      if (!products) throw new Error('plaid-metadata-missing');
      const outcome: CollectOutcome = { collected: [], skipped: [] };
      let ingestionFailed = false;
      let holdingsRead = false;
      function ingested(result: SourceIngestionResult) {
        if (result.status !== 'ok') ingestionFailed = true;
      }

      signal.throwIfAborted();
      const accounts = await service.refreshAccounts(scope, itemId, signal);
      ingested(accounts.ingestion);
      outcome.collected.push({
        product: 'accounts',
        updated: accounts.updated,
      });

      // Investments the person allowed when signing in, at a bank with an
      // investment account: added by the first holdings read, which starts
      // Plaid's charge for them (owner's decision, 2026-12-17), rather than
      // waiting for Add investments while Wealth has no value for them.
      if (
        service.investmentsState(scope, itemId) === 'can_add' &&
        isConsented(service.metadata(scope, itemId), 'investments')
      ) {
        signal.throwIfAborted();
        try {
          await service.addInvestments(scope, itemId);
          products = itemProducts(service.metadata(scope, itemId)) ?? products;
        } catch (error) {
          if (signal.aborted) throw error;
          outcome.skipped.push({
            product: 'investments',
            reason:
              error instanceof Error &&
              error.message === 'plaid-product-not-supported'
                ? 'not_supported'
                : 'failed',
          });
        }
      }

      for (const product of refreshed) {
        if (!products.has(product)) continue;
        if (!configured.has(product)) {
          outcome.skipped.push({ product, reason: 'not_configured' });
          continue;
        }
        signal.throwIfAborted();
        try {
          outcome.collected.push({
            product,
            updated: await collectProduct(itemId, product, ingested, signal),
          });
          if (product === 'investments') holdingsRead = true;
        } catch (error) {
          const code = plaidErrorCode(error);
          if (!code || !PRODUCT_UNAVAILABLE.has(code)) throw error;
          // Holdings or loans kept from before would read as current.
          if (product !== 'transactions') {
            const cleared = await service.clearSnapshot(
              scope,
              itemId,
              product,
              signal,
            );
            ingested(cleared.ingestion);
          }
          outcome.skipped.push({ product, reason: 'not_supported' });
        }
      }
      // Last, so a failing activity read cannot keep the others from being
      // collected.
      if (holdingsRead) {
        await collectActivity(itemId, outcome, ingested, signal);
      }
      if (ingestionFailed) throw new IngestionFailed();
      return outcome;
    },
    classify(error): ConnectorFailure {
      if (error instanceof IngestionFailed) {
        return { code: INGESTION_FAILED, action: 'wait', retryable: true };
      }
      const message = error instanceof Error ? error.message : '';
      if (message === 'plaid-item-not-found') {
        return {
          code: 'PLAID_ITEM_NOT_FOUND',
          action: 'reconnect',
          retryable: false,
        };
      }
      if (message === 'plaid-metadata-missing') {
        return {
          code: 'PLAID_METADATA_MISSING',
          action: 'reauthorize',
          retryable: false,
        };
      }
      if (message === 'Invalid Plaid ciphertext') {
        // Stored data does not open with this server's key.
        return {
          code: 'PLAID_DECRYPT_FAILED',
          action: 'configuration',
          retryable: false,
        };
      }
      if (message === 'Invalid Plaid token') {
        return {
          code: 'PLAID_TOKEN_INVALID',
          action: 'reconnect',
          retryable: false,
        };
      }
      if (message === 'plaid-pagination-limit') {
        return {
          code: 'PLAID_PAGINATION_LIMIT',
          action: 'unsupported',
          retryable: false,
        };
      }
      if (message === 'plaid-sync-conflict') {
        // Another run wrote this Item first: ours, not Plaid's.
        return { code: COLLECTION_CONFLICT, action: 'wait', retryable: true };
      }
      const code = plaidErrorCode(error);
      if (!code || !CODE.test(code)) {
        return {
          code: 'PLAID_REQUEST_FAILED',
          action: 'wait',
          retryable: true,
        };
      }
      const action = permanent[code];
      if (action) return { code, action, retryable: false };
      const type = plaidErrorType(error);
      if (type === 'RATE_LIMIT_EXCEEDED') {
        // Plaid sends no Retry-After; its limits are per minute.
        return { code, action: 'wait', retryable: true, retryAfterMs: 60_000 };
      }
      if (type && requestErrorTypes.has(type)) {
        return { code, action: 'configuration', retryable: false };
      }
      // Institution outages, products not ready, Plaid's own errors and
      // codes added after this table: retry with backoff.
      return { code, action: 'wait', retryable: true };
    },
  };
}
