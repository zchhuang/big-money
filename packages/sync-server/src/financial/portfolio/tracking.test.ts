import { randomBytes } from 'node:crypto';

import { spreadValuations } from '@actual-app/core/shared/wealth/spreadValuations';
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
// The fixture's index fund with no price, so its value is unknown.
function unpriced() {
  return FIXTURE_TAXABLE.map((position): SourcePosition =>
    position.securityExternalId === 'fx-index'
      ? { ...position, price: null, priceAsOf: null, value: null }
      : position,
  );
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
  store.mapAccount(taxable(), 'budget-a', 'actual-brokerage', null, {
    offBudget: true,
  });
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
    // The opening's month, with no change since: a row of 0, never added.
    expect(
      valuations?.map(v => [v.month, v.transaction.amount, v.incomplete]),
    ).toEqual([['2026-12', 0, undefined]]);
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

  it("sets a month back to 0 when a later read returns to the previous month's close", () => {
    // December closes at the fixture's value; January rises, then a later
    // January read returns to it.
    readAgain(
      2,
      '2027-01-14T12:00:00Z',
      repriced('10225', '2027-01-14', '127813'),
    );
    expect(
      plan().valuations?.map(v => [v.month, v.transaction.amount]),
    ).toEqual([
      ['2026-12', 0],
      ['2027-01', 1250],
    ]);
    readAgain(3, '2027-01-20T12:00:00Z');
    const { valuations, balances } = plan();
    // January is planned at 0, so the +12.50 row written for it is set back.
    expect(valuations?.map(v => [v.month, v.transaction.amount])).toEqual([
      ['2026-12', 0],
      ['2027-01', 0],
    ]);
    expect(balances?.[0].bankBalance).toBe(327577);
  });

  it('sets a written month no longer in the history back to 0', () => {
    store.acknowledgeLedger('budget-a', {
      transactions: [],
      removals: [],
      valuations: [
        {
          financialAccountId: taxable(),
          month: '2026-10',
          actualTransactionId: 'row-october',
        },
      ],
    });
    expect(
      plan().valuations?.map(v => [
        v.month,
        v.actualTransactionId,
        v.transaction.date,
        v.transaction.amount,
      ]),
    ).toEqual([
      ['2026-10', 'row-october', '2026-10-01', 0],
      ['2026-12', null, '2026-12-11', 0],
    ]);
  });

  it('holds a month with no fully valued read, and leaves the balance unknown, until the price arrives', () => {
    // January: the index fund has no price, so it would count as $0.
    readAgain(2, '2027-01-05T12:00:00Z', unpriced());
    const waiting = plan();
    expect(
      waiting.valuations?.map(v => [
        v.month,
        v.transaction.amount,
        v.incomplete,
      ]),
    ).toEqual([
      ['2026-12', 0, undefined],
      ['2027-01', 0, true],
    ]);
    expect(waiting.balances?.[0]).toEqual({
      account: 'actual-brokerage',
      bankBalance: null,
      asOf: null,
      unavailable: [
        { financialAccountId: taxable(), reason: 'value-incomplete' },
      ],
    });
    // The price arrives at 101.00: January's change is the market's only.
    readAgain(
      3,
      '2027-01-06T12:00:00Z',
      repriced('10100', '2027-01-06', '126250'),
    );
    const known = plan();
    expect(
      known.valuations?.map(v => [v.month, v.transaction.amount, v.incomplete]),
    ).toEqual([
      ['2026-12', 0, undefined],
      // 12.5 × (101.00 − 101.25).
      ['2027-01', -313, undefined],
    ]);
    expect(known.balances?.[0].bankBalance).toBe(327577 - 313);
  });

  it('keeps a complete read over a later incomplete one the same day, so a month is never counted twice', () => {
    // December closes at the first read; January 31 reads 101.75 at
    // 10:00, then the price is missing at 20:00; February reads 102.25.
    readAgain(
      2,
      '2027-01-31T10:00:00Z',
      repriced('10175', '2027-01-31', '127188'),
    );
    readAgain(3, '2027-01-31T20:00:00Z', unpriced());
    const january = plan();
    // January keeps the 10:00 read: +6.25 (12.5 × 0.50), not held.
    expect(
      january.valuations?.map(v => [
        v.month,
        v.transaction.amount,
        v.incomplete,
      ]),
    ).toEqual([
      ['2026-12', 0, undefined],
      ['2027-01', 625, undefined],
    ]);
    expect(january.balances?.[0].bankBalance).toBe(327577 + 625);
    readAgain(
      4,
      '2027-02-03T12:00:00Z',
      repriced('10225', '2027-02-03', '127813'),
    );
    // February is measured from January's close: +6.25 again, not +12.50.
    const { valuations, balances } = plan();
    expect(valuations?.map(v => [v.month, v.transaction.amount])).toEqual([
      ['2026-12', 0],
      ['2027-01', 625],
      ['2027-02', 625],
    ]);
    expect(balances?.[0].bankBalance).toBe(327577 + 1250);
  });

  it('writes a past month with no complete read as 0, its change folded into the next', () => {
    readAgain(2, '2027-01-05T12:00:00Z', unpriced());
    readAgain(
      3,
      '2027-02-03T12:00:00Z',
      repriced('10225', '2027-02-03', '127813'),
    );
    expect(
      plan().valuations?.map(v => [
        v.month,
        v.transaction.amount,
        v.incomplete,
      ]),
    ).toEqual([
      ['2026-12', 0, undefined],
      // Never held once it is past: there is no price left to wait for.
      ['2027-01', 0, undefined],
      // 12.5 × (102.25 − 101.25), from December's close.
      ['2027-02', 1250, undefined],
    ]);
  });

  it('adds up to the last complete read, after every read, over random reads', () => {
    // A seeded generator, so a failure can be replayed.
    for (const seed of [1, 7, 42, 1234, 99991]) {
      db.close();
      db = new Database(':memory:');
      db.pragma('foreign_keys = ON');
      createOwnerTables(db);
      addPerson(db, 'user-a', 'profile-a', ['budget-a']);
      applyFinancialSchema(db);
      store = createFinancialStore(db, vault, 'profile-a');
      store.ingestBatch(fixtureBrokerageBatch());
      store.mapAccount(taxable(), 'budget-a', 'actual-brokerage', null, {
        offBudget: true,
      });
      let state = seed;
      const random = () => {
        state = (state * 1103515245 + 12345) % 2 ** 31;
        return state / 2 ** 31;
      };
      // The budget as bank sync leaves it: the opening and each month's row,
      // with an incomplete month's row left as it is.
      const budget = new Map<string, number>();
      let opening = 0;
      let lastComplete = 327577;
      let at = Date.parse('2026-12-11T13:00:00Z');
      for (let version = 2; version < 40; version++) {
        // Sometimes the same day, sometimes days later.
        at +=
          random() < 0.4 ? 3 * 3600_000 : Math.ceil(random() * 9) * 86_400_000;
        const observedAt = new Date(at).toISOString();
        if (random() < 0.35) {
          readAgain(version, observedAt, unpriced());
        } else {
          const units = String(9500 + Math.floor(random() * 1000));
          readAgain(
            version,
            observedAt,
            repriced(
              units,
              observedAt.slice(0, 10),
              String(Math.round(Number(units) * 12.5)),
            ),
          );
          const { total } = store.portfolioAccount(taxable()).account;
          if (!total) throw new Error('a complete read has a total');
          lastComplete = Number(total.minor);
        }
        const { openings, valuations, balances } = plan();
        opening = openings?.[0].transaction.amount ?? opening;
        for (const v of valuations ?? []) {
          if (!v.incomplete) budget.set(v.month, v.transaction.amount);
        }
        const written =
          opening + [...budget.values()].reduce((a, b) => a + b, 0);
        expect([seed, version, written]).toEqual([seed, version, lastComplete]);
        const { bankBalance } = balances?.[0] ?? {};
        if (bankBalance !== null) {
          expect([seed, version, bankBalance]).toEqual([
            seed,
            version,
            lastComplete,
          ]);
        }
        // Only the latest month is ever held.
        expect(
          (valuations ?? []).slice(0, -1).filter(v => v.incomplete),
        ).toEqual([]);
      }
    }
  });

  it('sends the days that tell each monthly row apart exactly', () => {
    const reads: Array<[string, SourcePosition[]]> = [
      ['2026-12-28T21:00:00.000Z', repriced('12000', '2026-12-28', '600000')],
      ['2026-12-29T21:00:00.000Z', unpriced()],
      ['2026-12-30T21:00:00.000Z', repriced('13000', '2026-12-30', '650000')],
      ['2027-01-04T21:00:00.000Z', repriced('12500', '2027-01-04', '625000')],
      ['2027-01-05T21:00:00.000Z', repriced('12700', '2027-01-05', '635000')],
    ];
    reads.forEach(([at, positions], index) =>
      readAgain(index + 2, at, positions),
    );
    const id = taxable();
    const rows = (plan().valuations ?? [])
      .filter(entry => entry.financialAccountId === id)
      .map(({ transaction }) => ({
        account: 'actual-brokerage',
        imported_id: transaction.imported_id,
        date: transaction.date,
        amount: transaction.amount,
      }));
    const overview = store.portfolioOverview({ fileId: 'budget-a' });
    // Mapped accounts only, and never a day with a holding unpriced.
    expect(Object.keys(overview.dailyValues ?? {})).toEqual([id]);
    expect(overview.dailyValues?.[id].map(({ date }) => date)).not.toContain(
      '2026-12-29',
    );

    const { totals, wholeMoves } = spreadValuations(
      { totals: rows, startingRows: [], sourceRows: rows, today: '2027-01-05' },
      { portfolio: overview },
    );
    expect(wholeMoves.size).toBe(0);
    expect(
      totals.filter(({ amount }) => amount !== 0).map(({ date }) => date),
    ).toEqual(['2026-12-28', '2026-12-30', '2027-01-04', '2027-01-05']);
    const sum = (list: Array<{ amount: number }>) =>
      list.reduce((total, { amount }) => total + amount, 0);
    expect(sum(totals)).toBe(sum(rows));
  });
  it('has no rows, and an unknown balance, when no read valued every holding', () => {
    const other = createFinancialStore(db, vault, 'profile-b');
    other.ingestBatch(
      fixtureBrokerageBatch({
        holdings: [{ sourceAccountId: 'fx-taxable', positions: unpriced() }],
      }),
    );
    other.mapAccount(taxable(other), 'budget-b', 'actual-theirs', null, {
      offBudget: true,
    });
    const { openings, valuations, balances } = other.projection(
      'budget-b',
      'USD',
    );
    expect(openings).toEqual([]);
    expect(valuations).toEqual([]);
    expect(balances?.[0].unavailable).toEqual([
      { financialAccountId: taxable(other), reason: 'value-incomplete' },
    ]);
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
    store.mapAccount(roth, 'budget-a', 'actual-roth', null, {
      offBudget: true,
    });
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
    other.mapAccount(taxable(other), 'budget-b', 'actual-theirs', null, {
      offBudget: true,
    });
    expect(() => acknowledge('2026-12', 'row-x', other, 'budget-b')).toThrow(
      'financial-account-not-found',
    );
  });

  it('forgets the rows on unmapping, so mapping again finds them by import ID', () => {
    withChange();
    acknowledge('2026-12', 'row-december');
    store.unmapAccount(taxable(), 'budget-a');
    store.mapAccount(taxable(), 'budget-a', 'actual-brokerage', null, {
      offBudget: true,
    });
    expect(plan().valuations?.[0].actualTransactionId).toBeNull();
  });
});
