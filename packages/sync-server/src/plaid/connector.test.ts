import { randomBytes } from 'node:crypto';

import Database from 'better-sqlite3';
import { Configuration, PlaidApi } from 'plaid/legacy';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { dropPortfolioTables } from '#financial/portfolio/schema';
import { applyFinancialSchema } from '#financial/schema';
import { createFinancialStore } from '#financial/store';
import { addPerson, createOwnerTables } from '#profiles/testing';

import { readPlaidConfig } from './config';
import { createPlaidConnector } from './connector';
import { applyPlaidSchema } from './schema';
import { createPlaidService } from './service';
import { createPlaidIngestion } from './source';
import { createPlaidStore } from './store';
import { createVault } from './vault';

const key = randomBytes(32);
const profileId = 'profile-a';
const otherProfileId = 'profile-b';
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
let signals: (AbortSignal | undefined)[];
let bodies: Record<string, unknown>[];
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

function connector(
  scope = profileId,
  env: Record<string, string> = {},
  readKey = key,
  // Runs after a Plaid call settles, past axios's own cancellation checks,
  // to reach the service's checks just before it commits.
  afterCall?: (method: string) => void,
) {
  const config = readPlaidConfig({
    PLAID_ENABLED: 'true',
    PLAID_CLIENT_ID: 'test-id',
    PLAID_SECRET: 'test-secret',
    PLAID_ENCRYPTION_KEY: readKey.toString('base64'),
    PLAID_OPTIONAL_PRODUCTS: 'investments,liabilities',
    ...env,
  });
  if (!config) throw new Error('Test Plaid config required');
  const client = new PlaidApi(
    new Configuration({
      basePath: 'https://sandbox.plaid.com',
      baseOptions: {
        adapter: async (request: {
          url?: string;
          baseURL?: string;
          data?: string;
          signal?: AbortSignal;
        }) => {
          const path = new URL(request.url ?? '', request.baseURL).pathname;
          paths.push(path);
          signals.push(request.signal);
          bodies.push(JSON.parse(request.data ?? '{}'));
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
  const store = createPlaidStore(db, readKey, 'sandbox');
  const wrapped = new Proxy(client, {
    get(target, method, receiver) {
      const value: unknown = Reflect.get(target, method, receiver);
      if (!afterCall || typeof value !== 'function') return value;
      return async (...args: unknown[]) => {
        try {
          return await value.apply(target, args);
        } finally {
          afterCall(String(method));
        }
      };
    },
  });
  const service = createPlaidService(
    wrapped,
    store,
    config,
    createPlaidIngestion(db, readKey, store),
  );
  return {
    plaid: createPlaidConnector({ service, config, scope }),
    service,
    store,
  };
}

function seed(products: string[], scope = profileId, id = itemId) {
  createPlaidStore(db, key, 'sandbox').saveItem(scope, id, 'access-fixture', {
    item_id: id,
    products,
    billed_products: products,
  });
}

function transactions() {
  return createFinancialStore(db, createVault(key), profileId).transactions();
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
  if (path === '/investments/transactions/get') {
    return {
      investment_transactions: [],
      securities: [],
      total_investment_transactions: 0,
    };
  }
  throw new Error(`Unexpected test endpoint ${path}`);
}

beforeEach(() => {
  db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  createOwnerTables(db);
  addPerson(db, 'user-a', profileId);
  addPerson(db, 'user-b', otherProfileId);
  applyPlaidSchema(db);
  paths = [];
  signals = [];
  bodies = [];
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
        { product: 'investment_activity', updated: 0 },
      ],
      skipped: [],
    });
    expect(paths).toEqual([
      '/accounts/get',
      '/investments/holdings/get',
      '/investments/transactions/get',
    ]);
  });

  it.each([
    ['a brokerage Link (Investments required)', ['investments'], true],
    ['a default Link (Investments only consented)', ['transactions'], false],
  ])(
    'with the default products, calls holdings for %s only when the Item has Investments',
    async (_case, products, callsHoldings) => {
      applyFinancialSchema(db);
      seed(products);
      // The server's defaults: nothing optional, Investments consented.
      const { plaid } = connector(profileId, { PLAID_OPTIONAL_PRODUCTS: '' });
      await plaid.collect(itemId, signal);
      expect(paths.includes('/investments/holdings/get')).toBe(callsHoldings);
    },
  );

  describe('a default Link with an investment account', () => {
    const brokerage = {
      ...checking,
      account_id: 'account-2',
      name: 'Fixture brokerage',
      type: 'investment',
      subtype: 'brokerage',
    };
    function seedConsented(consented: string[]) {
      createPlaidStore(db, key, 'sandbox').saveItem(
        profileId,
        itemId,
        'access-fixture',
        {
          item_id: itemId,
          products: ['transactions'],
          billed_products: ['transactions'],
          consented_products: consented,
        },
      );
    }
    beforeEach(() => {
      applyFinancialSchema(db);
      respond = path => {
        if (path === '/accounts/get') {
          return { accounts: [checking, brokerage] };
        }
        // Plaid adds Investments to the Item on the first holdings call.
        if (path === '/item/get') {
          return {
            item: {
              item_id: itemId,
              products: ['transactions', 'investments'],
              billed_products: ['transactions', 'investments'],
              consented_products: ['investments'],
            },
          };
        }
        return defaults(path);
      };
    });

    it('adds the Investments the person allowed, and collects them in the same run', async () => {
      seedConsented(['investments']);
      const { plaid, service } = connector(profileId, {
        PLAID_OPTIONAL_PRODUCTS: '',
      });
      expect(await plaid.collect(itemId, signal)).toMatchObject({
        collected: expect.arrayContaining([
          { product: 'investments', updated: 0 },
          { product: 'investment_activity', updated: 0 },
        ]),
        skipped: [],
      });
      expect(paths).toContain('/investments/holdings/get');
      expect(service.investmentsState(profileId, itemId)).toBe('collected');
    });

    it('leaves Investments the person did not allow to the Add investments button', async () => {
      seedConsented([]);
      const { plaid, service } = connector(profileId, {
        PLAID_OPTIONAL_PRODUCTS: '',
      });
      await plaid.collect(itemId, signal);
      expect(paths).not.toContain('/investments/holdings/get');
      expect(service.investmentsState(profileId, itemId)).toBe('can_add');
    });

    it('still collects the rest when Plaid refuses the first holdings read', async () => {
      seedConsented(['investments']);
      const refusal = plaidError('ADDITIONAL_CONSENT_REQUIRED');
      const answer = respond;
      respond = path => {
        if (path === '/investments/holdings/get') throw refusal;
        if (path === '/item/get') {
          return { item: { item_id: itemId, products: ['transactions'] } };
        }
        return answer(path);
      };
      const { plaid, service } = connector(profileId, {
        PLAID_OPTIONAL_PRODUCTS: '',
      });
      expect(await plaid.collect(itemId, signal)).toMatchObject({
        collected: [
          { product: 'accounts', updated: 2 },
          { product: 'transactions', updated: 1 },
        ],
        skipped: [{ product: 'investments', reason: 'failed' }],
      });
      expect(service.investmentsState(profileId, itemId)).toBe('can_add');
    });
  });

  it('skips a product the server does not have configured', async () => {
    applyFinancialSchema(db);
    seed(['transactions', 'liabilities']);
    const { plaid } = connector(profileId, {
      PLAID_OPTIONAL_PRODUCTS: '',
      PLAID_CONSENTED_PRODUCTS: '',
    });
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
    expect(store.item(profileId, itemId).cursor).toBe('cursor-1');

    applyFinancialSchema(db);
    respond = path =>
      path === '/transactions/sync'
        ? { ...syncPage, added: [], next_cursor: 'cursor-2' }
        : defaults(path);
    await plaid.collect(itemId, signal);
    // The transaction came from the first run's stored records.
    expect(transactions()).toMatchObject([{ externalId: 'tx-1' }]);
  });

  it('treats a failed ingestion after the holdings read as a failure', async () => {
    applyFinancialSchema(db);
    seed(['investments']);
    respond = path =>
      path === '/investments/holdings/get'
        ? {
            accounts: [],
            holdings: [],
            securities: [
              {
                security_id: 'sec-fund',
                name: 'Fixture fund',
                ticker_symbol: null,
                figi: null,
                type: 'etf',
                is_cash_equivalent: false,
                close_price: null,
                close_price_as_of: null,
                iso_currency_code: 'USD',
                unofficial_currency_code: null,
              },
            ],
          }
        : defaults(path);
    // The accounts step ingests; the portfolio tables are gone by the time
    // the holdings read ingests its security.
    const { plaid } = connector(profileId, {}, key, method => {
      if (method === 'investmentsHoldingsGet') dropPortfolioTables(db);
    });
    const error = await plaid.collect(itemId, signal).catch(e => e);
    expect(plaid.classify(error)).toEqual({
      code: 'INGESTION_FAILED',
      action: 'wait',
      retryable: true,
    });
    expect(paths).toContain('/investments/holdings/get');
  });

  it('treats a failed ingestion after clearing holdings as a failure', async () => {
    applyFinancialSchema(db);
    seed(['investments']);
    respond = path => {
      if (path === '/investments/holdings/get') {
        throw plaidError('NO_INVESTMENT_ACCOUNTS');
      }
      if (path === '/accounts/get') {
        return { accounts: [{ ...checking, type: 'investment' }] };
      }
      return defaults(path);
    };
    // An earlier holdings read covered the account, so the clear sends it
    // as an empty snapshot.
    const plaidStore = createPlaidStore(db, key, 'sandbox');
    plaidStore.apply(
      profileId,
      itemId,
      plaidStore.item(profileId, itemId).revision,
      [
        {
          kind: 'investment_account',
          id: 'account-1',
          accountId: 'account-1',
          data: JSON.parse(JSON.stringify({ ...checking, type: 'investment' })),
        },
      ],
    );
    // The accounts step ingests; the tables are gone when the clear ingests.
    const { plaid } = connector(profileId, {}, key, method => {
      if (method === 'investmentsHoldingsGet') dropPortfolioTables(db);
    });
    const error = await plaid.collect(itemId, signal).catch(e => e);
    expect(plaid.classify(error)).toMatchObject({ code: 'INGESTION_FAILED' });
  });

  describe('investment activity', () => {
    afterEach(() => vi.useRealTimers());
    function at(time: string) {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(time));
    }
    function activityReads() {
      return bodies
        .filter((_, index) => paths[index] === '/investments/transactions/get')
        .map(body => [body.start_date, body.end_date]);
    }

    it('re-reads a trailing window at most once a day, overlapping what it read', async () => {
      applyFinancialSchema(db);
      seed(['investments']);
      const { plaid } = connector();
      at('2026-12-11T12:00:00Z');
      await plaid.collect(itemId, signal);
      // Six hours later: read recently enough.
      at('2026-12-11T18:00:00Z');
      await plaid.collect(itemId, signal);
      at('2026-12-12T09:00:00Z');
      await plaid.collect(itemId, signal);
      // Fifty days without a refresh: the read starts where the last ended.
      at('2027-01-31T09:00:00Z');
      await plaid.collect(itemId, signal);
      // Past Plaid's two years of history: the read starts there.
      at('2029-02-01T09:00:00Z');
      await plaid.collect(itemId, signal);
      expect(activityReads()).toEqual([
        ['2026-11-11', '2026-12-11'],
        ['2026-11-12', '2026-12-12'],
        ['2026-12-12', '2027-01-31'],
        ['2027-02-02', '2029-02-01'],
      ]);
    });

    it('reports a daily read that is not due yet as skipped', async () => {
      applyFinancialSchema(db);
      seed(['investments']);
      const { plaid } = connector();
      at('2026-12-11T12:00:00Z');
      await plaid.collect(itemId, signal);
      at('2026-12-11T18:00:00Z');
      expect((await plaid.collect(itemId, signal)).skipped).toEqual([
        { product: 'investment_activity', reason: 'not_due' },
      ]);
    });

    it.each([
      [
        'a rate limit',
        () => plaidError('RATE_LIMIT_EXCEEDED', 429, 'RATE_LIMIT_EXCEEDED'),
      ],
      [
        'a Plaid outage',
        () => plaidError('INTERNAL_SERVER_ERROR', 500, 'API_ERROR'),
      ],
      [
        'a request Plaid refuses',
        () => plaidError('INVALID_FIELD', 400, 'INVALID_REQUEST'),
      ],
      [
        'pages that do not add up',
        () => new Error('plaid-pagination-unstable'),
      ],
    ])(
      'skips activity after %s, so the run succeeds without repeating the rest',
      async (_, failure) => {
        applyFinancialSchema(db);
        seed(['investments', 'liabilities']);
        const { plaid } = connector();
        respond = path => {
          if (path === '/investments/transactions/get') throw failure();
          return defaults(path);
        };
        expect(await plaid.collect(itemId, signal)).toMatchObject({
          skipped: [{ product: 'investment_activity', reason: 'failed' }],
        });
        expect(paths).toEqual([
          '/accounts/get',
          '/investments/holdings/get',
          '/liabilities/get',
          '/investments/transactions/get',
        ]);
      },
    );

    it('fails the run when the activity read needs the person to sign in again', async () => {
      applyFinancialSchema(db);
      seed(['investments']);
      const { plaid } = connector();
      respond = path => {
        if (path === '/investments/transactions/get') {
          throw plaidError('ITEM_LOGIN_REQUIRED');
        }
        return defaults(path);
      };
      const error = await plaid.collect(itemId, signal).catch(e => e);
      expect(plaid.classify(error)).toMatchObject({ action: 'reauthorize' });
    });

    it('skips activity that is not ready yet and reads it on the next run', async () => {
      applyFinancialSchema(db);
      seed(['investments']);
      const { plaid } = connector();
      respond = path => {
        if (path === '/investments/transactions/get') {
          throw plaidError('PRODUCT_NOT_READY');
        }
        return defaults(path);
      };
      expect(await plaid.collect(itemId, signal)).toEqual({
        collected: [
          { product: 'accounts', updated: 1 },
          { product: 'investments', updated: 0 },
        ],
        skipped: [{ product: 'investment_activity', reason: 'not_ready' }],
      });
      respond = defaults;
      await plaid.collect(itemId, signal);
      expect(activityReads()).toHaveLength(2);
    });

    describe('after holdings that changed', () => {
      const brokerage = { ...checking, type: 'investment', subtype: null };
      const usd = { iso_currency_code: 'USD', unofficial_currency_code: null };
      type Held = { price: number; on: string; cash?: number };
      // Ten shares of a fund, and cash, as a broker reports them.
      function holdingsOf({ price, on, cash = 100 }: Held) {
        const security = { ticker_symbol: null, figi: null, subtype: null };
        return {
          accounts: [brokerage],
          holdings: [
            {
              account_id: 'account-1',
              security_id: 'fund',
              quantity: 10,
              institution_price: price,
              institution_price_as_of: on,
              institution_value: price * 10,
              cost_basis: null,
              ...usd,
            },
            {
              account_id: 'account-1',
              security_id: 'cash',
              quantity: cash,
              institution_price: 1,
              institution_price_as_of: null,
              institution_value: cash,
              cost_basis: null,
              ...usd,
            },
          ],
          securities: [
            {
              ...security,
              security_id: 'fund',
              name: 'Fixture fund',
              type: 'etf',
              is_cash_equivalent: false,
              close_price: price,
              close_price_as_of: on,
              ...usd,
            },
            {
              ...security,
              security_id: 'cash',
              name: 'Cash',
              type: 'cash',
              is_cash_equivalent: true,
              close_price: null,
              close_price_as_of: null,
              ...usd,
            },
          ],
        };
      }
      const thursday = { price: 100, on: '2026-12-10' };
      const friday = { price: 101, on: '2026-12-11' };
      const deposit = {
        investment_transaction_id: 'deposit',
        account_id: 'account-1',
        security_id: null,
        date: '2026-12-11',
        name: 'Deposit',
        quantity: 0,
        amount: -500,
        price: 0,
        fees: null,
        type: 'cash',
        subtype: 'deposit',
        ...usd,
      };
      // One refresh job at this time, and what the broker then answers.
      async function refresh(
        time: string,
        held: Held,
        activity: () => unknown[] = () => [],
      ) {
        at(time);
        respond = path => {
          if (path === '/accounts/get') return { accounts: [brokerage] };
          if (path === '/investments/holdings/get') return holdingsOf(held);
          if (path === '/investments/transactions/get') {
            const records = activity();
            return {
              investment_transactions: records,
              securities: [],
              total_investment_transactions: records.length,
            };
          }
          return defaults(path);
        };
        const before = activityReads().length;
        await connector().plaid.collect(itemId, signal);
        return activityReads().length - before;
      }
      function figures() {
        const { positions, history } = createFinancialStore(
          db,
          createVault(key),
          profileId,
        ).portfolioHoldings();
        return {
          dayChange: positions.find(({ type }) => type === 'etf')?.dayChange
            ?.amount.minor,
          added: history[0].points.at(-1)?.added?.minor,
        };
      }
      // Friday's daily read comes just before Friday's close does.
      beforeEach(async () => {
        applyFinancialSchema(db);
        seed(['investments']);
        await refresh('2026-12-10T22:00:00Z', thursday);
        await refresh('2026-12-11T19:00:00Z', thursday);
      });

      it('knows the day change of a new close once the job ends', async () => {
        expect(await refresh('2026-12-11T23:00:00Z', friday)).toBe(1);
        expect(figures()).toEqual({ dayChange: '1000', added: '0' });
        // Nothing new since: back to once a day.
        expect(await refresh('2026-12-12T05:00:00Z', friday)).toBe(0);
        expect(figures().dayChange).toBe('1000');
      });

      it('tells a deposit made that day from the market', async () => {
        const held = { ...thursday, cash: 600 };
        const reads = await refresh('2026-12-11T23:00:00Z', held, () => [
          deposit,
        ]);
        expect(reads).toBe(1);
        expect(figures().added).toBe('50000');
      });

      it('stays unknown when the activity read fails, and is read by the next run', async () => {
        await refresh('2026-12-11T23:00:00Z', { ...friday, cash: 600 }, () => {
          throw plaidError('INTERNAL_SERVER_ERROR', 500, 'API_ERROR');
        });
        expect(figures()).toEqual({ dayChange: undefined, added: undefined });
        // The holdings are as the last run left them.
        const reads = await refresh(
          '2026-12-12T05:00:00Z',
          { ...friday, cash: 600 },
          () => [deposit],
        );
        expect(reads).toBe(1);
        expect(figures()).toEqual({ dayChange: '1000', added: '50000' });
      });

      it('is still due after a manual read of older dates', async () => {
        await refresh('2026-12-11T23:00:00Z', friday, () => {
          throw plaidError('INTERNAL_SERVER_ERROR', 500, 'API_ERROR');
        });
        respond = defaults;
        await connector().service.investmentTransactions(
          profileId,
          itemId,
          '2026-10-01',
          '2026-11-30',
        );
        expect(await refresh('2026-12-12T05:00:00Z', friday)).toBe(1);
      });
    });
  });

  it("does not find another user's Item and writes nothing for it", async () => {
    applyFinancialSchema(db);
    seed(['transactions'], otherProfileId, 'item-other');
    const { plaid, store } = connector(profileId);
    const error = await plaid.collect('item-other', signal).catch(e => e);
    expect(plaid.classify(error)).toEqual({
      code: 'PLAID_ITEM_NOT_FOUND',
      action: 'reconnect',
      retryable: false,
    });
    expect(paths).toEqual([]);
    expect(store.item(otherProfileId, 'item-other').cursor).toBeNull();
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
      profileId,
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

  it.each([
    ['accountsGet', 'account'],
    ['transactionsSync', 'transaction'],
  ] as const)(
    'does not commit when the run is aborted as %s returns',
    async (method, kind) => {
      applyFinancialSchema(db);
      seed(['transactions']);
      const controller = new AbortController();
      const { plaid, store } = connector(profileId, {}, key, called => {
        if (called === method) controller.abort();
      });
      const before = store.item(profileId, itemId);
      await expect(plaid.collect(itemId, controller.signal)).rejects.toThrow();
      const after = store.item(profileId, itemId);
      // One page with has_more false: only the check before the commit stops it.
      expect(after.cursor).toBe(before.cursor);
      expect(store.records(profileId, itemId, kind, 10, 0)).toEqual([]);
      if (method === 'accountsGet') {
        expect(after.revision).toBe(before.revision);
      }
    },
  );

  it('keeps stored holdings when the run is aborted before clearing them', async () => {
    applyFinancialSchema(db);
    seed(['investments']);
    respond = path =>
      path === '/investments/holdings/get'
        ? {
            accounts: [],
            holdings: [
              { account_id: 'account-1', security_id: 'sec-1', quantity: 1 },
            ],
            securities: [{ security_id: 'sec-1' }],
          }
        : defaults(path);
    await connector().plaid.collect(itemId, signal);
    const controller = new AbortController();
    const { plaid, store } = connector(profileId, {}, key, called => {
      if (called === 'investmentsHoldingsGet') controller.abort();
    });
    respond = path => {
      if (path === '/investments/holdings/get') {
        throw plaidError('NO_INVESTMENT_ACCOUNTS');
      }
      return defaults(path);
    };
    await expect(plaid.collect(itemId, controller.signal)).rejects.toThrow();
    expect(store.records(profileId, itemId, 'holding', 10, 0)).toHaveLength(1);
  });

  it('stops without retrying when stored data was sealed under another key', async () => {
    applyFinancialSchema(db);
    seed(['transactions']);
    const { plaid } = connector(profileId, {}, randomBytes(32));
    const error = await plaid.collect(itemId, signal).catch(e => e);
    expect(plaid.classify(error)).toEqual({
      code: 'PLAID_DECRYPT_FAILED',
      action: 'configuration',
      retryable: false,
    });
    expect(paths).toEqual([]);
  });

  it('reports a concurrent write as our conflict, not a provider outage', () => {
    const { plaid } = connector();
    expect(plaid.classify(new Error('plaid-sync-conflict'))).toEqual({
      code: 'COLLECTION_CONFLICT',
      action: 'wait',
      retryable: true,
    });
  });

  it('gives every Plaid request the run signal', async () => {
    applyFinancialSchema(db);
    seed(['transactions', 'investments']);
    const { plaid } = connector();
    const controller = new AbortController();
    await plaid.collect(itemId, controller.signal);
    expect(paths).toContain('/investments/transactions/get');
    expect(paths).toHaveLength(4);
    expect(signals.every(given => given === controller.signal)).toBe(true);
  });

  it('stops between transaction pages and leaves the cursor and records unchanged', async () => {
    applyFinancialSchema(db);
    seed(['transactions']);
    const { plaid, store } = connector();
    const controller = new AbortController();
    let pages = 0;
    respond = path => {
      if (path !== '/transactions/sync') return defaults(path);
      pages++;
      if (pages === 2) controller.abort();
      return { ...syncPage, has_more: true, next_cursor: `cursor-${pages}` };
    };
    await expect(plaid.collect(itemId, controller.signal)).rejects.toThrow();
    expect(pages).toBe(2);
    expect(store.item(profileId, itemId).cursor).toBeNull();
    expect(store.records(profileId, itemId, 'transaction', 10, 0)).toEqual([]);
  });

  it("collects one Item when another of the user's Items cannot be read", async () => {
    applyFinancialSchema(db);
    seed(['transactions']);
    seed(['transactions'], profileId, 'item-damaged');
    db.prepare("UPDATE plaid_items SET metadata = 'damaged' WHERE id = ?").run(
      'item-damaged',
    );
    const { plaid } = connector();
    await expect(plaid.collect(itemId, signal)).resolves.toMatchObject({
      collected: [{ product: 'accounts' }, { product: 'transactions' }],
    });
  });

  it('clears stored holdings when Plaid says the Item no longer has investment accounts', async () => {
    applyFinancialSchema(db);
    seed(['investments']);
    const { plaid, store } = connector();
    respond = path =>
      path === '/investments/holdings/get'
        ? {
            accounts: [],
            holdings: [
              { account_id: 'account-1', security_id: 'sec-1', quantity: 1 },
            ],
            securities: [{ security_id: 'sec-1' }],
          }
        : defaults(path);
    await plaid.collect(itemId, signal);
    expect(store.records(profileId, itemId, 'holding', 10, 0)).toHaveLength(1);

    respond = path => {
      if (path === '/investments/holdings/get') {
        throw plaidError('NO_INVESTMENT_ACCOUNTS');
      }
      return defaults(path);
    };
    expect(await plaid.collect(itemId, signal)).toMatchObject({
      skipped: [{ product: 'investments', reason: 'not_supported' }],
    });
    expect(store.records(profileId, itemId, 'holding', 10, 0)).toEqual([]);
    // Securities stay: stored activity can still name them.
    expect(store.records(profileId, itemId, 'security', 10, 0)).toEqual([
      { security_id: 'sec-1' },
    ]);
  });

  it('restarts a transaction sync that Plaid reports as mutated mid-pagination', async () => {
    applyFinancialSchema(db);
    seed(['transactions']);
    const { plaid } = connector();
    let calls = 0;
    respond = path => {
      if (path !== '/transactions/sync') return defaults(path);
      calls++;
      if (calls === 2) {
        throw plaidError('TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION');
      }
      return calls === 1 ? { ...syncPage, has_more: true } : syncPage;
    };
    await plaid.collect(itemId, signal);
    expect(calls).toBe(3);
    expect(transactions()).toMatchObject([{ externalId: 'tx-1' }]);
    expect(transactions()).toHaveLength(1);
  });

  it('retries the run when the mutation persists past the restarts', async () => {
    applyFinancialSchema(db);
    seed(['transactions']);
    const { plaid, store } = connector();
    respond = path => {
      if (path !== '/transactions/sync') return defaults(path);
      throw plaidError('TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION');
    };
    const error = await plaid.collect(itemId, signal).catch(e => e);
    expect(plaid.classify(error)).toEqual({
      code: 'TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION',
      action: 'wait',
      retryable: true,
    });
    expect(store.item(profileId, itemId).cursor).toBeNull();
  });

  it.each([
    [
      'a token that cannot be decrypted',
      () => {
        db.prepare("UPDATE plaid_items SET token = 'damaged' WHERE id = ?").run(
          itemId,
        );
      },
      { code: 'PLAID_DECRYPT_FAILED', action: 'configuration' },
    ],
    [
      'a transaction history over the page limit',
      () => {
        respond = path =>
          path === '/transactions/sync'
            ? { ...syncPage, added: [], has_more: true }
            : defaults(path);
      },
      { code: 'PLAID_PAGINATION_LIMIT', action: 'unsupported' },
    ],
  ])('stops without retrying on %s', async (_name, arrange, expected) => {
    applyFinancialSchema(db);
    seed(['transactions']);
    const { plaid } = connector();
    arrange();
    const error = await plaid.collect(itemId, signal).catch(e => e);
    expect(plaid.classify(error)).toEqual({ ...expected, retryable: false });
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
      'ITEM_NOT_SUPPORTED',
      'ITEM_ERROR',
      400,
      { action: 'unsupported', retryable: false },
    ],
    [
      'MFA_NOT_SUPPORTED',
      'ITEM_ERROR',
      400,
      { action: 'unsupported', retryable: false },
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
