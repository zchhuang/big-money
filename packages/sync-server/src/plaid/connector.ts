// Plaid as a connector: collects one Item with the products it actually has
// and maps Plaid errors to provider-neutral actions.
import type {
  CollectOutcome,
  Connector,
  ConnectorAction,
  ConnectorFailure,
} from '#connectors/models';
import type { SourceIngestionResult } from '#financial/models';

import type { PlaidConfig } from './config';
import type { PlaidService } from './service';
import { plaidErrorCode } from './service';

// Products a refresh collects, in order. Auth and Identity are read on
// demand, and investment activity needs a date range: neither is refreshed.
const refreshed = ['transactions', 'investments', 'liabilities'] as const;
type RefreshedProduct = (typeof refreshed)[number];

const CODE = /^[A-Z0-9_]{1,64}$/;

const permanent: Record<string, ConnectorAction> = {
  ITEM_LOGIN_REQUIRED: 'reauthorize',
  INSUFFICIENT_CREDENTIALS: 'reauthorize',
  INVALID_CREDENTIALS: 'reauthorize',
  INVALID_MFA: 'reauthorize',
  ITEM_LOCKED: 'reauthorize',
  USER_SETUP_REQUIRED: 'reauthorize',
  ACCESS_NOT_GRANTED: 'reauthorize',
  NO_ACCOUNTS: 'reauthorize',
  ITEM_NOT_FOUND: 'reconnect',
  INVALID_ACCESS_TOKEN: 'reconnect',
  INSTITUTION_NO_LONGER_SUPPORTED: 'unsupported',
  INSTITUTION_NOT_SUPPORTED: 'unsupported',
  PRODUCTS_NOT_SUPPORTED: 'unsupported',
  PRODUCT_NOT_ENABLED: 'configuration',
  INVALID_API_KEYS: 'configuration',
  UNAUTHORIZED_ENVIRONMENT: 'configuration',
  INVALID_PRODUCT: 'configuration',
};

class IngestionFailed extends Error {
  constructor() {
    super('plaid-ingestion-failed');
    this.name = 'IngestionFailed';
  }
}

function itemProducts(metadata: unknown): Set<string> {
  const found = new Set<string>();
  if (typeof metadata !== 'object' || metadata === null) return found;
  // `products` and `billed_products` are what the Item was initialized
  // with. A product that is only consented would be billed when first used.
  const fields: unknown[] = [
    'products' in metadata ? metadata.products : undefined,
    'billed_products' in metadata ? metadata.billed_products : undefined,
  ];
  for (const value of fields) {
    if (Array.isArray(value)) {
      for (const product of value) {
        if (typeof product === 'string') found.add(product);
      }
    }
  }
  return found;
}

export function createPlaidConnector({
  service,
  config,
  scope,
}: {
  service: PlaidService;
  config: PlaidConfig;
  /** The authorized owner scope every store call is bound to. */
  scope: string;
}): Connector {
  const configured = new Set<string>([
    ...config.products,
    ...config.optionalProducts,
  ]);
  // Ingestion runs after each stored step. A failed ingestion does not stop
  // collection: the provider data is stored, the run reports the failure,
  // and the retry ingests everything stored so far.
  async function collectProduct(
    itemId: string,
    product: RefreshedProduct,
    ingested: (result: SourceIngestionResult) => void,
  ) {
    if (product === 'transactions') {
      const result = await service.syncTransactions(scope, itemId);
      ingested(result.ingestion);
      return result.updated;
    }
    return (await service.snapshot(scope, itemId, product)).updated;
  }
  return {
    provider: 'plaid',
    async collect(itemId, signal) {
      const item = service.list(scope).find(row => row.id === itemId);
      if (!item) throw new Error('plaid-item-not-found');
      const products = itemProducts(item.metadata);
      const outcome: CollectOutcome = { collected: [], skipped: [] };
      let ingestionFailed = false;
      function ingested(result: SourceIngestionResult) {
        if (result.status !== 'ok') ingestionFailed = true;
      }

      signal.throwIfAborted();
      const accounts = await service.refreshAccounts(scope, itemId);
      ingested(accounts.ingestion);
      outcome.collected.push({
        product: 'accounts',
        updated: accounts.updated,
      });

      for (const product of refreshed) {
        if (!products.has(product)) continue;
        if (!configured.has(product)) {
          outcome.skipped.push({ product, reason: 'not_configured' });
          continue;
        }
        signal.throwIfAborted();
        outcome.collected.push({
          product,
          updated: await collectProduct(itemId, product, ingested),
        });
      }
      if (ingestionFailed) throw new IngestionFailed();
      return outcome;
    },
    classify(error): ConnectorFailure {
      if (error instanceof IngestionFailed) {
        return { code: 'INGESTION_FAILED', action: 'wait', retryable: true };
      }
      const message = error instanceof Error ? error.message : '';
      if (message === 'plaid-item-not-found') {
        return {
          code: 'PLAID_ITEM_NOT_FOUND',
          action: 'reconnect',
          retryable: false,
        };
      }
      if (message === 'plaid-sync-conflict') {
        return { code: 'PLAID_SYNC_CONFLICT', action: 'wait', retryable: true };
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
      if (code === 'RATE_LIMIT_EXCEEDED') {
        // Plaid sends no Retry-After; a minute is its documented window.
        return { code, action: 'wait', retryable: true, retryAfterMs: 60_000 };
      }
      // Institution outages, products not ready, Plaid's own errors and
      // codes added after this table: retry with backoff.
      return { code, action: 'wait', retryable: true };
    },
  };
}
