import { Configuration, PlaidApi } from 'plaid/legacy';
import { describe, expect, it } from 'vitest';

import { readPlaidConfig } from './config';
import { checkPlaidInvestmentsSandbox, investmentsCoverage } from './coverage';

// Invented fixture values; the identifiers and names are the kind of data
// the report must never print.
const accounts = [
  { account_id: 'acct-ira-secret', type: 'investment', subtype: 'ira' },
  {
    account_id: 'acct-brokerage-secret',
    type: 'investment',
    subtype: 'brokerage',
  },
  {
    account_id: 'acct-checking-secret',
    type: 'depository',
    subtype: 'checking',
  },
];
const securities = [
  {
    security_id: 'sec-fund-secret',
    ticker_symbol: 'SECRETTICKER',
    figi: 'BBG-SECRET',
    name: 'Secret Fund Name',
    type: 'mutual fund',
    close_price: 12.34,
    is_cash_equivalent: false,
    option_contract: null,
    fixed_income: null,
  },
  {
    security_id: 'sec-cash-secret',
    ticker_symbol: 'USD',
    figi: null,
    name: 'U S Dollar',
    type: 'cash',
    close_price: 1,
    is_cash_equivalent: true,
    option_contract: null,
    fixed_income: null,
  },
  {
    security_id: 'sec-option-secret',
    ticker_symbol: null,
    figi: null,
    name: 'Secret Option',
    type: 'derivative',
    close_price: null,
    is_cash_equivalent: false,
    option_contract: { contract_type: 'put' },
    fixed_income: null,
  },
];
const holdings = [
  {
    account_id: 'acct-ira-secret',
    security_id: 'sec-fund-secret',
    quantity: 10.5,
    institution_price: 12.34,
    institution_value: 129.57,
    cost_basis: 100,
    tax_lots: [{ quantity: 10.5, position_type: 'LONG' }],
  },
  {
    account_id: 'acct-ira-secret',
    security_id: 'sec-cash-secret',
    quantity: 55.01,
    institution_price: 1,
    institution_value: 55.01,
    cost_basis: null,
    tax_lots: [],
  },
  {
    account_id: 'acct-brokerage-secret',
    security_id: 'sec-option-secret',
    quantity: -100,
    institution_price: 0.5,
    institution_value: -50,
    cost_basis: null,
    vested_quantity: null,
  },
];
const activity = [
  {
    account_id: 'acct-ira-secret',
    date: '2025-03-14',
    type: 'buy',
    subtype: 'buy',
    amount: 100,
    name: 'BUY SECRET FUND',
  },
  {
    account_id: 'acct-ira-secret',
    date: '2026-12-01',
    type: 'cash',
    subtype: 'dividend',
    amount: -1.23,
    name: 'DIVIDEND',
  },
  {
    account_id: 'acct-brokerage-secret',
    date: '2026-06-30',
    type: 'cancel',
    subtype: 'cancel',
    amount: 0,
    name: 'CANCEL',
  },
];

function report(
  overrides: Partial<Parameters<typeof investmentsCoverage>[0]> = {},
) {
  return investmentsCoverage({
    accounts,
    holdings,
    securities,
    activity,
    notReady: false,
    fallbackItem: false,
    today: '2026-12-11',
    ...overrides,
  } as Parameters<typeof investmentsCoverage>[0]);
}

describe('investments coverage report', () => {
  it('counts holdings, basis, lots and activity per account, sorted by type', () => {
    expect(report().accounts).toEqual([
      {
        type: 'depository',
        subtype: 'checking',
        holdings: 0,
        withCostBasis: 0,
        withTaxLots: 0,
        withVestedQuantity: 0,
        shortPositions: 0,
        activity: 0,
        earliestActivity: null,
        latestActivity: null,
      },
      {
        type: 'investment',
        subtype: 'brokerage',
        holdings: 1,
        withCostBasis: 0,
        withTaxLots: 0,
        withVestedQuantity: 0,
        shortPositions: 1,
        activity: 1,
        earliestActivity: '2026-06-30',
        latestActivity: '2026-06-30',
      },
      {
        type: 'investment',
        subtype: 'ira',
        holdings: 2,
        withCostBasis: 1,
        withTaxLots: 1,
        withVestedQuantity: 0,
        shortPositions: 0,
        activity: 2,
        earliestActivity: '2025-03-14',
        latestActivity: '2026-12-01',
      },
    ]);
  });

  it('summarizes securities by kind without naming any', () => {
    expect(report().securities).toEqual({
      total: 3,
      byType: { cash: 1, derivative: 1, 'mutual fund': 1 },
      withClosePrice: 2,
      withTicker: 2,
      withFigi: 1,
      cashEquivalents: 1,
      options: 1,
      fixedIncome: 0,
    });
  });

  it('reports the history window and activity kinds', () => {
    expect(report().activity).toEqual({
      total: 3,
      earliest: '2025-03-14',
      latest: '2026-12-01',
      monthsOfHistory: 20,
      byType: { buy: 1, cancel: 1, cash: 1 },
      bySubtype: { buy: 1, cancel: 1, dividend: 1 },
      notReady: false,
      fallbackItem: false,
    });
  });

  it('says when history was not ready rather than reporting none', () => {
    expect(report({ activity: [], notReady: true }).activity).toEqual({
      total: 0,
      earliest: null,
      latest: null,
      monthsOfHistory: null,
      byType: {},
      bySubtype: {},
      notReady: true,
      fallbackItem: false,
    });
  });

  it('prints no identifier, name, ticker or amount', () => {
    const printed = JSON.stringify(report());
    for (const secret of [
      'secret',
      'SECRET',
      'U S Dollar',
      'USD',
      '12.34',
      '129.57',
      '55.01',
      '1.23',
    ]) {
      expect(printed).not.toContain(secret);
    }
  });
});

