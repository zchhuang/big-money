import { randomBytes } from 'node:crypto';

import Database from 'better-sqlite3';
import {
  HoldingTaxLotPositionType,
  InvestmentTransactionSubtype,
  InvestmentTransactionType,
} from 'plaid/legacy';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { applyFinancialSchema } from '#financial/schema';
import { createFinancialStore } from '#financial/store';
import { addPerson, createOwnerTables } from '#profiles/testing';

import type { FinancialRecord } from './models';
import {
  exactMoney,
  isShortHolding,
  plaidActivity,
  plaidPosition,
  plaidSecurity,
} from './normalize';
import type {
  PlaidActivityInput,
  PlaidPositionInput,
  PlaidSecurityInput,
} from './normalize';
import { applyPlaidSchema } from './schema';
import { createPlaidIngestion } from './source';
import { createPlaidStore } from './store';
import { createVault } from './vault';

// An invented brokerage Item, shaped like the Plaid responses the store keeps.
const key = randomBytes(32);
const profileId = 'profile-a';
const itemId = 'item-brokerage';
const usd = { USD: 2 };
let db: Database.Database;
let store: ReturnType<typeof createPlaidStore>;
let ingest: ReturnType<typeof createPlaidIngestion>;

function security(patch: Partial<PlaidSecurityInput> = {}): PlaidSecurityInput {
  return {
    security_id: 'sec-fund',
    name: 'Fixture Index Fund',
    ticker_symbol: 'FIXT',
    figi: null,
    type: 'mutual fund',
    subtype: null,
    is_cash_equivalent: false,
    close_price: 101.25,
    close_price_as_of: '2026-12-10',
    iso_currency_code: 'USD',
    unofficial_currency_code: null,
    ...patch,
  };
}
function holding(patch: Partial<PlaidPositionInput> = {}): PlaidPositionInput {
  return {
    account_id: 'brokerage',
    security_id: 'sec-fund',
    quantity: 12.5,
    institution_price: 101.25,
    institution_price_as_of: '2026-12-10',
    institution_value: 1265.625,
    cost_basis: null,
    iso_currency_code: 'USD',
    unofficial_currency_code: null,
    tax_lots: [],
    ...patch,
  };
}
function activity(patch: Partial<PlaidActivityInput> = {}): PlaidActivityInput {
  return {
    investment_transaction_id: 'act-buy',
    account_id: 'brokerage',
    security_id: 'sec-fund',
    date: '2026-12-01',
    name: 'Bought Fixture Index Fund',
    quantity: 2.5,
    amount: 250,
    price: 100,
    fees: null,
    type: InvestmentTransactionType.Buy,
    subtype: InvestmentTransactionSubtype.Buy,
    iso_currency_code: 'USD',
    unofficial_currency_code: null,
    ...patch,
  };
}
// Stored records come back from the vault as plain JSON.
function json(value: unknown): FinancialRecord {
  return JSON.parse(JSON.stringify(value));
}
function account(id: string, type = 'investment') {
  return json({
    kind: 'account',
    id,
    accountId: id,
    data: {
      account_id: id,
      name: `Fixture ${id}`,
      type,
      subtype: null,
      balances: { iso_currency_code: 'USD', unofficial_currency_code: null },
    },
  });
}
// The holdings response's accounts: the accounts the holdings cover.
function covered(id: string) {
  return json({
    kind: 'investment_account',
    id,
    accountId: id,
    data: { account_id: id },
  });
}
function holdingRecord(value: PlaidPositionInput, id?: string) {
  return json({
    kind: 'holding',
    id: id ?? `${value.account_id}:${value.security_id}`,
    accountId: value.account_id,
    data: value,
  });
}
function securityRecord(value: PlaidSecurityInput) {
  return json({ kind: 'security', id: value.security_id, data: value });
}
function activityRecord(value: PlaidActivityInput) {
  return json({
    kind: 'investment_transaction',
    id: value.investment_transaction_id,
    accountId: value.account_id,
    data: value,
  });
}
// The span of dates the activity reads covered.
function read(from: string, to: string) {
  return json({
    kind: 'activity_window',
    id: 'covered',
    data: { from, to, readAt: '2026-12-11T12:00:00Z' },
  });
}
function apply(records: FinancialRecord[]) {
  store.apply(
    profileId,
    itemId,
    store.item(profileId, itemId).revision,
    records,
  );
}
function run() {
  const result = ingest(profileId, itemId);
  if (result.status !== 'ok') throw new Error(`failed: ${result.reason}`);
  return result;
}
function financial() {
  return createFinancialStore(db, createVault(key), profileId);
}
function accountId(id: string) {
  return financial().resolveAccount(
    { provider: 'plaid', connectionId: itemId },
    id,
  ).id;
}

