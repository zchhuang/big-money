import {
  createHash,
  generateKeyPairSync,
  randomBytes,
  sign,
} from 'node:crypto';

import Database from 'better-sqlite3';
import express from 'express';
import { Configuration, PlaidApi, Products } from 'plaid/legacy';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getAccountDb } from '#account-db';
import {
  connectorRefreshJob,
  enqueueRefresh,
  REFRESH_EVERY_MS,
} from '#connectors/refresh';
import { applyFinancialSchema } from '#financial/schema';
import { createFinancialStore } from '#financial/store';
import { createJobs, RetryableJobError } from '#jobs/index';
import type { Jobs } from '#jobs/index';
import { applyJobsSchema } from '#jobs/schema';
import { captureLog } from '#logging/testing';
import { createProfileService } from '#profiles/service';
import { addPerson, createOwnerTables } from '#profiles/testing';

import { historyTarget } from './activity-window';
import { activityBackfillJob } from './backfill';
import { readPlaidConfig } from './config';
import type { PlaidConfig } from './config';
import { historyView } from './connections';
import { LINK_FINISH_JOB, linkFinishJob } from './link-finish';
import { createPlaidRouter, createPlaidWebhookRouter } from './router';
import { applyPlaidSchema, dropPlaidSchema } from './schema';
import { createPlaidService } from './service';
import type { PlaidService } from './service';
import { createPlaidIngestion } from './source';
import { createPlaidStore, sealContext } from './store';
import type { FinancialRecord } from './store';
import { createVault } from './vault';
import { queueWebhookRefresh, receivePlaidWebhook } from './webhook';

const key = randomBytes(32);
const env = {
  PLAID_ENABLED: 'true',
  PLAID_CLIENT_ID: 'test-id',
  PLAID_SECRET: 'test-secret',
  PLAID_ENCRYPTION_KEY: key.toString('base64'),
};
function configuration(): PlaidConfig {
  const config = readPlaidConfig(env);
  if (!config) throw new Error('Test Plaid config required');
  return config;
}
// The personal profiles of the users the shared test sessions sign in as:
// valid-token is genericAdmin and valid-token-user is genericUser.
const profiles = createProfileService(getAccountDb().db);
const profileId = profiles.ensurePersonalProfile('genericAdmin');
const secondProfileId = profiles.ensurePersonalProfile('genericUser');
const itemId = 'item-test';
const accessToken = 'access-sandbox-secret';
const account = {
  account_id: 'account-1',
  name: 'Brokerage',
  type: 'investment',
  subtype: 'brokerage',
  balances: {
    current: 12.3456,
    available: null,
    limit: null,
    iso_currency_code: 'USD',
    unofficial_currency_code: null,
  },
  mask: '1234',
  official_name: null,
};
let db: Database.Database;
let store: ReturnType<typeof createPlaidStore>;
const calls: { path: string; body: Record<string, unknown> }[] = [];
let respond: (path: string, body: Record<string, unknown>) => unknown;
function client() {
  return new PlaidApi(
    new Configuration({
      basePath: 'https://sandbox.plaid.com',
      baseOptions: {
        adapter: async (config: {
          data?: string;
          url?: string;
          baseURL?: string;
        }) => {
          const body = JSON.parse(config.data ?? '{}');
          const path = new URL(config.url ?? '', config.baseURL).pathname;
          calls.push({ path, body });
          return {
            data: await respond(path, body),
            status: 200,
            statusText: 'OK',
            headers: {},
            config,
          };
        },
      },
    }),
  );
}
function service(config = configuration()) {
  return createPlaidService(
    client(),
    store,
    config,
    createPlaidIngestion(db, key, store),
  );
}
function seed(products = ['transactions', 'investments', 'liabilities']) {
  store.saveItem(profileId, itemId, accessToken, {
    item_id: itemId,
    products,
    consented_products: ['transactions', 'investments', 'liabilities'],
  });
}
function defaults(path: string): unknown {
  if (path === '/link/token/create') {
    return {
      link_token: 'link-sandbox-test',
      hosted_link_url: 'https://secure.plaid.com/link/test',
      expiration: new Date(Date.now() + 60_000).toISOString(),
    };
  }
  if (path === '/link/token/get') {
    return {
      link_sessions: [
        {
          finished_at: new Date().toISOString(),
          results: {
            item_add_results: [{ public_token: 'public-sandbox-test' }],
          },
        },
      ],
    };
  }
  if (path === '/item/public_token/exchange') {
    return { access_token: accessToken, item_id: itemId };
  }
  if (path === '/item/get') {
    return {
      item: {
        item_id: itemId,
        institution_id: 'ins_1',
        consented_products: ['transactions', 'investments'],
      },
    };
  }
  if (path === '/accounts/get') return { accounts: [account] };
  if (path === '/item/remove') return {};
  throw new Error(`Unexpected test endpoint ${path}`);
}
beforeEach(() => {
  db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  createOwnerTables(db);
  addPerson(db, 'genericAdmin', profileId);
  addPerson(db, 'genericUser', secondProfileId);
  applyPlaidSchema(db);
  store = createPlaidStore(db, key, 'sandbox');
  calls.length = 0;
  respond = path => defaults(path);
});
afterEach(() => db.close());

describe('Plaid configuration and encryption', () => {
  it('is opt-in, sandbox-first, and only asks consent for Investments and Liabilities by default', () => {
    expect(readPlaidConfig({})).toBeNull();
    expect(configuration().environment).toBe('sandbox');
    expect(configuration().products).toEqual([Products.Transactions]);
    // Optional products are billed when the Item is created; consented
    // ones only when first called (decision D3, 2026-12-11).
    expect(configuration().optionalProducts).toEqual([]);
    expect(configuration().consentedProducts).toEqual([
      Products.Investments,
      Products.Liabilities,
    ]);
    expect(() =>
      readPlaidConfig({ ...env, PLAID_ENV: 'development' }),
    ).toThrow();
    expect(() =>
      readPlaidConfig({ ...env, PLAID_ENCRYPTION_KEY: 'invalid' }),
    ).toThrow();
    expect(() =>
      readPlaidConfig({ ...env, PLAID_PRODUCTS: 'transfer' }),
    ).toThrow();
    expect(() =>
      readPlaidConfig({ ...env, PLAID_OPTIONAL_PRODUCTS: 'transactions' }),
    ).toThrow();
    expect(() =>
      readPlaidConfig({ ...env, PLAID_CONSENTED_PRODUCTS: 'transfer' }),
    ).toThrow();
    expect(() =>
      readPlaidConfig({ ...env, PLAID_CONSENTED_PRODUCTS: 'transactions' }),
    ).toThrow();
    // Spaces around a list are tolerated.
    expect(
      readPlaidConfig({ ...env, PLAID_CONSENTED_PRODUCTS: ' investments, ' })
        ?.consentedProducts,
    ).toEqual([Products.Investments]);
    expect(() =>
      readPlaidConfig({
        ...env,
        PLAID_OPTIONAL_PRODUCTS: 'liabilities',
        PLAID_CONSENTED_PRODUCTS: 'liabilities',
      }),
    ).toThrow();
  });
  it('keeps a server that still sets PLAID_OPTIONAL_PRODUCTS working, asking consent only for the rest', () => {
    const config = readPlaidConfig({
      ...env,
      PLAID_OPTIONAL_PRODUCTS: 'investments',
    });
    expect(config).toMatchObject({
      optionalProducts: [Products.Investments],
      consentedProducts: [Products.Liabilities],
    });
  });
  it('rejects tampering, wrong keys, and ciphertext moved to another record', () => {
    const vault = createVault(key);
    const encrypted = vault.seal({ secret: accessToken }, 'budget-a:item');
    expect(encrypted).not.toContain(accessToken);
    expect(vault.open(encrypted, 'budget-a:item')).toEqual({
      secret: accessToken,
    });
    expect(() => vault.open(encrypted, 'budget-b:item')).toThrow();
    expect(() =>
      createVault(randomBytes(32)).open(encrypted, 'budget-a:item'),
    ).toThrow();
    const parts = encrypted.split('.');
    parts[2] = Buffer.alloc(16).toString('base64');
    expect(() => vault.open(parts.join('.'), 'budget-a:item')).toThrow();
  });
});