function sandbox(responses: Record<string, unknown[]> = {}) {
  const config = readPlaidConfig({
    PLAID_ENABLED: 'true',
    PLAID_ENV: 'sandbox',
    PLAID_CLIENT_ID: 'test-client',
    PLAID_SECRET: 'test-secret',
    PLAID_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'),
  });
  if (!config) throw new Error('Test config required');
  const calls: { path: string; body: Record<string, unknown> }[] = [];
  const defaults: Record<string, unknown> = {
    '/link/token/create': { link_token: 'link-secret' },
    '/sandbox/public_token/create': { public_token: 'public-secret' },
    '/item/public_token/exchange': { access_token: 'access-secret' },
    '/investments/holdings/get': { accounts, holdings, securities },
    '/investments/transactions/get': {
      accounts,
      securities,
      investment_transactions: activity,
      total_investment_transactions: activity.length,
      is_investments_fallback_item: false,
    },
    '/item/remove': {},
  };
  const client = new PlaidApi(
    new Configuration({
      basePath: 'https://sandbox.plaid.com',
      baseOptions: {
        adapter: async (options: { url: string; data?: string }) => {
          const path = new URL(options.url, 'https://sandbox.plaid.com')
            .pathname;
          calls.push({ path, body: JSON.parse(options.data ?? '{}') });
          const queued = responses[path]?.shift();
          if (queued instanceof Error) throw queued;
          return {
            data: queued ?? defaults[path],
            status: 200,
            statusText: 'OK',
            headers: {},
            config: options,
          };
        },
      },
    }),
  );
  return { client, config, calls };
}

function plaidError(code: string) {
  return Object.assign(new Error('plaid-error'), {
    response: {
      status: 400,
      data: { error_code: code, error_type: 'ITEM_ERROR' },
    },
  });
}

// Waits are recorded, not slept.
const waits: number[] = [];
const options = {
  today: '2026-12-11',
  wait: async (ms: number) => {
    waits.push(ms);
  },
};

describe('Sandbox investments coverage check', () => {
  it('links a disposable investments Item, reads it and removes it', async () => {
    const { client, config, calls } = sandbox();
    const result = await checkPlaidInvestmentsSandbox(client, config, options);
    expect(calls.map(call => call.path)).toEqual([
      '/link/token/create',
      '/sandbox/public_token/create',
      '/item/public_token/exchange',
      '/investments/holdings/get',
      '/investments/transactions/get',
      '/item/remove',
    ]);
    expect(calls[1].body).toMatchObject({
      institution_id: 'ins_109508',
      initial_products: ['investments'],
    });
    // Two years back, Plaid's documented limit.
    expect(calls[4].body).toMatchObject({
      start_date: '2024-12-11',
      end_date: '2026-12-11',
    });
    expect(result.accounts).toHaveLength(3);
    expect(result.activity.total).toBe(3);
    expect(JSON.stringify(result)).not.toContain('secret');
  });

  it('signs in as a Sandbox Studio user when one is named', async () => {
    const { client, config, calls } = sandbox();
    await checkPlaidInvestmentsSandbox(client, config, {
      ...options,
      username: 'custom_investor',
    });
    expect(calls[1].body).toMatchObject({
      options: { override_username: 'custom_investor' },
    });
  });

  it("pages through activity until Plaid's total is read", async () => {
    const page = (items: typeof activity) => ({
      accounts,
      securities,
      investment_transactions: items,
      total_investment_transactions: 3,
    });
    const { client, config, calls } = sandbox({
      '/investments/transactions/get': [
        page(activity.slice(0, 2)),
        page(activity.slice(2)),
      ],
    });
    const result = await checkPlaidInvestmentsSandbox(client, config, options);
    const reads = calls.filter(
      call => call.path === '/investments/transactions/get',
    );
    expect(
      reads.map(call => (call.body.options as { offset: number }).offset),
    ).toEqual([0, 2]);
    expect(result.activity.total).toBe(3);
  });

  it('waits and retries while history is not ready, then reports it', async () => {
    waits.length = 0;
    const notReady = () => plaidError('PRODUCT_NOT_READY');
    const { client, config, calls } = sandbox({
      '/investments/transactions/get': [
        notReady(),
        notReady(),
        notReady(),
        notReady(),
        notReady(),
      ],
    });
    const result = await checkPlaidInvestmentsSandbox(client, config, options);
    expect(
      calls.filter(call => call.path === '/investments/transactions/get'),
    ).toHaveLength(5);
    // A growing wait between tries, none after the last.
    expect(waits).toEqual([2_000, 4_000, 6_000, 8_000]);
    expect(result.activity.notReady).toBe(true);
    expect(calls.at(-1)?.path).toBe('/item/remove');
  });

  it('refuses Production before any network call', async () => {
    const { client, config, calls } = sandbox();
    await expect(
      checkPlaidInvestmentsSandbox(
        client,
        { ...config, environment: 'production' },
        options,
      ),
    ).rejects.toThrow('sandbox-only');
    expect(calls).toEqual([]);
  });

  it('removes the Item when a read fails', async () => {
    const { client, config, calls } = sandbox({
      '/investments/holdings/get': [new Error('test-outage')],
    });
    await expect(
      checkPlaidInvestmentsSandbox(client, config, options),
    ).rejects.toThrow('test-outage');
    expect(calls.at(-1)?.path).toBe('/item/remove');
  });
});