beforeEach(() => {
  db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  createOwnerTables(db);
  addPerson(db, 'user-a', profileId);
  applyPlaidSchema(db);
  applyFinancialSchema(db);
  store = createPlaidStore(db, key, 'sandbox');
  ingest = createPlaidIngestion(db, key, store);
  store.saveItem(profileId, itemId, 'access-sandbox-fixture', {});
});
afterEach(() => db.close());

describe('Plaid portfolio adapter', () => {
  it('turns stored holdings, securities and activity into the portfolio, exactly', () => {
    apply([
      account('brokerage'),
      read('2026-11-01', '2026-12-11'),
      covered('brokerage'),
      securityRecord(security()),
      holdingRecord(holding()),
      activityRecord(activity()),
      activityRecord(
        activity({
          investment_transaction_id: 'act-dividend',
          security_id: null,
          date: '2026-12-05',
          type: InvestmentTransactionType.Cash,
          subtype: InvestmentTransactionSubtype.Dividend,
          quantity: 0,
          amount: -12.34,
          price: 0,
          name: 'Dividend',
        }),
      ),
    ]);
    const summary = run();
    expect(summary.rejected).toEqual([]);
    expect(summary.portfolio).toMatchObject({
      securities: { created: 1 },
      snapshots: { written: 1 },
      activity: { created: 2 },
    });
    const snapshot = financial().portfolio.latestHoldings(
      accountId('brokerage'),
    );
    expect(snapshot?.positions).toEqual([
      expect.objectContaining({
        side: 'long',
        quantity: { units: '125', scale: 1 },
        price: { code: 'USD', units: '10125', scale: 2 },
        // Plaid's computed value is rounded to the cent, half away from zero.
        value: { code: 'USD', scale: 2, minor: '126563' },
        costBasis: null,
      }),
    ]);
    const records = financial().portfolio.activity(accountId('brokerage'));
    expect(records.map(record => [record.type, record.amount])).toEqual([
      // Plaid's positive amount is cash out; the portfolio's is cash in.
      ['buy', { code: 'USD', scale: 2, minor: '-25000' }],
      ['cash', { code: 'USD', scale: 2, minor: '1234' }],
    ]);
  });

  it('writes nothing when the same stored state is read again', () => {
    apply([
      account('brokerage'),
      read('2026-11-01', '2026-12-11'),
      covered('brokerage'),
      securityRecord(security()),
      holdingRecord(holding()),
      activityRecord(activity()),
    ]);
    run();
    apply([]); // A later sync advances the revision with nothing new.
    expect(run().portfolio).toMatchObject({
      securities: { unchanged: 1 },
      snapshots: { written: 0, unchanged: 1 },
      activity: { unchanged: 1 },
    });
  });

  it('records an empty snapshot for a covered account that holds nothing', () => {
    apply([account('brokerage'), covered('brokerage')]);
    expect(run().portfolio?.snapshots.written).toBe(1);
    expect(
      financial().portfolio.latestHoldings(accountId('brokerage'))?.positions,
    ).toEqual([]);
  });

  it('says nothing about an investment account the holdings did not cover', () => {
    apply([account('brokerage'), account('ira'), covered('brokerage')]);
    run();
    expect(financial().portfolio.latestHoldings(accountId('ira'))).toBeNull();
  });

  it('keeps a long and a short position in one security apart', () => {
    apply([
      account('brokerage'),
      covered('brokerage'),
      securityRecord(security()),
      holdingRecord(holding()),
      holdingRecord(
        holding({ quantity: -3, institution_value: -303.75 }),
        'brokerage:sec-fund:short',
      ),
    ]);
    run();
    expect(
      financial()
        .portfolio.latestHoldings(accountId('brokerage'))
        ?.positions.map(position => [position.side, position.quantity]),
    ).toEqual([
      ['long', { units: '125', scale: 1 }],
      ['short', { units: '3', scale: 0 }],
    ]);
  });

  it('keeps a position whose value carries a float artifact, rounded to the cent', () => {
    // Plaid computes value as quantity times price, so it can arrive with
    // more digits than any real amount has.
    apply([
      account('brokerage'),
      covered('brokerage'),
      securityRecord(security()),
      holdingRecord(
        holding({
          institution_value: 1234.5600000000002,
          cost_basis: 1000.0000000000001,
          tax_lots: null,
        }),
      ),
    ]);
    expect(run().rejected).toEqual([]);
    expect(
      financial().portfolio.latestHoldings(accountId('brokerage'))?.positions,
    ).toEqual([
      expect.objectContaining({
        quantity: { units: '125', scale: 1 },
        value: { code: 'USD', scale: 2, minor: '123456' },
        costBasis: { code: 'USD', scale: 2, minor: '100000' },
        taxLots: [],
      }),
    ]);
  });

  it('keeps a security and its holdings when its close price cannot be read exactly', () => {
    apply([
      account('brokerage'),
      covered('brokerage'),
      securityRecord(security({ close_price: 1e-19 })),
      holdingRecord(holding()),
    ]);
    expect(run().rejected).toEqual([]);
    expect(financial().portfolio.securities()).toEqual([
      expect.objectContaining({ closePrice: null, closePriceAsOf: null }),
    ]);
    expect(
      financial().portfolio.latestHoldings(accountId('brokerage'))?.positions,
    ).toHaveLength(1);
  });

  it('keeps a holding and its security without a negative price, valued by the broker', () => {
    apply([
      account('brokerage'),
      covered('brokerage'),
      securityRecord(security({ close_price: -1.5 })),
      holdingRecord(
        holding({
          institution_price: -101.25,
          institution_value: 1265.63,
        }),
      ),
    ]);
    expect(run().rejected).toEqual([]);
    expect(financial().portfolio.securities()).toEqual([
      expect.objectContaining({ closePrice: null, closePriceAsOf: null }),
    ]);
    expect(
      financial().portfolio.latestHoldings(accountId('brokerage'))?.positions,
    ).toEqual([
      expect.objectContaining({
        price: null,
        priceAsOf: null,
        value: { code: 'USD', scale: 2, minor: '126563' },
      }),
    ]);
  });

  it.each([
    // Plaid's cost basis is a computed double: four decimals, or float noise.
    ['four decimals', 1104.3245, '110432'],
    ['float noise', 1104.3200000000002, '110432'],
    ['half a cent, away from zero', 1104.325, '110433'],
  ])(
    'reads a cost basis with %s to the cent, so the gain is known',
    (_, costBasis, minor) => {
      apply([
        account('brokerage'),
        covered('brokerage'),
        securityRecord(security()),
        holdingRecord(holding({ cost_basis: costBasis })),
      ]);
      expect(run().rejected).toEqual([]);
      const [position] = financial().portfolioHoldings().positions;
      expect(position).toMatchObject({
        costBasis: { code: 'USD', scale: 2, minor },
        basis: { source: 'broker' },
        // 12.5 × 101.25 = 1265.625, so the value is 1265.63.
        value: { code: 'USD', scale: 2, minor: '126563' },
        unrealizedGain: {
          code: 'USD',
          scale: 2,
          minor: String(126563 - Number(minor)),
        },
      });
    },
  );

  it('fills in the cost a snapshot read before the rounding left out, at the next refresh', () => {
    apply([
      account('brokerage'),
      covered('brokerage'),
      securityRecord(security()),
      holdingRecord(holding({ cost_basis: 1104.3245 })),
    ]);
    run();
    // The snapshot as the rule before 2026-12-22 stored it: the cost kept
    // its four decimals, which no reader could use.
    db.prepare('UPDATE portfolio_holding_snapshots SET digest = ?').run('old');
    apply([]); // The next sync advances the revision with nothing new.
    expect(run().portfolio?.snapshots).toMatchObject({ written: 1 });
    expect(
      financial().portfolio.latestHoldings(accountId('brokerage'))?.positions[0]
        .costBasis,
    ).toEqual({ code: 'USD', scale: 2, minor: '110432' });
  });

  it('accepts tax lots that leave out optional fields', () => {
    const { cost_basis: _, ...lot } = {
      quantity: 12.5,
      cost_basis: 1,
      original_purchase_datetime: null,
      position_type: null,
    };
    apply([
      account('brokerage'),
      covered('brokerage'),
      securityRecord(security()),
      json({
        kind: 'holding',
        id: 'brokerage:sec-fund',
        accountId: 'brokerage',
        data: { ...holding(), tax_lots: [lot] },
      }),
    ]);
    expect(run().rejected).toEqual([]);
    expect(
      financial().portfolio.latestHoldings(accountId('brokerage'))?.positions[0]
        .taxLots,
    ).toEqual([
      {
        quantity: { units: '125', scale: 1 },
        costBasis: null,
        purchasedOn: null,
      },
    ]);
  });

  it.each([
    // Float noise in six-digit amounts, as Node prints them.
    ['value', { institution_value: 3 * 123456.1 }, '37036830'],
    ['cost basis', { cost_basis: 6 * 123456.1 }, '74073660'],
    // More digits past the cent than any USD amount carries.
    ['value', { institution_value: 1e-7 }, '0'],
    // Seventeen significant digits, which a double cannot hold exactly.
    ['value', { institution_value: 12345678901234568 }, null],
  ])(
    'rounds a %s Plaid computed to the cent, and leaves out one it cannot read',
    (_, patch, minor) => {
      apply([
        account('brokerage'),
        covered('brokerage'),
        securityRecord(security()),
        holdingRecord(holding({ institution_value: 1265.63, ...patch })),
      ]);
      expect(run().rejected).toEqual([]);
      const [position] =
        financial().portfolio.latestHoldings(accountId('brokerage'))
          ?.positions ?? [];
      expect(
        'institution_value' in patch ? position.value : position.costBasis,
      ).toEqual(minor === null ? null : { code: 'USD', scale: 2, minor });
    },
  );

  it.each([
    ['float noise', 3 * 123456.1, '-37036830'],
    ['more decimals than money has', 12.3456789, '-1235'],
    ['half a cent, away from zero', -0.0050000001, '1'],
    ['almost nothing', 1.2345e-20, '0'],
  ])('rounds an activity amount with %s to the cent', (_, amount, minor) => {
    apply([
      account('brokerage'),
      read('2026-11-01', '2026-12-11'),
      securityRecord(security()),
      activityRecord(activity({ amount, fees: Math.abs(amount) })),
    ]);
    expect(run().rejected).toEqual([]);
    expect(
      financial().portfolio.activity(accountId('brokerage')),
    ).toMatchObject([
      {
        amount: { code: 'USD', scale: 2, minor },
        fees: { scale: 2, minor: minor.replace('-', '') },
      },
    ]);
  });

  it.each([
    [
      'an amount too large to be exact',
      { amount: 12345678901234568 },
      'financial-precision-loss',
    ],
    ['another currency', { iso_currency_code: 'EUR' }, 'unsupported-currency'],
  ])(
    'rejects activity in %s, with its date, keeping the rest',
    (_, patch, reason) => {
      apply([
        account('brokerage'),
        read('2026-11-01', '2026-12-11'),
        securityRecord(security()),
        activityRecord(
          activity({ investment_transaction_id: 'act-noisy', ...patch }),
        ),
        activityRecord(activity({ investment_transaction_id: 'act-clean' })),
      ]);
      expect(run().rejected).toEqual([
        {
          kind: 'activity',
          externalId: 'act-noisy',
          reason,
          date: '2026-12-01',
        },
      ]);
      expect(
        financial()
          .portfolio.activity(accountId('brokerage'))
          .map(record => record.amount),
      ).toEqual([{ code: 'USD', scale: 2, minor: '-25000' }]);
    },
  );

  it('rejects activity with a malformed date, keeping the rest of the batch', () => {
    apply([
      account('brokerage'),
      read('2026-11-01', '2026-12-11'),
      securityRecord(security()),
      activityRecord(
        activity({ investment_transaction_id: 'act-bad', date: '2026-13-45' }),
      ),
      activityRecord(activity({ investment_transaction_id: 'act-clean' })),
    ]);
    const result = run();
    expect(result.rejected).toEqual([
      { kind: 'activity', externalId: 'act-bad', reason: 'malformed-record' },
    ]);
    expect(financial().portfolio.activity(accountId('brokerage'))).toHaveLength(
      1,
    );
  });

  it('rejects only the account whose holdings it cannot normalize, never sending part of them', () => {
    apply([
      account('brokerage'),
      account('ira'),
      covered('brokerage'),
      covered('ira'),
      securityRecord(security()),
      holdingRecord(holding()),
      holdingRecord(
        holding({ security_id: 'sec-euro', iso_currency_code: 'EUR' }),
      ),
      holdingRecord(holding({ account_id: 'ira' })),
    ]);
    const summary = run();
    expect(summary.rejected).toEqual([
      {
        kind: 'holding',
        externalId: 'brokerage',
        reason: 'unsupported-currency',
      },
    ]);
    expect(
      financial().portfolio.latestHoldings(accountId('brokerage')),
    ).toBeNull();
    expect(
      financial().portfolio.latestHoldings(accountId('ira'))?.positions,
    ).toHaveLength(1);
  });

  it('reports a stored record that fails its check under its account or ID', () => {
    apply([
      account('brokerage'),
      read('2026-11-01', '2026-12-11'),
      covered('brokerage'),
      securityRecord(security()),
      json({
        kind: 'holding',
        id: 'brokerage:sec-fund',
        accountId: 'brokerage',
        data: { account_id: 'brokerage', security_id: 'sec-fund' },
      }),
      json({
        kind: 'investment_transaction',
        id: 'act-broken',
        accountId: 'brokerage',
        data: { investment_transaction_id: 'act-broken' },
      }),
      json({ kind: 'security', id: 'sec-broken', data: { name: 1 } }),
    ]);
    expect(run().rejected).toEqual([
      {
        kind: 'security',
        externalId: 'sec-broken',
        reason: 'malformed-record',
      },
      { kind: 'holding', externalId: 'brokerage', reason: 'malformed-record' },
      {
        kind: 'activity',
        externalId: 'act-broken',
        reason: 'malformed-record',
      },
    ]);
  });

  it('sends activity as the window the reads covered, with the rows dated in it', () => {
    apply([
      account('brokerage'),
      read('2026-11-01', '2026-12-11'),
      securityRecord(security()),
      activityRecord(activity({ date: '2026-11-01' })),
      activityRecord(
        activity({ investment_transaction_id: 'act-late', date: '2026-12-11' }),
      ),
      // Read before the window was recorded: no longer covered, not sent.
      activityRecord(
        activity({ investment_transaction_id: 'act-old', date: '2026-10-31' }),
      ),
    ]);
    const summary = run();
    expect(summary.rejected).toEqual([]);
    expect(summary.portfolio?.activity).toMatchObject({ created: 2 });
    // Dated when Plaid was asked for activity, not when this batch was made.
    expect(
      db.prepare('SELECT read_at FROM portfolio_activity_coverage').all(),
    ).toEqual([{ read_at: '2026-12-11T12:00:00Z' }]);
  });

  it('leaves out a malformed activity row dated outside the window', () => {
    apply([
      account('brokerage'),
      read('2026-11-01', '2026-12-11'),
      securityRecord(security()),
      json({
        kind: 'investment_transaction',
        id: 'act-broken',
        accountId: 'brokerage',
        data: { investment_transaction_id: 'act-broken', date: '2026-10-01' },
      }),
    ]);
    expect(run().rejected).toEqual([]);
  });

  it('sends no activity until a read has recorded its window', () => {
    apply([
      account('brokerage'),
      securityRecord(security()),
      activityRecord(activity()),
    ]);
    const summary = run();
    expect(summary.portfolio?.activity).toMatchObject({ created: 0 });
    expect(financial().portfolio.activity(accountId('brokerage'))).toEqual([]);
  });

  it('leaves the portfolio out of a batch for an Item without investment data', () => {
    apply([account('checking', 'depository')]);
    expect(run()).not.toHaveProperty('portfolio');
  });
});