describe('Link lifecycle and persistence', () => {
  it('completes Hosted Link, retains investment account detail, and never returns access tokens', async () => {
    const api = service();
    const link = await api.createLink(profileId);
    expect(link.url).toBe('https://secure.plaid.com/link/test');
    expect(calls[0].body).toMatchObject({
      products: ['transactions'],
      additional_consented_products: ['investments', 'liabilities'],
    });
    // Nothing beyond Transactions is initialized, so nothing else is billed.
    expect(calls[0].body).not.toHaveProperty('optional_products');
    expect(calls[0].body).not.toHaveProperty('account_filters');
    // Plaid keeps the person on its own page after a bank's OAuth sign-in: it
    // is given no address of ours to send them to.
    expect(calls[0].body).not.toHaveProperty('redirect_uri');
    expect(calls[0].body.hosted_link).toEqual({});
    expect(await api.complete(profileId, link.sessionId)).toMatchObject({
      itemId,
    });
    expect(store.records(profileId, itemId, 'account', 100, 0)).toEqual([
      account,
    ]);
    expect(JSON.stringify(api.list(profileId))).not.toContain(accessToken);
    expect(
      JSON.stringify(db.prepare('SELECT * FROM plaid_items').all()),
    ).not.toContain(accessToken);
    expect(await api.complete(profileId, link.sessionId)).toMatchObject({
      itemId,
    });
    expect(
      calls.filter(c => c.path === '/item/public_token/exchange'),
    ).toHaveLength(1);
  });
  it('can connect investment-only institutions without requiring Transactions', async () => {
    await service().createLink(profileId, undefined, 'investments');
    expect(calls[0].body.products).toEqual(['investments']);
    expect(calls[0].body.additional_consented_products).toEqual([
      'liabilities',
    ]);
    expect(calls[0].body).not.toHaveProperty('optional_products');
  });
  it('keeps a completed Link exchange encrypted across a SQLite reopen', async () => {
    seed();
    const reopenedDb = new Database(db.serialize());
    try {
      const reopened = createPlaidStore(reopenedDb, key, 'sandbox');
      expect(reopened.token(profileId, itemId)).toBe(accessToken);
    } finally {
      reopenedDb.close();
    }
    expect(
      JSON.stringify(db.prepare('SELECT * FROM plaid_items').all()),
    ).not.toContain(accessToken);
  });
  it('scopes Link sessions to the profile that started them', async () => {
    const api = service();
    const link = await api.createLink(profileId);
    await expect(api.complete(secondProfileId, link.sessionId)).rejects.toThrow(
      'plaid-session-not-found',
    );
    expect(calls).toHaveLength(1);
    expect(api.list(secondProfileId)).toEqual([]);
  });
  it('waits for Link completion before exchanging', async () => {
    const api = service();
    const link = await api.createLink(profileId);
    respond = path =>
      path === '/link/token/get' ? { link_sessions: [] } : defaults(path);
    await expect(api.complete(profileId, link.sessionId)).rejects.toThrow(
      'plaid-link-pending',
    );
    expect(calls.some(c => c.path === '/item/public_token/exchange')).toBe(
      false,
    );
  });
  it('logs where a waiting sign-in stands, once per change and without names', async () => {
    const logged = captureLog();
    const api = service();
    const link = await api.createLink(profileId);
    const events = [
      {
        event_name: 'OPEN_OAUTH',
        timestamp: '2026-12-18T05:56:50Z',
        event_id: 'e1',
        event_metadata: {
          view_name: 'OAUTH',
          institution_name: 'Fixture Bank',
          institution_search_query: 'fixture',
        },
      },
    ];
    respond = path =>
      path === '/link/token/get'
        ? { link_sessions: [{ link_session_id: 's1', events }] }
        : defaults(path);
    for (let check = 0; check < 2; check++) {
      await expect(api.complete(profileId, link.sessionId)).rejects.toThrow(
        'plaid-link-pending',
      );
    }
    const lines = logged.of('plaid.link');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(
      'sessions=1 finished=0 step=OPEN_OAUTH view=OAUTH',
    );
    expect(logged.text()).not.toMatch(/Fixture|fixture/);
  });
  it('recovers after an accounts outage without re-exchanging the one-time token', async () => {
    const api = service();
    const link = await api.createLink(profileId);
    respond = path => {
      if (path === '/accounts/get') throw new Error('offline');
      return defaults(path);
    };
    await expect(api.complete(profileId, link.sessionId)).rejects.toThrow(
      'offline',
    );
    expect(store.token(profileId, itemId)).toBe(accessToken);
    respond = path => defaults(path);
    await api.complete(profileId, link.sessionId);
    expect(
      calls.filter(c => c.path === '/item/public_token/exchange'),
    ).toHaveLength(1);
  });
  it('reconnects an existing Item without creating another credential', async () => {
    seed();
    const api = service();
    const link = await api.createLink(profileId, itemId);
    expect(calls[0].body).toHaveProperty('access_token', accessToken);
    // Update mode re-authorizes; it asks for no product or consent.
    for (const field of [
      'products',
      'optional_products',
      'additional_consented_products',
    ]) {
      expect(calls[0].body).not.toHaveProperty(field);
    }
    await api.complete(profileId, link.sessionId);
    expect(calls.some(c => c.path === '/item/public_token/exchange')).toBe(
      false,
    );
  });
  it('asks consent for one product in update mode, and nothing else', async () => {
    seed(['transactions']);
    await service().createLink(profileId, itemId, 'investments');
    expect(calls[0].body).toHaveProperty('access_token', accessToken);
    expect(calls[0].body.additional_consented_products).toEqual([
      'investments',
    ]);
    for (const field of ['products', 'optional_products']) {
      expect(calls[0].body).not.toHaveProperty(field);
    }
  });
  it('refuses update mode for a product the server does not collect', async () => {
    seed();
    await expect(
      service().createLink(profileId, itemId, 'auth'),
    ).rejects.toThrow('plaid-product-not-configured');
    expect(calls).toHaveLength(0);
  });
  it('prevents cross-profile access and cleans up only after provider revocation succeeds', async () => {
    seed();
    const api = service();
    expect(() => store.token(secondProfileId, itemId)).toThrow();
    expect(() =>
      createPlaidStore(db, key, 'production').token(profileId, itemId),
    ).toThrow();
    await expect(api.remove(secondProfileId, itemId)).rejects.toThrow();
    expect(calls).toHaveLength(0);
    respond = () => {
      throw new Error('offline');
    };
    await expect(api.remove(profileId, itemId)).rejects.toThrow();
    expect(store.token(profileId, itemId)).toBe(accessToken);
    respond = path => defaults(path);
    await api.remove(profileId, itemId);
    expect(api.list(profileId)).toEqual([]);
  });
  it('creates and reverses the migration schema', () => {
    dropPlaidSchema(db);
    expect(
      db
        .prepare("SELECT name FROM sqlite_master WHERE name LIKE 'plaid_%'")
        .all(),
    ).toEqual([]);
    applyPlaidSchema(db);
    seed();
    db.prepare('DELETE FROM users WHERE id = ?').run('genericAdmin');
    expect(store.list(profileId)).toEqual([]);
  });
});

describe('transaction and product data', () => {
  it('restarts a mutated pagination batch and commits all pages with the cursor atomically', async () => {
    seed();
    let attempt = 0;
    respond = (_path, body) => {
      if (!body.cursor) {
        attempt++;
        return {
          added: [
            {
              transaction_id: attempt === 1 ? 'discarded' : 'kept',
              account_id: 'account-1',
              amount: 5,
            },
          ],
          modified: [],
          removed: [],
          has_more: true,
          next_cursor: 'page-2',
        };
      }
      if (attempt === 1) {
        throw Object.assign(new Error('Pagination mutated'), {
          response: {
            data: {
              error_code: 'TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION',
            },
          },
        });
      }
      return {
        added: [],
        modified: [
          { transaction_id: 'kept', account_id: 'account-1', amount: 7 },
        ],
        removed: [],
        has_more: false,
        next_cursor: 'done',
      };
    };
    await service().syncTransactions(profileId, itemId);
    expect(store.item(profileId, itemId).cursor).toBe('done');
    expect(store.records(profileId, itemId, 'transaction', 100, 0)).toEqual([
      { transaction_id: 'kept', account_id: 'account-1', amount: 7 },
    ]);
    expect(attempt).toBe(2);
  });
  it('keeps data and cursor unchanged when any page fails', async () => {
    seed();
    respond = (_path, body) => {
      if (body.cursor) throw new Error('offline');
      return {
        added: [{ transaction_id: 'partial' }],
        modified: [],
        removed: [],
        has_more: true,
        next_cursor: 'page-2',
      };
    };
    await expect(service().syncTransactions(profileId, itemId)).rejects.toThrow(
      'offline',
    );
    expect(store.item(profileId, itemId).cursor).toBeNull();
    expect(store.records(profileId, itemId, 'transaction', 100, 0)).toEqual([]);
  });
  it('applies deletions and rejects stale concurrent writes', async () => {
    seed();
    respond = () => ({
      added: [{ transaction_id: 'deleted', account_id: 'account-1' }],
      modified: [],
      removed: [],
      has_more: false,
      next_cursor: 'first',
    });
    const api = service();
    await api.syncTransactions(profileId, itemId);
    respond = () => ({
      added: [],
      modified: [],
      removed: [{ transaction_id: 'deleted' }],
      has_more: false,
      next_cursor: 'second',
    });
    await api.syncTransactions(profileId, itemId);
    expect(store.records(profileId, itemId, 'transaction', 100, 0)).toEqual([]);
    expect(() => store.apply(profileId, itemId, 0, [])).toThrow(
      'plaid-sync-conflict',
    );
  });
  it('replaces investment and loan snapshots without flattening product-specific fields', async () => {
    seed();
    respond = path =>
      path === '/investments/holdings/get'
        ? {
            holdings: [
              {
                account_id: 'account-1',
                security_id: 'security-1',
                quantity: 0.123456,
              },
            ],
            securities: [{ security_id: 'security-1', ticker_symbol: 'ABC' }],
            accounts: [{ account_id: 'account-1' }],
          }
        : {
            liabilities: {
              mortgage: [
                { account_id: 'loan-1', interest_rate: { percentage: 4.5 } },
              ],
              credit: null,
              student: null,
            },
          };
    const api = service();
    await api.snapshot(profileId, itemId, 'investments');
    await api.snapshot(profileId, itemId, 'liabilities');
    expect(store.records(profileId, itemId, 'holding', 100, 0)).toMatchObject([
      { quantity: 0.123456 },
    ]);
    expect(store.records(profileId, itemId, 'liability', 100, 0)).toMatchObject(
      [{ interest_rate: { percentage: 4.5 } }],
    );
    respond = () => ({ holdings: [], securities: [], accounts: [] });
    await api.snapshot(profileId, itemId, 'investments');
    expect(store.records(profileId, itemId, 'holding', 100, 0)).toEqual([]);
    expect(store.records(profileId, itemId, 'liability', 100, 0)).toHaveLength(
      1,
    );
  });
  it.each([
    [
      'holdings',
      (api: PlaidService) => api.snapshot(profileId, itemId, 'investments'),
    ],
    [
      'loans',
      (api: PlaidService) => api.snapshot(profileId, itemId, 'liabilities'),
    ],
    [
      'investment activity',
      (api: PlaidService) =>
        api.investmentTransactions(
          profileId,
          itemId,
          '2026-01-01',
          '2026-02-01',
        ),
    ],
  ])(
    'does not start billing for %s on an Item that only consented',
    async (_case, read) => {
      // A default Link: Transactions initialized, the rest only consented.
      seed(['transactions']);
      await expect(read(service())).rejects.toThrow(
        'plaid-product-not-initialized',
      );
      expect(calls).toHaveLength(0);
    },
  );
  it.each(['auth', 'identity'] as const)(
    'does not start billing for %s when a server only asks consent for it',
    async product => {
      const config = readPlaidConfig({
        ...env,
        PLAID_CONSENTED_PRODUCTS: `investments,liabilities,${product}`,
      });
      if (!config) throw new Error('Test Plaid config required');
      seed(['transactions']);
      await expect(
        service(config).snapshot(profileId, itemId, product),
      ).rejects.toThrow('plaid-product-not-initialized');
      expect(calls).toHaveLength(0);
    },
  );
  it('does not initialize products outside the configured allowlist', async () => {
    seed();
    await expect(service().snapshot(profileId, itemId, 'auth')).rejects.toThrow(
      'plaid-product-not-configured',
    );
    expect(calls).toHaveLength(0);
  });
});

describe('investment activity', () => {
  it('paginates investment transactions and retains associated securities', async () => {
    seed();
    respond = (_path, body) => {
      const options = body.options;
      const offset =
        options && typeof options === 'object' && 'offset' in options
          ? options.offset
          : 0;
      return {
        investment_transactions: [
          {
            investment_transaction_id: offset ? 'sell' : 'buy',
            account_id: 'account-1',
            quantity: 0.002,
          },
        ],
        securities: [{ security_id: 's1' }],
        total_investment_transactions: 2,
      };
    };
    await service().investmentTransactions(
      profileId,
      itemId,
      '2026-01-01',
      '2026-11-11',
    );
    expect(
      store.records(profileId, itemId, 'investment_transaction', 100, 0),
    ).toHaveLength(2);
    expect(store.records(profileId, itemId, 'security', 100, 0)).toHaveLength(
      1,
    );
    expect(calls[1].body.options).toMatchObject({ offset: 1 });
  });
});

