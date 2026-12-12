import { randomBytes } from 'node:crypto';

import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { applyFinancialSchema } from '#financial/schema';
import { createFinancialStore } from '#financial/store';
import { createVault } from '#plaid/vault';
import { addPerson, createOwnerTables } from '#profiles/testing';

import type { SourcePosition } from './models';
import {
  FIXTURE_OBSERVED_AT,
  FIXTURE_SOURCE,
  FIXTURE_TAXABLE,
  fixtureBrokerageBatch,
} from './testing';

// The tracking account of an investment account (W5.1 M2): a Starting
// Balance for the first snapshot, then one row per month of change, adding
// up to the latest snapshot's total.
const usd = { code: 'USD', scale: 2 };
const vault = createVault(randomBytes(32));
let db: Database.Database;
let store: ReturnType<typeof createFinancialStore>;

function taxable(target = store) {
  return target.resolveAccount(FIXTURE_SOURCE, 'fx-taxable').id;
}
// The fixture's index fund at another price, on another day.
function repriced(units: string, priceAsOf: string, value: string) {
  return FIXTURE_TAXABLE.map((position): SourcePosition =>
    position.securityExternalId === 'fx-index'
      ? {
          ...position,
          price: { code: 'USD', units, scale: 2 },
          priceAsOf,
          value: { ...usd, minor: value },
        }
      : position,
  );
}
function readAgain(
  version: number,
  observedAt: string,
  positions = FIXTURE_TAXABLE,
) {
  store.ingestBatch(
    fixtureBrokerageBatch({
      version,
      observedAt,
      holdings: [{ sourceAccountId: 'fx-taxable', positions }],
    }),
  );
}
function plan(budget = 'budget-a') {
  return store.projection(budget, 'USD');
}

beforeEach(() => {
  db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  createOwnerTables(db);
  addPerson(db, 'user-a', 'profile-a', ['budget-a']);
  addPerson(db, 'user-b', 'profile-b', ['budget-b']);
  applyFinancialSchema(db);
  store = createFinancialStore(db, vault, 'profile-a');
  store.ingestBatch(fixtureBrokerageBatch());
  store.mapAccount(taxable(), 'budget-a', 'actual-brokerage', null);
});
afterEach(() => db.close());

describe('tracking account plan', () => {
  it("gives a mapped investment account a Starting Balance of its first snapshot, and the snapshot's total as its balance", () => {
    const { openings, valuations, balances } = plan();
    expect(openings).toEqual([
      {
        financialAccountId: taxable(),
        tracking: true,
        actualTransactionId: null,
        transaction: {
          account: 'actual-brokerage',
          date: '2026-12-11',
          amount: 327577,
          imported_id: `big-money:opening:${taxable()}`,
          imported_payee: 'Starting Balance',
          pending: false,
        },
      },
    ]);
    expect(valuations).toEqual([]);
    expect(balances).toEqual([
      {
        account: 'actual-brokerage',
        bankBalance: 327577,
        asOf: FIXTURE_OBSERVED_AT,
        unavailable: [],
      },
    ]);
  });

  it('adds one row per month of change, which with the opening add up to the latest total', () => {
    // December: the index fund rises to 102.25 (+12.50), then 102.00.
    readAgain(
      2,
      '2026-12-14T12:00:00Z',
      repriced('10225', '2026-12-14', '127813'),
    );
    readAgain(
      3,
      '2026-12-15T12:00:00Z',
      repriced('10200', '2026-12-15', '127500'),
    );
    // January: it falls to 100.00 (12.5 × 100 = 1,250.00).
    readAgain(
      4,
      '2027-01-05T12:00:00Z',
      repriced('10000', '2027-01-05', '125000'),
    );
    // February: unchanged, so no row.
    readAgain(
      5,
      '2027-02-02T12:00:00Z',
      repriced('10000', '2027-01-05', '125000'),
    );

    const { openings, valuations, balances } = plan();
    expect(
      valuations?.map(v => [v.month, v.transaction.date, v.transaction.amount]),
    ).toEqual([
      // 3,275.77 → 3,285.14 at the month's close (12.5 × 102.00).
      ['2026-12', '2026-12-15', 937],
      // → 3,260.14 (12.5 × 100.00).
      ['2027-01', '2027-01-05', -2500],
    ]);
    expect(valuations?.[0]).toMatchObject({
      financialAccountId: taxable(),
      actualTransactionId: null,
      transaction: {
        account: 'actual-brokerage',
        imported_id: `big-money:valuation:${taxable()}:2026-12`,
        imported_payee: 'Market value change',
        pending: false,
      },
    });
    expect(openings?.[0].transaction.amount).toBe(327577);
    const latest = 327577 + 937 - 2500;
    expect(balances?.[0].bankBalance).toBe(latest);
    // An identical read again changes nothing in the plan.
    const before = plan();
    readAgain(
      6,
      '2027-02-03T12:00:00Z',
      repriced('10000', '2027-01-05', '125000'),
    );
    expect(plan()).toEqual({
      ...before,
      balances: [{ ...before.balances?.[0], asOf: '2027-02-03T12:00:00Z' }],
    });
  });

  it('leaves out unmapped accounts, and says why an account has no balance', () => {
    const ira = store.resolveAccount(FIXTURE_SOURCE, 'fx-ira').id;
    expect(plan().openings?.map(o => o.financialAccountId)).toEqual([
      taxable(),
    ]);
    // An investment account no source has sent holdings for.
    store.ingestBatch(
      fixtureBrokerageBatch({
        version: 2,
        accounts: [
          ...fixtureBrokerageBatch().accounts,
          {
            externalId: 'fx-roth',
            definition: {
              name: 'Fixture Roth',
              type: 'investment',
              currency: usd,
            },
          },
        ],
      }),
    );
    const roth = store.resolveAccount(FIXTURE_SOURCE, 'fx-roth').id;
    store.mapAccount(roth, 'budget-a', 'actual-roth', null);
    expect(plan().balances).toContainEqual({
      account: 'actual-roth',
      bankBalance: null,
      asOf: null,
      unavailable: [{ financialAccountId: roth, reason: 'balance-unknown' }],
    });
    expect(plan().openings?.map(o => o.financialAccountId)).not.toContain(ira);
    expect(store.projection('budget-a', 'EUR').balances?.[0]).toMatchObject({
      bankBalance: null,
      unavailable: [
        { financialAccountId: taxable(), reason: 'currency-mismatch' },
      ],
    });
  });
});