describe('Plaid portfolio normalization', () => {
  it('reads a negative quantity as a short position of that size', () => {
    expect(plaidPosition(holding({ quantity: -3 }), usd)).toMatchObject({
      side: 'short',
      quantity: { units: '3', scale: 0 },
    });
  });

  it('reads a null tax lot without failing', () => {
    const broken: PlaidPositionInput = JSON.parse(
      JSON.stringify({ ...holding(), tax_lots: [null] }),
    );
    expect(isShortHolding(broken)).toBe(false);
  });

  it('reads a position whose every tax lot is short as short', () => {
    const lot = {
      institution_lot_id: null,
      original_purchase_datetime: '2025-03-04T15:00:00Z',
      quantity: 12.5,
      purchase_price: 90,
      cost_basis: 1125,
      current_value: null,
      position_type: HoldingTaxLotPositionType.Short,
    };
    expect(plaidPosition(holding({ tax_lots: [lot] }), usd)).toMatchObject({
      side: 'short',
      taxLots: [
        {
          quantity: { units: '125', scale: 1 },
          costBasis: { code: 'USD', scale: 2, minor: '112500' },
          purchasedOn: '2025-03-04',
        },
      ],
    });
  });

  it("rounds a tax lot's computed cost basis to the cent", () => {
    const lot = {
      institution_lot_id: null,
      original_purchase_datetime: null,
      quantity: 12.5,
      purchase_price: 45.015,
      cost_basis: 562.6875,
      current_value: null,
      position_type: HoldingTaxLotPositionType.Long,
    };
    expect(plaidPosition(holding({ tax_lots: [lot] }), usd).taxLots).toEqual([
      {
        quantity: { units: '125', scale: 1 },
        costBasis: { code: 'USD', scale: 2, minor: '56269' },
        purchasedOn: null,
      },
    ]);
  });

  it('keeps no tax lots when one lot has no quantity, rather than losing the position', () => {
    const lot = {
      institution_lot_id: null,
      original_purchase_datetime: null,
      quantity: null,
      purchase_price: null,
      cost_basis: null,
      current_value: null,
      position_type: null,
    };
    expect(plaidPosition(holding({ tax_lots: [lot] }), usd).taxLots).toEqual(
      [],
    );
  });

  it('parses what Plaid printed, exponent form included, with no float maths', () => {
    expect(plaidPosition(holding({ quantity: 9.5e-7 }), usd).quantity).toEqual({
      units: '95',
      scale: 8,
    });
    // A computed double keeps the digits it prints as, inside money's limit.
    expect(exactMoney(1234.5678, 'USD', usd)).toEqual({
      code: 'USD',
      scale: 4,
      minor: '12345678',
    });
    expect(() => exactMoney(0.1 + 0.2, 'USD', usd)).toThrow(
      'financial-precision-loss',
    );
    expect(() => exactMoney(1, 'EUR', usd)).toThrow('unsupported-currency');
  });

  it('flips the cash sign of activity on the integer, not the float', () => {
    expect(
      plaidActivity(activity({ amount: 1234.5678, fees: 1.5 }), usd),
    ).toMatchObject({
      amount: { code: 'USD', scale: 4, minor: '-12345678' },
      fees: { code: 'USD', scale: 2, minor: '150' },
    });
    expect(plaidActivity(activity({ amount: 0 }), usd).amount.minor).toBe('0');
  });

  it('maps activity types it does not know to other, keeping the subtype', () => {
    // A type newer than this SDK, as a stored record could carry.
    const novel: PlaidActivityInput = JSON.parse(
      JSON.stringify({ ...activity(), type: 'novel' }),
    );
    expect(plaidActivity(novel, usd)).toMatchObject({
      type: 'other',
      subtype: 'buy',
    });
  });

  it('reads a security without a type or close price', () => {
    expect(
      plaidSecurity(security({ type: null, close_price: null })),
    ).toMatchObject({ type: 'other', closePrice: null });
    expect(
      plaidSecurity(security({ iso_currency_code: null })).closePrice,
    ).toBeNull();
    expect(plaidSecurity(security())).toEqual({
      externalId: 'sec-fund',
      name: 'Fixture Index Fund',
      ticker: 'FIXT',
      figi: null,
      type: 'mutual fund',
      subtype: null,
      isCashEquivalent: false,
      closePrice: { code: 'USD', units: '10125', scale: 2 },
      closePriceAsOf: '2026-12-10',
    });
  });
});
