import { randomBytes } from 'node:crypto';

import Database from 'better-sqlite3';
import { Configuration, PlaidApi } from 'plaid/legacy';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { applyFinancialSchema } from '#financial/schema';
import { createFinancialStore } from '#financial/store';

import { readPlaidConfig } from './config';
import { createPlaidConnector } from './connector';
import { createPlaidSchema } from './schema';
import { createPlaidService } from './service';
import { createPlaidIngestion } from './source';
import { createPlaidStore } from './store';
import { createVault } from './vault';

const key = randomBytes(32);
const fileId = '11111111-1111-4111-8111-111111111111';
const otherFileId = '22222222-2222-4222-8222-222222222222';
const itemId = 'item-fixture';
const checking = {
  account_id: 'account-1',
  name: 'Fixture checking',
  type: 'depository',
  subtype: 'checking',
  balances: {
    current: 100,
    available: null,
    limit: null,
    iso_currency_code: 'USD',
    unofficial_currency_code: null,
  },
  mask: '0000',
  official_name: null,
};
const purchase = {
  transaction_id: 'tx-1',
  account_id: 'account-1',
  date: '2026-11-11',
  amount: 12.5,
  name: 'Fixture store',
  iso_currency_code: 'USD',
  unofficial_currency_code: null,
  pending: false,
};

let db: Database.Database;
let paths: string[];
let respond: (path: string) => unknown;

function plaidError(code: string, status = 400, type = 'ITEM_ERROR') {
  // Shaped like an axios error from the Plaid SDK, including the request
  // config that carries secrets.
  return Object.assign(new Error(`Plaid says private-detail ${code}`), {
    config: { data: '{"secret":"private-secret"}' },
    response: {
      status,
      data: {
        error_type: type,
        error_code: code,
        error_message: 'private-detail',
      },
    },
  });
}

function connector(scope = fileId, env: Record<string, string> = {}) {
  const config = readPlaidConfig({
    PLAID_ENABLED: 'true',
    PLAID_CLIENT_ID: 'test-id',
    PLAID_SECRET: 'test-secret',
    PLAID_ENCRYPTION_KEY: key.toString('base64'),
    PLAID_OPTIONAL_PRODUCTS: 'investments,liabilities',
    ...env,
  });
  if (!config) throw new Error('Test Plaid config required');
  const client = new PlaidApi(
    new Configuration({
      basePath: 'https://sandbox.plaid.com',
      baseOptions: {
        adapter: async (request: { url?: string; baseURL?: string }) => {
          const path = new URL(request.url ?? '', request.baseURL).pathname;
          paths.push(path);
          return {
            data: await respond(path),
            status: 200,
            statusText: 'OK',
            headers: {},
            config: request,
          };
        },
      },
    }),
  );
  const store = createPlaidStore(db, key, 'sandbox');
  const service = createPlaidService(
    client,
    store,
    config,
    createPlaidIngestion(db, key, store),
  );
  return { plaid: createPlaidConnector({ service, config, scope }), store };
}

function seed(products: string[], scope = fileId, id = itemId) {
  createPlaidStore(db, key, 'sandbox').saveItem(scope, id, 'access-fixture', {
    item_id: id,
    products,
    billed_products: products,
  });
}

function transactions() {
  return createFinancialStore(db, createVault(key), fileId).transactions();
}

const syncPage = {
  added: [purchase],
  modified: [],
  removed: [],
  has_more: false,
  next_cursor: 'cursor-1',
};
function defaults(path: string): unknown {
  if (path === '/accounts/get') return { accounts: [checking] };
  if (path === '/transactions/sync') return syncPage;
  if (path === '/investments/holdings/get') {
    return { accounts: [], holdings: [], securities: [] };
  }
  if (path === '/liabilities/get') return { accounts: [], liabilities: {} };
  throw new Error(`Unexpected test endpoint ${path}`);
}

beforeEach(() => {
  db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  db.exec(
    'CREATE TABLE files(id TEXT PRIMARY KEY, deleted INTEGER NOT NULL DEFAULT 0);',
  );
  db.prepare('INSERT INTO files(id) VALUES (?), (?)').run(fileId, otherFileId);
  createPlaidSchema(db);
  paths = [];
  respond = defaults;
});
afterEach(() => db.close());

const signal = new AbortController().signal;