describe('valuation row acknowledgements', () => {
  function withChange() {
    readAgain(
      2,
      '2026-12-14T12:00:00Z',
      repriced('10225', '2026-12-14', '127813'),
    );
  }
  function acknowledge(
    month: string,
    actualTransactionId: string,
    target = store,
    budget = 'budget-a',
  ) {
    target.acknowledgeLedger(budget, {
      transactions: [],
      removals: [],
      valuations: [
        { financialAccountId: taxable(), month, actualTransactionId },
      ],
    });
  }

  it('records the row holding a month, so the next plan names it, and the same pair again is harmless', () => {
    withChange();
    acknowledge('2026-12', 'row-december');
    acknowledge('2026-12', 'row-december');
    expect(plan().valuations?.[0].actualTransactionId).toBe('row-december');
  });

  it('refuses a second row for a month, a row that holds something else, and a malformed month', () => {
    withChange();
    acknowledge('2026-12', 'row-december');
    expect(() => acknowledge('2026-12', 'row-other')).toThrow(
      'financial-transaction-already-mapped',
    );
    store.acknowledgeLedger('budget-a', {
      transactions: [],
      removals: [],
      openings: [
        { financialAccountId: taxable(), actualTransactionId: 'row-opening' },
      ],
    });
    expect(() => acknowledge('2026-11', 'row-opening')).toThrow(
      'financial-transaction-already-mapped',
    );
    // Nor may the opening take a valuation's row.
    expect(() =>
      store.acknowledgeLedger('budget-a', {
        transactions: [],
        removals: [],
        openings: [
          {
            financialAccountId: taxable(),
            actualTransactionId: 'row-december',
          },
        ],
      }),
    ).toThrow('financial-transaction-already-mapped');
    expect(() => acknowledge('2026-13', 'row-x')).toThrow(
      'invalid-acknowledgement',
    );
    // Nothing of the refused requests was kept.
    expect(plan().valuations?.map(v => v.actualTransactionId)).toEqual([
      'row-december',
    ]);
  });

  it("refuses an unmapped account, and another profile's", () => {
    withChange();
    const ira = store.resolveAccount(FIXTURE_SOURCE, 'fx-ira').id;
    expect(() =>
      store.acknowledgeLedger('budget-a', {
        transactions: [],
        removals: [],
        valuations: [
          {
            financialAccountId: ira,
            month: '2026-12',
            actualTransactionId: 'row-x',
          },
        ],
      }),
    ).toThrow('financial-account-not-mapped');
    // The other profile has a brokerage of its own, mapped in its budget.
    const other = createFinancialStore(db, vault, 'profile-b');
    other.ingestBatch(fixtureBrokerageBatch());
    other.mapAccount(taxable(other), 'budget-b', 'actual-theirs', null);
    expect(() => acknowledge('2026-12', 'row-x', other, 'budget-b')).toThrow(
      'financial-account-not-found',
    );
  });

  it('forgets the rows on unmapping, so mapping again finds them by import ID', () => {
    withChange();
    acknowledge('2026-12', 'row-december');
    store.unmapAccount(taxable(), 'budget-a');
    store.mapAccount(taxable(), 'budget-a', 'actual-brokerage', null);
    expect(plan().valuations?.[0].actualTransactionId).toBeNull();
  });
});