describe('signed webhooks', () => {
  it('checks signature, exact body hash, age, and records duplicate delivery only once', async () => {
    seed();
    const { privateKey, publicKey } = generateKeyPairSync('ec', {
      namedCurve: 'prime256v1',
    });
    respond = () => ({
      key: {
        ...publicKey.export({ format: 'jwk' }),
        alg: 'ES256',
        expired_at: null,
      },
    });
    const body = Buffer.from(
      JSON.stringify({
        item_id: itemId,
        webhook_type: 'ITEM',
        webhook_code: 'ERROR',
      }),
    );
    function jwt(age = 0) {
      const head = Buffer.from(
        JSON.stringify({ alg: 'ES256', kid: 'test-key' }),
      ).toString('base64url');
      const claims = Buffer.from(
        JSON.stringify({
          iat: Date.now() / 1000 - age,
          request_body_sha256: createHash('sha256').update(body).digest('hex'),
        }),
      ).toString('base64url');
      return `${head}.${claims}.${sign('sha256', Buffer.from(`${head}.${claims}`), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
    }
    // A retry replays the same signed delivery.
    const delivery = jwt();
    await receivePlaidWebhook(client(), store, delivery, body);
    await receivePlaidWebhook(client(), store, delivery, body);
    expect(db.prepare('SELECT * FROM plaid_webhook_events').all()).toHaveLength(
      1,
    );
    expect(store.item(profileId, itemId).status).toBe('attention_required');
    await expect(
      receivePlaidWebhook(client(), store, jwt(), Buffer.from('{}')),
    ).rejects.toThrow('body hash');
    await expect(
      receivePlaidWebhook(client(), store, jwt(301), body),
    ).rejects.toThrow('Expired');
    await expect(
      receivePlaidWebhook(
        client(),
        store,
        jwt().slice(0, -8) + 'AAAAAAAA',
        body,
      ),
    ).rejects.toThrow('signature');
  });
});

describe('webhook-triggered refresh', () => {
  // Each call is a separate signed delivery; iatOffset moves its signing time.
  function signed(type: string, code: string, iatOffset = 0) {
    const { privateKey, publicKey } = generateKeyPairSync('ec', {
      namedCurve: 'prime256v1',
    });
    respond = () => ({
      key: {
        ...publicKey.export({ format: 'jwk' }),
        alg: 'ES256',
        expired_at: null,
      },
    });
    const body = Buffer.from(
      JSON.stringify({
        item_id: itemId,
        webhook_type: type,
        webhook_code: code,
      }),
    );
    const head = Buffer.from(
      JSON.stringify({ alg: 'ES256', kid: 'test-key' }),
    ).toString('base64url');
    const claims = Buffer.from(
      JSON.stringify({
        iat: Math.floor(Date.now() / 1000) + iatOffset,
        request_body_sha256: createHash('sha256').update(body).digest('hex'),
      }),
    ).toString('base64url');
    const jwt = `${head}.${claims}.${sign('sha256', Buffer.from(`${head}.${claims}`), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
    return { jwt, body };
  }
  async function deliver(type: string, code: string, iatOffset = 0) {
    const { jwt, body } = signed(type, code, iatOffset);
    return receivePlaidWebhook(client(), store, jwt, body);
  }
  function jobs() {
    applyJobsSchema(db);
    return createJobs({
      db,
      pollMs: 5,
      definitions: [connectorRefreshJob(() => null)],
    });
  }
  const owner = () => ({ kind: 'profile', id: profileId }) as const;

  it.each([
    ['TRANSACTIONS', 'SYNC_UPDATES_AVAILABLE'],
    ['HOLDINGS', 'DEFAULT_UPDATE'],
    ['ITEM', 'LOGIN_REPAIRED'],
  ])(
    'queues a refresh for %s %s, none for a replay, and one for a later event with the same body',
    async (type, code) => {
      seed();
      const system = jobs();
      const first = signed(type, code, -120);
      queueWebhookRefresh(
        system,
        await receivePlaidWebhook(client(), store, first.jwt, first.body),
      );
      const [queued] = system.listJobs(owner());
      expect(queued).toMatchObject({
        type: 'connectors.refresh',
        key: `plaid:${itemId}`,
        state: 'queued',
      });
      // Let the first refresh finish, so a later one could not just join it.
      system.start();
      await system.waitFor(queued.id, owner(), { timeoutMs: 5_000 });
      await system.stop({ graceMs: 100 });
      // The same signed delivery again (a replay) queues nothing.
      queueWebhookRefresh(
        system,
        await receivePlaidWebhook(client(), store, first.jwt, first.body),
      );
      expect(system.listJobs(owner())).toHaveLength(1);
      // Plaid's bodies carry no id or time: a later event has the same body.
      queueWebhookRefresh(system, await deliver(type, code));
      expect(system.listJobs(owner())).toHaveLength(2);
      expect(system.listJobs({ kind: 'profile', id: secondProfileId })).toEqual(
        [],
      );
    },
  );

  it.each([
    ['ITEM', 'WEBHOOK_UPDATE_ACKNOWLEDGED'],
    // Legacy codes sent beside SYNC_UPDATES_AVAILABLE: one refresh is enough.
    ['TRANSACTIONS', 'DEFAULT_UPDATE'],
    ['TRANSACTIONS', 'INITIAL_UPDATE'],
    ['TRANSACTIONS', 'HISTORICAL_UPDATE'],
    // New accounts need update-mode Link; a refresh would not add them.
    ['ITEM', 'NEW_ACCOUNTS_AVAILABLE'],
  ])('queues nothing for %s %s', async (type, code) => {
    seed();
    const system = jobs();
    queueWebhookRefresh(system, await deliver(type, code));
    expect(system.listJobs(owner())).toEqual([]);
  });

  it('queues a refresh from the webhook route, owned by the Item profile', async () => {
    seed();
    const system = jobs();
    const current = {
      config: configuration(),
      client: client(),
      store,
      service: service(),
    };
    const { jwt, body } = signed('TRANSACTIONS', 'SYNC_UPDATES_AVAILABLE');
    await request(
      express().use(
        createPlaidWebhookRouter(
          () => current,
          () => system,
        ),
      ),
    )
      .post('/')
      .set('Content-Type', 'application/json')
      .set('Plaid-Verification', jwt)
      // A string is sent byte for byte; a Buffer would be re-encoded.
      .send(body.toString('utf8'))
      .expect(200);
    expect(system.listJobs(owner())).toMatchObject([
      { type: 'connectors.refresh', key: `plaid:${itemId}` },
    ]);
  });

  it('follows the latest ITEM event when the same codes come back', async () => {
    seed();
    for (const [offset, code] of [
      [-200, 'ERROR'],
      [-100, 'LOGIN_REPAIRED'],
      [0, 'ERROR'],
    ] as const) {
      await deliver('ITEM', code, offset);
    }
    expect(store.item(profileId, itemId).status).toBe('attention_required');
    await deliver('ITEM', 'LOGIN_REPAIRED', 10);
    expect(store.item(profileId, itemId).status).toBe('connected');
  });

  it.each([
    ['ERROR', 'attention_required'],
    ['PENDING_EXPIRATION', 'expiring'],
    ['PENDING_DISCONNECT', 'expiring'],
    ['USER_PERMISSION_REVOKED', 'attention_required'],
    ['WEBHOOK_UPDATE_ACKNOWLEDGED', 'connected'],
    ['NEW_ACCOUNTS_AVAILABLE', 'connected'],
  ])('sets an Item status from ITEM %s to %s', async (code, status) => {
    seed();
    await deliver('ITEM', code);
    expect(store.item(profileId, itemId).status).toBe(status);
  });
});

describe('financial ingestion after Plaid changes', () => {
  it('ingests an Item when its Link session completes', async () => {
    applyFinancialSchema(db);
    respond = path =>
      path === '/accounts/get'
        ? {
            accounts: [
              {
                ...account,
                type: 'depository',
                subtype: 'checking',
                // A cash balance in whole cents, as the financial module reads it.
                balances: { ...account.balances, current: 12.34 },
              },
            ],
          }
        : defaults(path);
    const api = service();
    const link = await api.createLink(profileId);
    expect(await api.complete(profileId, link.sessionId)).toEqual({
      itemId,
      ingestion: expect.objectContaining({
        status: 'ok',
        accounts: 1,
        rejected: [],
      }),
    });
    expect(
      createFinancialStore(db, createVault(key), profileId).resolveAccount(
        { provider: 'plaid', connectionId: itemId },
        'account-1',
      ),
    ).toMatchObject({ type: 'bank', name: 'Brokerage' });
  });
});

describe('portfolio ingestion after investment reads', () => {
  const brokerage = {
    account_id: 'brokerage',
    name: 'Fixture brokerage',
    type: 'investment',
    subtype: 'brokerage',
    balances: { iso_currency_code: 'USD', unofficial_currency_code: null },
  };
  const fund = {
    security_id: 'sec-fund',
    name: 'Fixture Index Fund',
    ticker_symbol: 'FIXT',
    figi: null,
    type: 'mutual fund',
    is_cash_equivalent: false,
    close_price: 101.25,
    close_price_as_of: '2026-12-10',
    iso_currency_code: 'USD',
    unofficial_currency_code: null,
  };
  function position(quantity: number) {
    return {
      account_id: 'brokerage',
      security_id: 'sec-fund',
      quantity,
      institution_price: 101.25,
      institution_value: quantity * 101.25,
      cost_basis: null,
      iso_currency_code: 'USD',
      unofficial_currency_code: null,
    };
  }
  function portfolio() {
    const financial = createFinancialStore(db, createVault(key), profileId);
    const id = financial.resolveAccount(
      { provider: 'plaid', connectionId: itemId },
      'brokerage',
    ).id;
    return { latest: financial.portfolio.latestHoldings(id), financial, id };
  }
  beforeEach(() => {
    applyFinancialSchema(db);
    seed();
    // Stored as plain JSON, the way the vault returns it.
    const record: FinancialRecord = JSON.parse(
      JSON.stringify({
        kind: 'account',
        id: 'brokerage',
        accountId: 'brokerage',
        data: brokerage,
      }),
    );
    store.apply(profileId, itemId, store.item(profileId, itemId).revision, [
      record,
    ]);
  });

  it('stores the accounts a holdings read covers, keeps a short apart, and ingests', async () => {
    respond = () => ({
      accounts: [brokerage],
      holdings: [position(12.5), position(-3)],
      securities: [fund],
    });
    const api = service();
    const result = await api.snapshot(profileId, itemId, 'investments');
    expect(result.ingestion).toMatchObject({
      status: 'ok',
      portfolio: { snapshots: { written: 1 } },
    });
    expect(
      store.records(profileId, itemId, 'investment_account', 100, 0),
    ).toEqual([expect.objectContaining({ account_id: 'brokerage' })]);
    expect(
      portfolio().latest?.positions.map(entry => [entry.side, entry.quantity]),
    ).toEqual([
      ['long', { units: '125', scale: 1 }],
      ['short', { units: '3', scale: 0 }],
    ]);

    // Everything sold: the covered account now holds nothing.
    respond = () => ({ accounts: [brokerage], holdings: [], securities: [] });
    await api.snapshot(profileId, itemId, 'investments');
    expect(portfolio().latest?.positions).toEqual([]);
  });

  it.each([
    ['a later holdings read leaves the account out', 'read'],
    ['Plaid says the Item has no investment accounts', 'clear'],
  ])(
    'records an empty snapshot when %s, rather than keeping old positions current',
    async (_, how) => {
      respond = () => ({
        accounts: [brokerage],
        holdings: [position(12.5)],
        securities: [fund],
      });
      const api = service();
      await api.snapshot(profileId, itemId, 'investments');
      expect(portfolio().latest?.positions).toHaveLength(1);

      if (how === 'read') {
        respond = () => ({ accounts: [], holdings: [], securities: [] });
        await api.snapshot(profileId, itemId, 'investments');
      } else {
        const result = await api.clearSnapshot(
          profileId,
          itemId,
          'investments',
        );
        expect(result.ingestion).toMatchObject({ status: 'ok' });
      }
      expect(portfolio().latest?.positions).toEqual([]);
      // The account stays covered, so every later batch says the same.
      expect(
        store.records(profileId, itemId, 'investment_account', 100, 0),
      ).toEqual([expect.objectContaining({ account_id: 'brokerage' })]);
    },
  );

  it('rejects an account whose holdings repeat a position, rather than keeping one of them', async () => {
    respond = () => ({
      accounts: [brokerage],
      holdings: [position(12.5), position(4)],
      securities: [fund],
    });
    const result = await service().snapshot(profileId, itemId, 'investments');
    expect(result.ingestion).toMatchObject({
      status: 'ok',
      rejected: [
        expect.objectContaining({ kind: 'holding', externalId: 'brokerage' }),
      ],
    });
    expect(portfolio().latest).toBeNull();
  });

  it('keeps securities an activity read stored when a holdings read no longer lists them', async () => {
    const sold = {
      ...fund,
      security_id: 'sec-sold',
      name: 'Fixture sold fund',
    };
    respond = path =>
      path === '/investments/transactions/get'
        ? {
            investment_transactions: [],
            securities: [sold],
            total_investment_transactions: 0,
          }
        : { accounts: [brokerage], holdings: [], securities: [fund] };
    const api = service();
    await api.investmentTransactions(
      profileId,
      itemId,
      '2026-11-01',
      '2026-12-11',
    );
    await api.snapshot(profileId, itemId, 'investments');
    expect(
      store
        .records(profileId, itemId, 'security', 100, 0)
        .map(entry => (entry as { security_id: string }).security_id)
        .sort(),
    ).toEqual(['sec-fund', 'sec-sold']);
  });

  function trade(id: string, date: string) {
    return {
      investment_transaction_id: id,
      account_id: 'brokerage',
      security_id: 'sec-fund',
      date,
      name: `Fixture trade ${id}`,
      quantity: 1,
      amount: 100,
      price: 100,
      fees: null,
      type: 'buy',
      subtype: 'buy',
      iso_currency_code: 'USD',
      unofficial_currency_code: null,
    };
  }
  function answer(...trades: ReturnType<typeof trade>[]) {
    respond = () => ({
      investment_transactions: trades,
      securities: [fund],
      total_investment_transactions: trades.length,
    });
  }
  function storedTrades() {
    return store
      .records(profileId, itemId, 'investment_transaction', 100, 0)
      .map(
        entry =>
          (entry as { investment_transaction_id: string })
            .investment_transaction_id,
      )
      .sort();
  }
  function covered() {
    return store.records(profileId, itemId, 'activity_window', 10, 0);
  }

  function today(date: string) {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${date}T12:00:00Z`));
  }
  afterEach(() => vi.useRealTimers());

  it('keeps the activity of each read date as Plaid last returned it, and flags what left', async () => {
    today('2026-12-11');
    const api = service();
    answer(trade('act-a', '2026-11-20'), trade('act-b', '2026-12-05'));
    await api.investmentTransactions(
      profileId,
      itemId,
      '2026-11-01',
      '2026-12-11',
    );
    // A re-read of December only: act-b is gone, act-a was not re-read.
    answer();
    const result = await api.investmentTransactions(
      profileId,
      itemId,
      '2026-12-01',
      '2026-12-11',
    );
    expect(storedTrades()).toEqual(['act-a']);
    expect(result.ingestion).toMatchObject({
      status: 'ok',
      portfolio: { activity: { missing: 1 } },
    });
    const { financial, id } = portfolio();
    expect(
      financial.portfolio
        .activity(id)
        .map(record => [record.description, record.missing !== null]),
    ).toEqual([
      ['Fixture trade act-a', false],
      ['Fixture trade act-b', true],
    ]);
  });

  it.each([
    // Plaid no longer serves history this old, or re-dated the record to
    // before the read: absence there does not mean removal.
    ['months before today', '2026-07-01', false],
    ['a day after the start of the read', '2026-11-12', false],
    ['three days after the start of the read', '2026-11-14', true],
  ])('treats a record left out %s as removed: %s', async (_, date, removed) => {
    today('2026-12-11');
    const api = service();
    answer(trade('act-old', date), trade('act-new', '2026-12-05'));
    await api.investmentTransactions(
      profileId,
      itemId,
      '2026-06-01',
      '2026-12-11',
    );
    answer(trade('act-new', '2026-12-05'));
    // A refresh after months broken starts where the covered span ended.
    const start = date < '2026-11-11' ? '2026-06-01' : '2026-11-11';
    const result = await api.investmentTransactions(
      profileId,
      itemId,
      start,
      '2026-12-11',
    );
    expect(storedTrades()).toEqual(
      removed ? ['act-new'] : ['act-new', 'act-old'],
    );
    expect(result.ingestion).toMatchObject({
      portfolio: { activity: { missing: removed ? 1 : 0 } },
    });
  });

  it('removes nothing on a re-read of old history', async () => {
    today('2026-12-11');
    const api = service();
    answer(trade('act-old', '2026-01-15'));
    await api.investmentTransactions(
      profileId,
      itemId,
      '2026-01-01',
      '2026-01-31',
    );
    answer();
    await api.investmentTransactions(
      profileId,
      itemId,
      '2026-01-01',
      '2026-01-31',
    );
    expect(storedTrades()).toEqual(['act-old']);
  });

  it('reads and covers no dates past today from the manual route', async () => {
    today('2026-12-11');
    answer();
    await service().investmentTransactions(
      profileId,
      itemId,
      '2026-11-01',
      '2099-01-01',
    );
    expect(calls.at(-1)?.body).toMatchObject({ end_date: '2026-12-11' });
    expect(covered()).toEqual([
      expect.objectContaining({ from: '2026-11-01', to: '2026-12-11' }),
    ]);
  });

  it('makes one daily read when two refreshes ask at once', async () => {
    answer();
    const api = service();
    const results = await Promise.all([
      api.refreshActivity(profileId, itemId),
      api.refreshActivity(profileId, itemId),
    ]);
    expect(results.filter(result => result !== null)).toHaveLength(1);
    expect(
      calls.filter(call => call.path === '/investments/transactions/get'),
    ).toHaveLength(1);
  });

  it.each([
    [
      'overlapping reads join into one window',
      ['2026-11-01', '2026-11-30'],
      ['2026-11-20', '2026-12-11'],
      { from: '2026-11-01', to: '2026-12-11' },
    ],
    [
      'touching reads join into one window',
      ['2026-11-01', '2026-11-30'],
      ['2026-12-01', '2026-12-11'],
      { from: '2026-11-01', to: '2026-12-11' },
    ],
    [
      'a read apart from the window replaces it',
      ['2026-01-01', '2026-01-31'],
      ['2026-12-01', '2026-12-11'],
      { from: '2026-12-01', to: '2026-12-11' },
    ],
  ])('records the covered dates: %s', async (_, first, second, window) => {
    const api = service();
    answer();
    await api.investmentTransactions(profileId, itemId, first[0], first[1]);
    await api.investmentTransactions(profileId, itemId, second[0], second[1]);
    expect(covered()).toEqual([expect.objectContaining(window)]);
  });

  it.each([
    ['its total changes between pages', [2, 1]],
    ['a page repeats a record', [2, 2]],
  ])(
    'stores nothing from an activity read whose pages do not add up, when %s',
    async (_, totals) => {
      respond = (_path, body) => {
        const offset = (body.options as { offset: number }).offset;
        return {
          investment_transactions: [
            trade(
              offset === 0 || totals[1] === 2 ? 'act-a' : 'act-c',
              '2026-12-01',
            ),
          ],
          securities: [fund],
          total_investment_transactions: offset === 0 ? totals[0] : totals[1],
        };
      };
      await expect(
        service().investmentTransactions(
          profileId,
          itemId,
          '2026-11-01',
          '2026-12-11',
        ),
      ).rejects.toThrow('plaid-pagination-unstable');
      expect(storedTrades()).toEqual([]);
      expect(covered()).toEqual([]);
    },
  );

  it('leaves the daily read due after a read of other dates', async () => {
    const api = service();
    answer();
    await api.investmentTransactions(
      profileId,
      itemId,
      '2025-01-01',
      '2025-01-31',
    );
    expect(await api.refreshActivity(profileId, itemId)).not.toBeNull();
  });

  it('stores nothing from an activity read that is cancelled', async () => {
    const controller = new AbortController();
    respond = () => {
      controller.abort();
      return {
        investment_transactions: [trade('act-a', '2026-12-01')],
        securities: [fund],
        total_investment_transactions: 1,
      };
    };
    await expect(
      service().investmentTransactions(
        profileId,
        itemId,
        '2026-11-01',
        '2026-12-11',
        controller.signal,
      ),
    ).rejects.toThrow();
    expect(storedTrades()).toEqual([]);
    expect(covered()).toEqual([]);
  });

  it('ingests investment activity after reading it', async () => {
    respond = () => ({
      investment_transactions: [
        {
          investment_transaction_id: 'act-buy',
          account_id: 'brokerage',
          security_id: 'sec-fund',
          date: '2026-12-01',
          name: 'Bought Fixture Index Fund',
          quantity: 2.5,
          amount: 250,
          price: 100,
          fees: null,
          type: 'buy',
          subtype: 'buy',
          iso_currency_code: 'USD',
          unofficial_currency_code: null,
        },
      ],
      securities: [fund],
      total_investment_transactions: 1,
    });
    const result = await service().investmentTransactions(
      profileId,
      itemId,
      '2026-11-01',
      '2026-12-11',
    );
    expect(result.ingestion).toMatchObject({
      status: 'ok',
      portfolio: { activity: { created: 1 } },
    });
    const { financial, id } = portfolio();
    expect(financial.portfolio.activity(id)).toEqual([
      expect.objectContaining({
        type: 'buy',
        amount: { code: 'USD', scale: 2, minor: '-25000' },
      }),
    ]);
  });
});

describe('HTTP authorization', () => {
  function app() {
    const current = {
      config: configuration(),
      client: client(),
      store,
      service: service(),
    };
    return express()
      .use(express.json())
      .use(createPlaidRouter(() => current));
  }
  it('schedules a refresh when Link completes and unschedules it when the Item is removed', async () => {
    applyJobsSchema(db);
    const system = createJobs({
      db,
      definitions: [connectorRefreshJob(() => null)],
    });
    const current = {
      config: configuration(),
      client: client(),
      store,
      service: service(),
    };
    const server = express()
      .use(express.json())
      .use(
        createPlaidRouter(
          () => current,
          () => system,
        ),
      );
    const link = await request(server)
      .post('/link')
      .set('x-actual-token', 'valid-token')
      .expect(200);
    await request(server)
      .post(`/sessions/${link.body.data.sessionId}/complete`)
      .set('x-actual-token', 'valid-token')
      .expect(200);
    const owner = { kind: 'profile', id: profileId } as const;
    const key = `plaid:${itemId}`;
    expect(system.status(owner, 'connectors.refresh', key)).toMatchObject({
      state: 'queued',
      nextRunAt: expect.any(String),
    });

    const [queued] = system.listJobs(owner, { key });
    await request(server)
      .delete(`/items/${itemId}`)
      .set('x-actual-token', 'valid-token')
      .expect(200);
    expect(system.unschedule(`refresh:${key}`, owner)).toBe(false);
    expect(system.getJob(queued.id, owner)?.state).toBe('cancelled');
  });
  describe('finishing a sign-in on the server', () => {
    // On an iPhone the app sleeps while the person is at their bank, so
    // only the server's own check is left to finish the connection.
    function setup() {
      applyJobsSchema(db);
      const current = {
        config: configuration(),
        client: client(),
        store,
        service: service(),
      };
      let system: Jobs | null = null;
      const finish = linkFinishJob({
        service: current.service,
        jobs: () => system,
      });
      system = createJobs({
        db,
        definitions: [connectorRefreshJob(() => null), finish],
      });
      const app = express()
        .use(express.json())
        .use(
          createPlaidRouter(
            () => current,
            () => system,
          ),
        );
      return { system, finish, app };
    }
    const owner = { kind: 'profile', id: profileId } as const;

    it('connects the bank while the app is away', async () => {
      const { system, finish, app } = setup();
      const link = await request(app)
        .post('/link')
        .set('x-actual-token', 'valid-token')
        .expect(200);
      const sessionId: string = link.body.data.sessionId;
      const [queued] = system.listJobs(owner, { type: LINK_FINISH_JOB });
      expect(queued).toMatchObject({ key: sessionId, state: 'queued' });

      await finish.run({
        jobId: queued.id,
        payload: finish.parsePayload({
          sessionId,
          expiresAt: Date.now() + 60_000,
        }),
        owner,
        attempt: 1,
        signal: new AbortController().signal,
      });
      expect(store.list(profileId).map(item => item.id)).toEqual([itemId]);
      expect(
        system.status(owner, 'connectors.refresh', `plaid:${itemId}`),
      ).toMatchObject({ state: 'queued', nextRunAt: expect.any(String) });

      // The app comes back later and is told the same connection.
      const later = await request(app)
        .post(`/sessions/${sessionId}/complete`)
        .set('x-actual-token', 'valid-token')
        .expect(200);
      expect(later.body.data.itemId).toBe(itemId);
    });

    it('stops checking once the app finishes the sign-in', async () => {
      const { system, app } = setup();
      const link = await request(app)
        .post('/link')
        .set('x-actual-token', 'valid-token')
        .expect(200);
      await request(app)
        .post(`/sessions/${link.body.data.sessionId}/complete`)
        .set('x-actual-token', 'valid-token')
        .expect(200);
      expect(
        system.listJobs(owner, { type: LINK_FINISH_JOB }).map(job => job.state),
      ).toEqual(['cancelled']);
    });
  });
  describe('removing an Item whose stored token is unusable', () => {
    function setup() {
      applyJobsSchema(db);
      const system = createJobs({
        db,
        definitions: [connectorRefreshJob(() => null)],
      });
      const current = {
        config: configuration(),
        client: client(),
        store,
        service: service(),
      };
      const server = express()
        .use(express.json())
        .use(
          createPlaidRouter(
            () => current,
            () => system,
          ),
        );
      return { system, server };
    }
    async function connect(server: express.Express) {
      const link = await request(server)
        .post('/link')
        .set('x-actual-token', 'valid-token')
        .expect(200);
      await request(server)
        .post(`/sessions/${link.body.data.sessionId}/complete`)
        .set('x-actual-token', 'valid-token')
        .expect(200);
    }
    const owner = { kind: 'profile', id: profileId } as const;
    const key_ = `plaid:${itemId}`;

    it('removes one whose token opens but is not a token, and stops refreshing it', async () => {
      const { system, server } = setup();
      await connect(server);
      expect(
        system.status(owner, 'connectors.refresh', key_).nextRunAt,
      ).toEqual(expect.any(String));
      // Sealed with this server's key, but not a string.
      db.prepare('UPDATE plaid_items SET token = ? WHERE id = ?').run(
        createVault(key).seal(42, sealContext(profileId, itemId, 'token')),
        itemId,
      );
      calls.length = 0;
      await request(server)
        .delete(`/items/${itemId}`)
        .set('x-actual-token', 'valid-token')
        .expect(200);
      expect(store.list(profileId)).toEqual([]);
      // Without a token there is nothing to revoke at Plaid.
      expect(calls.map(call => call.path)).not.toContain('/item/remove');
      expect(system.unschedule(`refresh:${key_}`, owner)).toBe(false);
    });

    it('keeps one that does not open, which a wrong server key also causes', async () => {
      const { server } = setup();
      await connect(server);
      db.prepare("UPDATE plaid_items SET token = 'damaged' WHERE id = ?").run(
        itemId,
      );
      const result = await request(server)
        .delete(`/items/${itemId}`)
        .set('x-actual-token', 'valid-token')
        .expect(409);
      expect(result.body.reason).toBe('plaid-token-unreadable');
      expect(store.list(profileId)).toHaveLength(1);
    });

    it("refuses another profile's Item", async () => {
      const { server } = setup();
      await connect(server);
      db.prepare('UPDATE plaid_items SET token = ? WHERE id = ?').run(
        createVault(key).seal(42, sealContext(profileId, itemId, 'token')),
        itemId,
      );
      await request(server)
        .delete(`/items/${itemId}`)
        .set('x-actual-token', 'valid-token-user')
        .expect(404);
      expect(store.list(profileId)).toHaveLength(1);
    });
  });
  it('reruns a refresh already running when Link completes again, and cancels it before removing the Item', async () => {
    applyJobsSchema(db);
    const gate = new AbortController();
    const blocked = new Promise(resolve =>
      gate.signal.addEventListener('abort', resolve),
    );
    const release = () => gate.abort();
    let started = 0;
    // A connector that stays in collect until released or aborted.
    const system = createJobs({
      db,
      pollMs: 5,
      definitions: [
        connectorRefreshJob(() => ({
          provider: 'plaid',
          async collect(_id, signal) {
            started++;
            await Promise.race([
              blocked,
              new Promise(resolve => signal.addEventListener('abort', resolve)),
            ]);
            return { collected: [], skipped: [] };
          },
          classify: () => ({
            code: 'TEST',
            action: 'wait',
            retryable: false,
          }),
        })),
      ],
    });
    const current = {
      config: configuration(),
      client: client(),
      store,
      service: service(),
    };
    const server = express()
      .use(express.json())
      .use(
        createPlaidRouter(
          () => current,
          () => system,
        ),
      );
    const owner = { kind: 'profile', id: profileId } as const;
    const key = `plaid:${itemId}`;
    const link = await request(server)
      .post('/link')
      .set('x-actual-token', 'valid-token')
      .expect(200);
    const complete = () =>
      request(server)
        .post(`/sessions/${link.body.data.sessionId}/complete`)
        .set('x-actual-token', 'valid-token')
        .expect(200);
    await complete();
    system.start();
    try {
      await vi.waitFor(() => expect(started).toBe(1));
      const [running] = system.listJobs(owner, { key });
      // Completing Link again (as after re-authorization) must not just join
      // the run that started before it.
      await complete();
      const rerun = () =>
        db
          .prepare<
            unknown[],
            { rerun_requested: number; cancel_requested: number }
          >('SELECT rerun_requested, cancel_requested FROM jobs WHERE id = ?')
          .get(running.id);
      expect(rerun()?.rerun_requested).toBe(1);

      let cancelledBeforeRemove: number | undefined;
      respond = path => {
        if (path === '/item/remove') {
          cancelledBeforeRemove = rerun()?.cancel_requested;
        }
        return defaults(path);
      };
      await request(server)
        .delete(`/items/${itemId}`)
        .set('x-actual-token', 'valid-token')
        .expect(200);
      expect(cancelledBeforeRemove).toBe(1);
      expect(system.unschedule(`refresh:${key}`, owner)).toBe(false);
    } finally {
      release();
      await system.stop({ graceMs: 100 });
    }
  });
  it('reports which products are required, optional and consented', async () => {
    const result = await request(app())
      .get('/status')
      .set('x-actual-token', 'valid-token')
      .expect(200);
    expect(result.body.data).toMatchObject({
      products: ['transactions'],
      optionalProducts: [],
      consentedProducts: ['investments', 'liabilities'],
    });
  });
  it('answers 409 for a product the Item was not linked with, and calls nothing', async () => {
    seed(['transactions']);
    const result = await request(app())
      .post(`/items/${itemId}/snapshot/investments`)
      .set('x-actual-token', 'valid-token')
      .expect(409);
    expect(result.body.reason).toBe('plaid-product-not-initialized');
    expect(calls).toHaveLength(0);
  });
  it('requires a session, and needs no budget', async () => {
    await request(app()).get('/status').expect(401);
    await request(app()).get('/items').expect(401);
    seed();
    const own = await request(app())
      .get('/items')
      .set('x-actual-token', 'valid-token')
      .expect(200);
    expect(own.body.data.map((item: { id: string }) => item.id)).toEqual([
      itemId,
    ]);
    expect(calls).toHaveLength(0);
  });
  it('refuses a profile the user is not a member of, and touches no Item', async () => {
    seed();
    for (const [method, path] of [
      ['get', '/items'],
      ['post', `/items/${itemId}/transactions`],
      ['delete', `/items/${itemId}`],
    ] as const) {
      const result = await request(app())
        [method](path)
        .set('x-actual-token', 'valid-token-user')
        .set('x-actual-profile-id', profileId)
        .expect(403);
      expect(result.body).toEqual({
        status: 'error',
        reason: 'profile-access-denied',
      });
    }
    // Its own profile, named explicitly, works as the default does.
    const own = await request(app())
      .get('/items')
      .set('x-actual-token', 'valid-token-user')
      .set('x-actual-profile-id', secondProfileId)
      .expect(200);
    expect(own.body.data).toEqual([]);
    expect(calls).toHaveLength(0);
    expect(store.token(profileId, itemId)).toBe(accessToken);
  });
  it("does not list or expose another profile's Item", async () => {
    seed();
    const listed = await request(app())
      .get('/items')
      .set('x-actual-token', 'valid-token-user')
      .expect(200);
    expect(listed.body.data).toEqual([]);
    for (const [method, path] of [
      ['get', `/items/${itemId}/records/account`],
      ['post', `/items/${itemId}/transactions`],
      ['delete', `/items/${itemId}`],
    ] as const) {
      const result = await request(app())
        [method](path)
        .set('x-actual-token', 'valid-token-user')
        .expect(404);
      expect(result.body).not.toHaveProperty('token');
      expect(result.headers['cache-control']).toBe('no-store');
    }
    expect(calls).toHaveLength(0);
    expect(store.token(profileId, itemId)).toBe(accessToken);
  });
  it('sanitizes SDK errors that contain secret-bearing request configs', async () => {
    seed();
    respond = () => {
      throw Object.assign(new Error('request contains private-secret'), {
        config: { secret: 'private-secret' },
        response: { data: { error_code: 'ITEM_LOGIN_REQUIRED' } },
      });
    };
    const result = await request(app())
      .post(`/items/${itemId}/accounts`)
      .set('x-actual-token', 'valid-token')
      .set('x-actual-file-id', 'any-budget')
      .expect(502);
    expect(JSON.stringify(result.body)).not.toContain('private-secret');
    expect(result.body.code).toBe('ITEM_LOGIN_REQUIRED');
  });
  it('feeds a transaction sync into the financial module and reports the result', async () => {
    applyFinancialSchema(db);
    seed();
    respond = () => ({
      accounts: [
        {
          ...account,
          type: 'depository',
          subtype: 'checking',
          // A cash balance in whole cents, as the financial module reads it.
          balances: { ...account.balances, current: 12.34 },
        },
      ],
    });
    const accounts = await request(app())
      .post(`/items/${itemId}/accounts`)
      .set('x-actual-token', 'valid-token')
      .set('x-actual-file-id', 'any-budget')
      .expect(200);
    expect(accounts.body.data).toEqual({
      updated: 1,
      ingestion: expect.objectContaining({
        status: 'ok',
        source: { provider: 'plaid', connectionId: itemId },
        accounts: 1,
        created: 0,
        rejected: [],
      }),
    });
    respond = () => ({
      added: [
        {
          transaction_id: 'synced-purchase',
          account_id: 'account-1',
          date: '2026-11-11',
          amount: 42.5,
          name: 'Fixture store',
          iso_currency_code: 'USD',
          unofficial_currency_code: null,
          pending: false,
        },
      ],
      modified: [],
      removed: [],
      has_more: false,
      next_cursor: 'cursor-1',
    });
    const send = () =>
      request(app())
        .post(`/items/${itemId}/transactions`)
        .set('x-actual-token', 'valid-token')
        .expect(200);
    const first = await send();
    expect(first.body.data).toMatchObject({
      updated: 1,
      ingestion: { status: 'ok', accounts: 1, created: 1, rejected: [] },
    });
    const canonical = () =>
      createFinancialStore(db, createVault(key), profileId).transactions();
    expect(canonical()).toMatchObject([
      { externalId: 'synced-purchase', amount: { minor: '-4250' } },
    ]);
    const second = await send();
    expect(second.body.data.ingestion).toMatchObject({
      created: 0,
      updated: 0,
      unchanged: 1,
    });
    expect(canonical()).toHaveLength(1);
  });
  it('still reports a stored sync when financial ingestion cannot run', async () => {
    seed();
    respond = () => ({
      added: [],
      modified: [],
      removed: [],
      has_more: false,
      next_cursor: 'cursor-1',
    });
    // This database has no financial tables, so ingestion fails after the sync.
    const result = await request(app())
      .post(`/items/${itemId}/transactions`)
      .set('x-actual-token', 'valid-token')
      .set('x-actual-file-id', 'any-budget')
      .expect(200);
    expect(result.body.data).toEqual({
      updated: 0,
      removed: 0,
      ingestion: {
        status: 'failed',
        source: { provider: 'plaid', connectionId: itemId },
        reason: 'financial-ingestion-failed',
      },
    });
    expect(store.item(profileId, itemId).cursor).toBe('cursor-1');
  });
});

describe('connection health and refresh routes', () => {
  const owner = { kind: 'profile', id: profileId } as const;
  const key = `plaid:${itemId}`;
  function connector(collect: () => Promise<void>) {
    return connectorRefreshJob(() => ({
      provider: 'plaid',
      async collect() {
        await collect();
        return { collected: [], skipped: [] };
      },
      classify: () => ({
        code: 'ITEM_LOGIN_REQUIRED',
        action: 'reauthorize',
        retryable: false,
      }),
    }));
  }
  function server(system: ReturnType<typeof createJobs> | null) {
    const current = {
      config: configuration(),
      client: client(),
      store,
      service: service(),
    };
    return express()
      .use(express.json())
      .use(
        createPlaidRouter(
          () => current,
          () => system,
        ),
      );
  }
  function seedWithInstitution() {
    store.saveItem(profileId, itemId, accessToken, {
      item_id: itemId,
      institution_id: 'ins_109508',
      institution_name: 'First Platypus Bank',
      consented_products: ['transactions'],
      error: { error_message: 'provider text that must not be returned' },
    });
  }
  async function connections(app: express.Express, token = 'valid-token') {
    const result = await request(app)
      .get('/connections')
      .set('x-actual-token', token)
      .expect(200);
    expect(result.headers['cache-control']).toBe('no-store');
    return result.body.data;
  }

  it('tells a read-only key how fresh a connection is, and nothing else', async () => {
    applyJobsSchema(db);
    seedWithInstitution();
    const system = createJobs({
      db,
      definitions: [connector(async () => undefined)],
    });
    const result = await request(server(system))
      .get('/freshness')
      .set('x-actual-token', 'valid-token')
      .expect(200);
    expect(result.body.data).toEqual([
      {
        provider: 'plaid',
        connectionId: itemId,
        institution: { name: 'First Platypus Bank' },
        health: { state: 'pending', lastSuccessAt: null },
      },
    ]);
  });

  it('lists each connection with its institution and health, from pending to healthy to action needed', async () => {
    applyJobsSchema(db);
    let fail = false;
    const system = createJobs({
      db,
      pollMs: 5,
      definitions: [
        connector(async () => {
          if (fail) throw new Error('login required');
        }),
      ],
    });
    const app = server(system);
    seedWithInstitution();

    expect(await connections(app)).toEqual([
      {
        provider: 'plaid',
        connectionId: itemId,
        institution: { id: 'ins_109508', name: 'First Platypus Bank' },
        refreshEveryMs: REFRESH_EVERY_MS,
        health: {
          state: 'pending',
          action: null,
          code: null,
          message: null,
          lastSuccessAt: null,
          lastFailureAt: null,
          nextRunAt: null,
        },
        history: null,
        investments: null,
      },
    ]);

    const queued = await request(app)
      .post(`/items/${itemId}/refresh`)
      .set('x-actual-token', 'valid-token')
      .expect(200);
    system.start();
    try {
      await system.waitFor(queued.body.data.jobId, owner, { timeoutMs: 2000 });
      const [healthy] = await connections(app);
      expect(healthy.health).toMatchObject({
        state: 'healthy',
        lastSuccessAt: expect.any(String),
      });

      fail = true;
      const again = await request(app)
        .post(`/items/${itemId}/refresh`)
        .set('x-actual-token', 'valid-token')
        .expect(200);
      await system.waitFor(again.body.data.jobId, owner, { timeoutMs: 2000 });
      const [broken] = await connections(app);
      expect(broken.health).toMatchObject({
        state: 'action_needed',
        action: 'reauthorize',
        code: 'ITEM_LOGIN_REQUIRED',
        message: 'Sign in to this connection again.',
        lastSuccessAt: healthy.health.lastSuccessAt,
        lastFailureAt: expect.any(String),
      });
      expect(JSON.stringify(broken)).not.toContain('provider text');
      expect(JSON.stringify(broken)).not.toContain(accessToken);
    } finally {
      await system.stop();
    }
  });

  it('warns that a login expires soon without calling it broken', async () => {
    applyJobsSchema(db);
    const system = createJobs({
      db,
      pollMs: 5,
      definitions: [connector(() => Promise.resolve())],
    });
    const app = server(system);
    seedWithInstitution();
    const queued = await request(app)
      .post(`/items/${itemId}/refresh`)
      .set('x-actual-token', 'valid-token')
      .expect(200);
    system.start();
    try {
      await system.waitFor(queued.body.data.jobId, owner, { timeoutMs: 2000 });
    } finally {
      await system.stop();
    }
    db.prepare("UPDATE plaid_items SET status = 'expiring' WHERE id = ?").run(
      itemId,
    );
    const [connection] = await connections(app);
    expect(connection.health).toMatchObject({
      state: 'healthy',
      action: 'reauthorize_soon',
      lastSuccessAt: expect.any(String),
    });
  });

  it('says when nothing refreshes on its own because background jobs are off', async () => {
    seedWithInstitution();
    const [connection] = await connections(server(null));
    expect(connection.refreshEveryMs).toBeNull();
    applyJobsSchema(db);
    const system = createJobs({ db, definitions: [] });
    const [scheduled] = await connections(server(system));
    expect(scheduled.refreshEveryMs).toBe(REFRESH_EVERY_MS);
  });

  it('shows a sign-in problem the provider reported by webhook', async () => {
    seedWithInstitution();
    db.prepare(
      "UPDATE plaid_items SET status = 'attention_required' WHERE id = ?",
    ).run(itemId);
    const [connection] = await connections(server(null));
    expect(connection.health).toMatchObject({
      state: 'action_needed',
      action: 'reauthorize',
    });
  });

  it('queues one refresh per connection and joins a second request', async () => {
    applyJobsSchema(db);
    const system = createJobs({
      db,
      definitions: [connector(() => Promise.resolve())],
    });
    const app = server(system);
    seedWithInstitution();
    const first = await request(app)
      .post(`/items/${itemId}/refresh`)
      .set('x-actual-token', 'valid-token')
      .expect(200);
    const second = await request(app)
      .post(`/items/${itemId}/refresh`)
      .set('x-actual-token', 'valid-token')
      .expect(200);
    expect(first.body.data).toEqual({
      jobId: expect.any(String),
      joined: false,
    });
    expect(second.body.data).toEqual({
      jobId: first.body.data.jobId,
      joined: true,
    });
    expect(system.listJobs(owner, { key })).toHaveLength(1);
    expect(system.status(owner, 'connectors.refresh', key).state).toBe(
      'queued',
    );
    expect(calls).toHaveLength(0);
  });

  it("neither lists nor refreshes another profile's connection", async () => {
    applyJobsSchema(db);
    const system = createJobs({
      db,
      definitions: [connector(() => Promise.resolve())],
    });
    const app = server(system);
    seedWithInstitution();
    expect(await connections(app, 'valid-token-user')).toEqual([]);
    const denied = await request(app)
      .post(`/items/${itemId}/refresh`)
      .set('x-actual-token', 'valid-token-user')
      .expect(404);
    expect(denied.body).toEqual({
      status: 'error',
      reason: 'plaid-item-not-found',
    });
    expect(system.listJobs(owner, { key })).toEqual([]);
    expect(
      system.listJobs({ kind: 'profile', id: secondProfileId }, { key }),
    ).toEqual([]);
  });

  it.each([
    ['a new connection', undefined],
    ['a reconnection', itemId],
  ])(
    'tells the app the person left Plaid Link without finishing (%s)',
    async (_case, existing) => {
      if (existing) seedWithInstitution();
      respond = path =>
        path === '/link/token/get'
          ? {
              link_sessions: [
                {
                  finished_at: new Date().toISOString(),
                  exit: { status: 'requires_credentials' },
                },
              ],
            }
          : defaults(path);
      const app = server(null);
      const link = await request(app)
        .post('/link')
        .send(existing ? { itemId: existing } : {})
        .set('x-actual-token', 'valid-token')
        .expect(200);
      const result = await request(app)
        .post(`/sessions/${link.body.data.sessionId}/complete`)
        .set('x-actual-token', 'valid-token')
        .expect(409);
      expect(result.body).toEqual({
        status: 'error',
        reason: 'plaid-link-exited',
      });
      expect(calls.map(call => call.path)).not.toContain(
        '/item/public_token/exchange',
      );
    },
  );

  it('keeps waiting while the person is still in Plaid Link', async () => {
    respond = path =>
      path === '/link/token/get' ? { link_sessions: [] } : defaults(path);
    const app = server(null);
    const link = await request(app)
      .post('/link')
      .set('x-actual-token', 'valid-token')
      .expect(200);
    const result = await request(app)
      .post(`/sessions/${link.body.data.sessionId}/complete`)
      .set('x-actual-token', 'valid-token')
      .expect(409);
    expect(result.body.reason).toBe('plaid-link-pending');
  });

  it.each([
    ['in three days', 3, 'reauthorize_soon'],
    ['already past', -1, 'reauthorize'],
    ['in a month', 30, null],
  ])(
    'reads the consent expiry Plaid reported (%s) without a webhook',
    async (_case, days, action) => {
      store.saveItem(profileId, itemId, accessToken, {
        item_id: itemId,
        institution_name: 'First Platypus Bank',
        consent_expiration_time: new Date(
          Date.now() + days * 86_400_000,
        ).toISOString(),
      });
      const [connection] = await connections(server(null));
      expect(connection.health.action).toBe(action);
    },
  );

  it('lists connections in the order they were connected', async () => {
    for (const [id, name, at] of [
      ['item-late', 'Zeta Bank', '2026-12-02T00:00:00Z'],
      ['item-early', 'Alpha Bank', '2026-12-01T00:00:00Z'],
    ]) {
      store.saveItem(profileId, id, accessToken, {
        item_id: id,
        institution_name: name,
      });
      db.prepare('UPDATE plaid_items SET created_at = ? WHERE id = ?').run(
        at,
        id,
      );
    }
    const list = await connections(server(null));
    expect(list.map((c: { connectionId: string }) => c.connectionId)).toEqual([
      'item-early',
      'item-late',
    ]);
  });

  it.each(['ITEM_NOT_FOUND', 'INVALID_ACCESS_TOKEN'])(
    'asks for a new connection when the old one cannot be repaired (%s)',
    async code => {
      seedWithInstitution();
      respond = path => {
        if (path === '/link/token/create') {
          throw Object.assign(new Error('dead token'), {
            response: { data: { error_code: code } },
          });
        }
        return defaults(path);
      };
      const result = await request(server(null))
        .post('/link')
        .send({ itemId })
        .set('x-actual-token', 'valid-token')
        .expect(409);
      expect(result.body).toEqual({
        status: 'error',
        reason: 'plaid-item-needs-new-link',
      });
      expect(
        db.prepare('SELECT COUNT(*) AS n FROM plaid_link_sessions').get(),
      ).toEqual({ n: 0 });
    },
  );

  it('disconnects a connection Plaid no longer knows', async () => {
    seedWithInstitution();
    respond = path => {
      if (path === '/item/remove') {
        throw Object.assign(new Error('gone'), {
          response: { data: { error_code: 'ITEM_NOT_FOUND' } },
        });
      }
      return defaults(path);
    };
    await request(server(null))
      .delete(`/items/${itemId}`)
      .set('x-actual-token', 'valid-token')
      .expect(200);
    expect(store.list(profileId)).toEqual([]);
  });

  it('keeps a connection when Plaid fails to remove it for another reason', async () => {
    seedWithInstitution();
    respond = path => {
      if (path === '/item/remove') {
        throw Object.assign(new Error('down'), {
          response: { data: { error_code: 'INTERNAL_SERVER_ERROR' } },
        });
      }
      return defaults(path);
    };
    await request(server(null))
      .delete(`/items/${itemId}`)
      .set('x-actual-token', 'valid-token')
      .expect(502);
    expect(store.list(profileId)).toHaveLength(1);
  });

  it('refuses a refresh when background jobs are not running', async () => {
    seedWithInstitution();
    const result = await request(server(null))
      .post(`/items/${itemId}/refresh`)
      .set('x-actual-token', 'valid-token')
      .expect(503);
    expect(result.body).toEqual({
      status: 'error',
      reason: 'jobs-not-running',
    });
  });
});

describe('investment history load', () => {
  function plaidError(code: string, status: number, type: string) {
    return Object.assign(new Error(code), {
      response: {
        status,
        data: { error_type: type, error_code: code, error_message: 'x' },
      },
    });
  }
  const owner = { kind: 'profile', id: profileId } as const;
  const config = configuration();
  const reads = () =>
    calls
      .filter(call => call.path === '/investments/transactions/get')
      .map(call => [call.body.start_date, call.body.end_date]);
  // Plaid answers each read with one trade on its first day.
  function answerReads(fail?: (start: string) => Error | null) {
    respond = (path, body) => {
      if (path !== '/investments/transactions/get') return defaults(path);
      const start = String(body.start_date);
      const error = fail?.(start);
      if (error) throw error;
      return {
        investment_transactions: [
          {
            investment_transaction_id: `act-${start}`,
            account_id: 'brokerage',
            security_id: null,
            date: start,
            name: 'Fixture trade',
            quantity: 0,
            amount: 1,
            price: 0,
            fees: null,
            type: 'cash',
            subtype: 'deposit',
            iso_currency_code: 'USD',
            unofficial_currency_code: null,
          },
        ],
        securities: [],
        total_investment_transactions: 1,
      };
    };
  }
  function covered() {
    return store.entries(profileId, itemId, 'activity_window')[0]?.value as
      | { from: string; to: string; readAt: string }
      | undefined;
  }
  function system({ maxAttempts }: { maxAttempts?: number } = {}) {
    applyJobsSchema(db);
    const api = service(config);
    const backfill = activityBackfillJob({ service: api, config });
    return {
      api,
      jobs: createJobs({
        db,
        pollMs: 5,
        definitions: [
          maxAttempts
            ? { ...backfill, maxAttempts, backoff: { baseMs: 0, maxMs: 0 } }
            : backfill,
          // A refresh that always succeeds, standing in for the bank.
          connectorRefreshJob(() => ({
            provider: 'plaid',
            collect: async () => ({ collected: [], skipped: [] }),
            classify: () => ({
              code: 'TEST',
              action: 'wait',
              retryable: false,
            }),
          })),
        ],
      }),
    };
  }
  async function health(server: express.Express) {
    const result = await request(server)
      .get('/connections')
      .set('x-actual-token', 'valid-token')
      .expect(200);
    return result.body.data.map(
      (connection: { health: { state: string; action: string | null } }) => ({
        state: connection.health.state,
        action: connection.health.action,
      }),
    );
  }
  function app(jobs: ReturnType<typeof createJobs>, api: PlaidService) {
    return express()
      .use(express.json())
      .use(
        createPlaidRouter(
          () => ({ config, client: client(), store, service: api }),
          () => jobs,
        ),
      );
  }
  async function history(server: express.Express, token = 'valid-token') {
    const result = await request(server)
      .get('/connections')
      .set('x-actual-token', token)
      .expect(200);
    return result.body.data.map(
      (connection: { history: unknown }) => connection.history,
    );
  }
  beforeEach(() => {
    // Only the date: the job system's timers stay real. Noon, so no run
    // crosses midnight.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-11T12:00:00Z'));
    applyFinancialSchema(db);
    seed();
  });
  afterEach(() => vi.useRealTimers());

  it('commits no chunk once the load is cancelled, and reads no further', async () => {
    const controller = new AbortController();
    answerReads(() => {
      controller.abort();
      return null;
    });
    const definition = activityBackfillJob({
      service: service(config),
      config,
    });
    await expect(
      definition.run({
        jobId: 'job-1',
        payload: { itemId },
        owner,
        attempt: 1,
        signal: controller.signal,
      }),
    ).rejects.toThrow();
    expect(reads()).toHaveLength(1);
  });

  it('loads two years of activity a chunk at a time, newest first, and shows it complete', async () => {
    answerReads();
    const { api, jobs } = system();
    const server = app(jobs, api);
    const target = historyTarget(new Date());
    expect(await history(server)).toEqual([
      { from: null, to: null, target, state: 'incomplete', reason: null },
    ]);

    const queued = await request(server)
      .post(`/items/${itemId}/history`)
      .set('x-actual-token', 'valid-token')
      .expect(200);
    expect(await history(server)).toEqual([
      { from: null, to: null, target, state: 'loading', reason: null },
    ]);
    jobs.start();
    try {
      const done = await jobs.waitFor(queued.body.data.jobId, owner, {
        timeoutMs: 5000,
      });
      expect(done.job?.state).toBe('succeeded');
    } finally {
      await jobs.stop();
    }

    const ranges = reads();
    // Contiguous, newest first, from today back to the target.
    expect(ranges[0][1]).toBe(new Date().toISOString().slice(0, 10));
    expect(ranges.at(-1)?.[0]).toBe(target);
    for (let i = 1; i < ranges.length; i++) {
      const dayAfter = new Date(Date.parse(String(ranges[i][1])) + 86_400_000)
        .toISOString()
        .slice(0, 10);
      expect(dayAfter).toBe(ranges[i - 1][0]);
    }
    expect(ranges.length).toBeGreaterThan(1);
    expect(covered()).toMatchObject({ from: target });
    expect(
      store
        .entries(profileId, itemId, 'investment_transaction')
        .map(entry => entry.id),
    ).toHaveLength(ranges.length);
    expect(await history(server)).toEqual([
      {
        from: target,
        to: '2026-12-11',
        target,
        state: 'complete',
        reason: null,
      },
    ]);
    // A history load is not the daily read.
    expect(await api.refreshActivity(profileId, itemId)).not.toBeNull();
  });

  it('keeps the chunks it read when Plaid is not ready, retries, and resumes where it stopped', async () => {
    let ready = false;
    let served = 0;
    answerReads(() =>
      !ready && served++ >= 1
        ? plaidError('PRODUCT_NOT_READY', 400, 'ITEM_ERROR')
        : null,
    );
    const definition = activityBackfillJob({
      service: service(config),
      config,
    });
    const context = {
      jobId: 'job-1',
      payload: definition.parsePayload({ itemId }),
      owner,
      attempt: 1,
      signal: new AbortController().signal,
    };
    const error = await definition.run(context).catch(e => e);
    expect(error).toBeInstanceOf(RetryableJobError);
    expect(error.code).toBe('PRODUCT_NOT_READY');
    const [first] = reads();
    expect(covered()).toMatchObject({ from: first[0] });

    ready = true;
    calls.length = 0;
    await definition.run({ ...context, attempt: 2 });
    const [resumed] = reads();
    expect(resumed[1]).toBe(
      new Date(Date.parse(String(first[0])) - 86_400_000)
        .toISOString()
        .slice(0, 10),
    );
    expect(covered()).toMatchObject({ from: historyTarget(new Date()) });
  });

  it('shows a load that gave up as failed, and lets it start again', async () => {
    answerReads(() => plaidError('ITEM_LOGIN_REQUIRED', 400, 'ITEM_ERROR'));
    const { api, jobs } = system();
    const server = app(jobs, api);
    const queued = await request(server)
      .post(`/items/${itemId}/history`)
      .set('x-actual-token', 'valid-token')
      .expect(200);
    jobs.start();
    try {
      await jobs.waitFor(queued.body.data.jobId, owner, { timeoutMs: 5000 });
      expect(await history(server)).toEqual([
        {
          from: null,
          to: null,
          target: historyTarget(new Date()),
          state: 'failed',
          // Only the action, never the provider's own text.
          reason: 'reauthorize',
        },
      ]);
      // The load found the expired login first: the row asks for it.
      expect(await health(server)).toEqual([
        { state: 'action_needed', action: 'reauthorize' },
      ]);
      // A refresh that works after it shows the login is fine again, so the
      // sign-in advice goes, and the load can start again.
      const refresh = enqueueRefresh(jobs, profileId, {
        provider: 'plaid',
        connectionId: itemId,
      });
      await jobs.waitFor(refresh.jobId, owner, { timeoutMs: 5000 });
      expect(await health(server)).toEqual([
        { state: 'healthy', action: null },
      ]);
      expect(await history(server)).toEqual([
        expect.objectContaining({ state: 'failed', reason: null }),
      ]);
      const again = await request(server)
        .post(`/items/${itemId}/history`)
        .set('x-actual-token', 'valid-token')
        .expect(200);
      expect(again.body.data.joined).toBe(false);
    } finally {
      await jobs.stop();
    }
  });

  it('says to try again later when Plaid kept failing until the load gave up', async () => {
    answerReads(() => plaidError('PRODUCT_NOT_READY', 400, 'ITEM_ERROR'));
    const { api, jobs } = system({ maxAttempts: 2 });
    const server = app(jobs, api);
    const queued = await request(server)
      .post(`/items/${itemId}/history`)
      .set('x-actual-token', 'valid-token')
      .expect(200);
    jobs.start();
    try {
      await jobs.waitFor(queued.body.data.jobId, owner, { timeoutMs: 5000 });
      expect(await history(server)).toEqual([
        expect.objectContaining({ state: 'failed', reason: 'wait' }),
      ]);
      // Waiting is not a sign-in problem: the row stays as it was.
      expect(await health(server)).toEqual([
        { state: 'pending', action: null },
      ]);
    } finally {
      await jobs.stop();
    }
  });

  it('offers no history for a connection without investments, and refuses to load one', async () => {
    db.prepare('DELETE FROM plaid_items').run();
    seed(['transactions']);
    const { api, jobs } = system();
    const server = app(jobs, api);
    expect(await history(server)).toEqual([null]);
    const refused = await request(server)
      .post(`/items/${itemId}/history`)
      .set('x-actual-token', 'valid-token')
      .expect(409);
    expect(refused.body.reason).toBe('plaid-product-not-initialized');
    expect(jobs.listJobs(owner)).toEqual([]);
  });

  it("neither shows nor loads another profile's history", async () => {
    const { api, jobs } = system();
    const server = app(jobs, api);
    expect(await history(server, 'valid-token-user')).toEqual([]);
    await request(server)
      .post(`/items/${itemId}/history`)
      .set('x-actual-token', 'valid-token-user')
      .expect(404);
    expect(jobs.listJobs(owner)).toEqual([]);
    expect(jobs.listJobs({ kind: 'profile', id: secondProfileId })).toEqual([]);
  });

  it('cancels a queued load when the connection is removed', async () => {
    const { api, jobs } = system();
    const server = app(jobs, api);
    const queued = await request(server)
      .post(`/items/${itemId}/history`)
      .set('x-actual-token', 'valid-token')
      .expect(200);
    await request(server)
      .delete(`/items/${itemId}`)
      .set('x-actual-token', 'valid-token')
      .expect(200);
    expect(jobs.getJob(queued.body.data.jobId, owner)?.state).toBe('cancelled');
  });
});

describe('the history line of a connection', () => {
  const reach = { from: null, to: null, target: '2024-12-11' };
  it.each([
    ['failed', 'reauthorize', 'reauthorize'],
    // Anything outside the connector's actions never reaches the screen.
    ['failed', 'ITEM_LOGIN_REQUIRED', null],
    // Stopped for a reason of our own (a bad payload, a removed owner).
    ['failed', null, null],
    // Retries ran out: the provider kept failing, so try again later.
    ['dead', null, 'wait'],
    ['dead', 'ITEM_LOGIN_REQUIRED', 'wait'],
  ] as const)(
    'gives a %s load with action %s the reason %s',
    (state, reason, shown) => {
      expect(historyView(reach, { state, reason })).toEqual({
        ...reach,
        state: 'failed',
        reason: shown,
      });
    },
  );

  it('gives no reason to a load that is running or already reached its target', () => {
    expect(
      historyView(reach, { state: 'running', reason: 'wait' })?.reason,
    ).toBeNull();
    expect(
      historyView(
        { ...reach, from: reach.target, to: '2026-12-11' },
        { state: 'failed', reason: 'wait' },
      )?.reason,
    ).toBeNull();
  });
});

describe('adding investments to a connection', () => {
  const owner = { kind: 'profile', id: profileId } as const;
  const config = configuration();
  function plaidError(code: string) {
    return Object.assign(new Error(code), {
      response: {
        status: 400,
        data: {
          error_type: 'ITEM_ERROR',
          error_code: code,
          error_message: 'x',
        },
      },
    });
  }
  const brokerage = { ...account, account_id: 'brokerage' };
  // Plaid after the first holdings call: the Item now lists Investments.
  let added = false;
  function plaid(
    failure?: string,
    itemGetFails = false,
    // Plaid adds the product, then the call still fails (a timeout after
    // the answer, PRODUCT_NOT_READY on a just-added Item).
    failsAfterAdding?: string,
  ) {
    respond = path => {
      if (path === '/investments/holdings/get') {
        if (failure) throw plaidError(failure);
        added = true;
        if (failsAfterAdding) throw plaidError(failsAfterAdding);
        return { accounts: [brokerage], holdings: [], securities: [] };
      }
      if (path === '/item/get') {
        if (itemGetFails) throw plaidError('INTERNAL_SERVER_ERROR');
        return {
          item: {
            item_id: itemId,
            institution_id: 'ins_109508',
            institution_name: 'First Platypus Bank',
            products: added
              ? ['investments', 'transactions']
              : ['transactions'],
            consented_products: ['transactions', 'investments'],
          },
        };
      }
      return defaults(path);
    };
  }
  function setup(products = ['transactions']) {
    applyJobsSchema(db);
    applyFinancialSchema(db);
    seed(products);
    // The Item's accounts include an investment account.
    store.apply(profileId, itemId, store.item(profileId, itemId).revision, [
      JSON.parse(
        JSON.stringify({
          kind: 'account',
          id: 'brokerage',
          accountId: 'brokerage',
          data: brokerage,
        }),
      ),
    ]);
    const api = service(config);
    const jobs = createJobs({
      db,
      definitions: [connectorRefreshJob(() => null)],
    });
    const server = express()
      .use(express.json())
      .use(
        createPlaidRouter(
          () => ({ config, client: client(), store, service: api }),
          () => jobs,
        ),
      );
    return { api, jobs, server };
  }
  async function investments(server: express.Express, token = 'valid-token') {
    const result = await request(server)
      .get('/connections')
      .set('x-actual-token', token)
      .expect(200);
    return result.body.data.map(
      (connection: { investments: unknown }) => connection.investments,
    );
  }
  beforeEach(() => {
    added = false;
  });

  it('adds investments with one holdings read, then collects them like any product', async () => {
    plaid();
    const { api, jobs, server } = setup();
    expect(await investments(server)).toEqual(['can_add']);
    const result = await request(server)
      .post(`/items/${itemId}/investments`)
      .set('x-actual-token', 'valid-token')
      .expect(200);
    expect(result.body.data).toEqual({ status: 'added', holdings: 'stored' });
    expect(
      calls.filter(call => call.path === '/investments/holdings/get'),
    ).toHaveLength(1);
    // The guards now accept the Item, and the holdings read was stored.
    expect(api.activityHistory(profileId, itemId)).not.toBeNull();
    expect(
      store.records(profileId, itemId, 'investment_account', 100, 0),
    ).toEqual([expect.objectContaining({ account_id: 'brokerage' })]);
    expect(await investments(server)).toEqual(['collected']);
    // A refresh is queued to read the rest.
    expect(
      jobs
        .listJobs(owner, { type: 'connectors.refresh' })
        .map(job => job.state),
    ).toEqual(['queued']);
  });

  it('keeps the warning Plaid sent about the connection', async () => {
    plaid();
    const { server } = setup();
    db.prepare("UPDATE plaid_items SET status='expiring'").run();
    await request(server)
      .post(`/items/${itemId}/investments`)
      .set('x-actual-token', 'valid-token')
      .expect(200);
    expect(store.item(profileId, itemId).status).toBe('expiring');
  });

  it('collects investments after a successful holdings read, even when the Item cannot be read again', async () => {
    plaid(undefined, true);
    const { api, server } = setup();
    await request(server)
      .post(`/items/${itemId}/investments`)
      .set('x-actual-token', 'valid-token')
      .expect(200);
    expect(api.activityHistory(profileId, itemId)).not.toBeNull();
    expect(await investments(server)).toEqual(['collected']);
  });

  it('records investments Plaid added even when the holdings read then fails', async () => {
    plaid(undefined, false, 'PRODUCT_NOT_READY');
    const { api, jobs, server } = setup();
    const result = await request(server)
      .post(`/items/${itemId}/investments`)
      .set('x-actual-token', 'valid-token')
      .expect(200);
    expect(result.body.data).toEqual({ status: 'added', holdings: 'pending' });
    expect(api.activityHistory(profileId, itemId)).not.toBeNull();
    expect(await investments(server)).toEqual(['collected']);
    expect(
      jobs
        .listJobs(owner, { type: 'connectors.refresh' })
        .map(job => job.state),
    ).toEqual(['queued']);
  });

  it('fails, recording nothing, when the holdings read fails and Plaid did not add the product', async () => {
    plaid('PRODUCT_NOT_READY');
    const { api, jobs, server } = setup();
    await request(server)
      .post(`/items/${itemId}/investments`)
      .set('x-actual-token', 'valid-token')
      .expect(res => expect(res.status).toBeGreaterThanOrEqual(400));
    expect(api.activityHistory(profileId, itemId)).toBeNull();
    expect(await investments(server)).toEqual(['can_add']);
    expect(jobs.listJobs(owner)).toEqual([]);
  });

  it('reads holdings once when two adds for the same connection overlap', async () => {
    plaid();
    const { api } = setup();
    // Both start before either holds the Item's lock, as two tabs
    // resuming the same consent would.
    expect(
      await Promise.all([
        api.addInvestments(profileId, itemId),
        api.addInvestments(profileId, itemId),
      ]),
    ).toEqual([
      { status: 'added', holdings: 'stored' },
      { status: 'added', holdings: 'stored' },
    ]);
    expect(
      calls.filter(call => call.path === '/investments/holdings/get'),
    ).toHaveLength(1);
  });

  it('reads nothing from Plaid when the connection already collects investments', async () => {
    plaid();
    const { server } = setup(['transactions', 'investments']);
    await request(server)
      .post(`/items/${itemId}/investments`)
      .set('x-actual-token', 'valid-token')
      .expect(200);
    expect(calls).toEqual([]);
  });

  it.each([
    ['ADDITIONAL_CONSENT_REQUIRED', 'plaid-consent-required'],
    ['NO_INVESTMENT_ACCOUNTS', 'plaid-product-not-supported'],
    ['PRODUCTS_NOT_SUPPORTED', 'plaid-product-not-supported'],
  ])('answers %s with %s and changes nothing', async (code, reason) => {
    plaid(code);
    const { api, jobs, server } = setup();
    const refused = await request(server)
      .post(`/items/${itemId}/investments`)
      .set('x-actual-token', 'valid-token')
      .expect(409);
    expect(refused.body.reason).toBe(reason);
    expect(api.activityHistory(profileId, itemId)).toBeNull();
    expect(
      store.records(profileId, itemId, 'investment_account', 100, 0),
    ).toEqual([]);
    expect(jobs.listJobs(owner)).toEqual([]);
  });

  it('offers nothing to add when the connection already collects investments or has no investment account', async () => {
    plaid();
    const { server } = setup(['transactions', 'investments']);
    expect(await investments(server)).toEqual(['collected']);
    store.apply(
      profileId,
      itemId,
      store.item(profileId, itemId).revision,
      [],
      [{ kind: 'account', id: 'brokerage' }],
    );
    db.prepare('DELETE FROM plaid_items').run();
    seed(['transactions']);
    // Only a checking account: nothing to add.
    store.apply(profileId, itemId, store.item(profileId, itemId).revision, [
      JSON.parse(
        JSON.stringify({
          kind: 'account',
          id: 'checking',
          accountId: 'checking',
          data: {
            ...account,
            account_id: 'checking',
            type: 'depository',
            subtype: 'checking',
          },
        }),
      ),
    ]);
    expect(await investments(server)).toEqual([null]);
  });

  it("neither shows nor adds investments for another profile's connection", async () => {
    plaid();
    const { api, server } = setup();
    expect(await investments(server, 'valid-token-user')).toEqual([]);
    await request(server)
      .post(`/items/${itemId}/investments`)
      .set('x-actual-token', 'valid-token-user')
      .expect(404);
    expect(calls).toEqual([]);
    expect(api.activityHistory(profileId, itemId)).toBeNull();
  });
});