describe('Plaid connector collect', () => {
  it('collects accounts and transactions and does not duplicate them on a rerun', async () => {
    applyFinancialSchema(db);
    seed(['transactions']);
    const { plaid } = connector();
    expect(await plaid.collect(itemId, signal)).toEqual({
      collected: [
        { product: 'accounts', updated: 1 },
        { product: 'transactions', updated: 1 },
      ],
      skipped: [],
    });
    // Plaid resends the same page, as after a lost lease.
    await plaid.collect(itemId, signal);
    expect(transactions()).toMatchObject([
      { externalId: 'tx-1', amount: { minor: '-1250' } },
    ]);
    expect(transactions()).toHaveLength(1);
  });

  it('collects an investments-only Item without calling Transactions', async () => {
    applyFinancialSchema(db);
    seed(['investments']);
    const { plaid } = connector();
    expect(await plaid.collect(itemId, signal)).toEqual({
      collected: [
        { product: 'accounts', updated: 1 },
        { product: 'investments', updated: 0 },
      ],
      skipped: [],
    });
    expect(paths).toEqual(['/accounts/get', '/investments/holdings/get']);
  });

  it('skips a product the server does not have configured', async () => {
    applyFinancialSchema(db);
    seed(['transactions', 'liabilities']);
    const { plaid } = connector(fileId, { PLAID_OPTIONAL_PRODUCTS: '' });
    expect(await plaid.collect(itemId, signal)).toMatchObject({
      skipped: [{ product: 'liabilities', reason: 'not_configured' }],
    });
    expect(paths).not.toContain('/liabilities/get');
  });

  it('treats a failed ingestion as a failure and ingests the stored data on the next run', async () => {
    // No financial tables yet: Plaid data is stored, ingestion fails.
    seed(['transactions']);
    const { plaid, store } = connector();
    const error = await plaid.collect(itemId, signal).catch(e => e);
    expect(plaid.classify(error)).toEqual({
      code: 'INGESTION_FAILED',
      action: 'wait',
      retryable: true,
    });
    expect(store.item(fileId, itemId).cursor).toBe('cursor-1');

    applyFinancialSchema(db);
    respond = path =>
      path === '/transactions/sync'
        ? { ...syncPage, added: [], next_cursor: 'cursor-2' }
        : defaults(path);
    await plaid.collect(itemId, signal);
    // The transaction came from the first run's stored records.
    expect(transactions()).toMatchObject([{ externalId: 'tx-1' }]);
  });

  it("does not find another budget's Item and writes nothing for it", async () => {
    applyFinancialSchema(db);
    seed(['transactions'], otherFileId, 'item-other');
    const { plaid, store } = connector(fileId);
    const error = await plaid.collect('item-other', signal).catch(e => e);
    expect(plaid.classify(error)).toEqual({
      code: 'PLAID_ITEM_NOT_FOUND',
      action: 'reconnect',
      retryable: false,
    });
    expect(paths).toEqual([]);
    expect(store.item(otherFileId, 'item-other').cursor).toBeNull();
  });

  it.each([
    ['liabilities', '/liabilities/get', 'NO_LIABILITY_ACCOUNTS'],
    ['investments', '/investments/holdings/get', 'NO_INVESTMENT_ACCOUNTS'],
    ['investments', '/investments/holdings/get', 'PRODUCTS_NOT_SUPPORTED'],
  ])(
    'skips %s when Plaid answers %s with %s and keeps the rest',
    async (product, path, code) => {
      applyFinancialSchema(db);
      seed(['transactions', product]);
      const { plaid } = connector();
      respond = requested => {
        if (requested === path) throw plaidError(code);
        return defaults(requested);
      };
      expect(await plaid.collect(itemId, signal)).toEqual({
        collected: [
          { product: 'accounts', updated: 1 },
          { product: 'transactions', updated: 1 },
        ],
        skipped: [{ product, reason: 'not_supported' }],
      });
      expect(transactions()).toMatchObject([{ externalId: 'tx-1' }]);
    },
  );

  it('fails without calling Plaid when the Item has no product metadata', async () => {
    applyFinancialSchema(db);
    // What an interrupted Link completion leaves behind.
    createPlaidStore(db, key, 'sandbox').saveItem(
      fileId,
      itemId,
      'access-fixture',
      {
        item_id: itemId,
      },
    );
    const { plaid } = connector();
    const error = await plaid.collect(itemId, signal).catch(e => e);
    expect(plaid.classify(error)).toEqual({
      code: 'PLAID_METADATA_MISSING',
      action: 'reauthorize',
      retryable: false,
    });
    expect(paths).toEqual([]);
  });

  it('stops before the next request when the run is aborted', async () => {
    applyFinancialSchema(db);
    seed(['transactions']);
    const { plaid } = connector();
    const controller = new AbortController();
    respond = path => {
      controller.abort();
      return defaults(path);
    };
    await expect(plaid.collect(itemId, controller.signal)).rejects.toThrow();
    expect(paths).toEqual(['/accounts/get']);
  });
});

describe('Plaid connector classify', () => {
  it.each([
    [
      'ITEM_LOGIN_REQUIRED',
      'ITEM_ERROR',
      400,
      { action: 'reauthorize', retryable: false },
    ],
    [
      'INSUFFICIENT_CREDENTIALS',
      'ITEM_ERROR',
      400,
      { action: 'reauthorize', retryable: false },
    ],
    [
      'USER_PERMISSION_REVOKED',
      'ITEM_ERROR',
      400,
      { action: 'reauthorize', retryable: false },
    ],
    [
      'ADDITIONAL_CONSENT_REQUIRED',
      'ITEM_ERROR',
      400,
      { action: 'reauthorize', retryable: false },
    ],
    [
      'ITEM_NOT_FOUND',
      'ITEM_ERROR',
      400,
      { action: 'reconnect', retryable: false },
    ],
    [
      'INVALID_ACCESS_TOKEN',
      'INVALID_INPUT',
      400,
      { action: 'reconnect', retryable: false },
    ],
    [
      'INSTITUTION_DOWN',
      'INSTITUTION_ERROR',
      400,
      { action: 'wait', retryable: true },
    ],
    [
      'PRODUCT_NOT_READY',
      'ITEM_ERROR',
      400,
      { action: 'wait', retryable: true },
    ],
    [
      'TRANSACTIONS_SYNC_LIMIT',
      'RATE_LIMIT_EXCEEDED',
      429,
      { action: 'wait', retryable: true, retryAfterMs: 60_000 },
    ],
    [
      'ACCOUNTS_LIMIT',
      'RATE_LIMIT_EXCEEDED',
      429,
      { action: 'wait', retryable: true, retryAfterMs: 60_000 },
    ],
    [
      'INSTITUTION_NO_LONGER_SUPPORTED',
      'INSTITUTION_ERROR',
      400,
      { action: 'unsupported', retryable: false },
    ],
    [
      'INVALID_API_KEYS',
      'INVALID_INPUT',
      400,
      { action: 'configuration', retryable: false },
    ],
    [
      'INVALID_FIELD',
      'INVALID_REQUEST',
      400,
      { action: 'configuration', retryable: false },
    ],
    [
      'INTERNAL_SERVER_ERROR',
      'API_ERROR',
      500,
      { action: 'wait', retryable: true },
    ],
    ['SOMETHING_NEW', 'ITEM_ERROR', 400, { action: 'wait', retryable: true }],
  ] as const)(
    'maps %s (%s) from a real collect',
    async (code, type, status, expected) => {
      applyFinancialSchema(db);
      seed(['transactions']);
      const { plaid } = connector();
      respond = () => {
        throw plaidError(code, status, type);
      };
      const error = await plaid.collect(itemId, signal).catch(e => e);
      const failure = plaid.classify(error);
      expect(failure).toEqual({ code, ...expected });
      expect(JSON.stringify(failure)).not.toMatch(/private-/);
    },
  );

  it('retries a network failure that has no Plaid code', () => {
    const { plaid } = connector();
    expect(
      plaid.classify(
        Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' }),
      ),
    ).toEqual({
      code: 'PLAID_REQUEST_FAILED',
      action: 'wait',
      retryable: true,
    });
  });

  it('does not store a Plaid code that is not a plain identifier', async () => {
    applyFinancialSchema(db);
    seed(['transactions']);
    const { plaid } = connector();
    respond = () => {
      throw plaidError('bad code with spaces and private-detail');
    };
    const error = await plaid.collect(itemId, signal).catch(e => e);
    expect(plaid.classify(error)).toEqual({
      code: 'PLAID_REQUEST_FAILED',
      action: 'wait',
      retryable: true,
    });
  });
});
