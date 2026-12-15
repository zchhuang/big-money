import { randomBytes } from 'node:crypto';

import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createVault } from '#plaid/vault';
import { addPerson, createOwnerTables } from '#profiles/testing';

import type { AccountBalance, Source } from './models';
import { fixtureBrokerageBatch } from './portfolio/testing';
import {
  addBalanceHistory,
  applyFinancialSchema,
  dropBalanceHistory,
} from './schema';
import { createFinancialStore } from './store';

// docs/big-money/FINANCIAL_DATA.md, Balance history.
const currency = { code: 'USD', scale: 2 };
const source: Source = { provider: 'plaid', connectionId: 'item-1' };
const vault = createVault(randomBytes(32));
let db: Database.Database;
let store: ReturnType<typeof createFinancialStore>;

function owed(minor: string, asOf: string): AccountBalance {
  return { current: { ...currency, minor }, asOf };
}

function report(
  version: number,
  balance: AccountBalance | null | undefined,
  { into = store, from = source, externalId = 'loan-1' } = {},
) {
  return into.ingestBatch({
    source: from,
    version,
    observedAt: '2026-12-15T12:00:00Z',
    accounts: [
      {
        externalId,
        definition: { name: 'Fixture Loan', type: 'loan', currency },
        balance,
      },
    ],
    transactions: [],
    coverage: { kind: 'full' },
    rejected: [],
  });
}

function days(from = store) {
  return from.balanceHistory().map(({ day, current }) => [day, current.minor]);
}

beforeEach(() => {
  db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  createOwnerTables(db);
  addPerson(db, 'user-a', 'profile-a', ['budget-a']);
  addPerson(db, 'user-b', 'profile-b', ['budget-b']);
  applyFinancialSchema(db);
  store = createFinancialStore(db, vault, 'profile-a');
});
afterEach(() => db.close());

describe('balance history', () => {
  it('keeps each day a balance is dated, and the last reading of a day', () => {
    report(1, owed('-500000', '2026-12-01T08:00:00Z'));
    report(2, owed('-480000', '2026-12-02T08:00:00Z'));
    report(3, owed('-470000', '2026-12-02T20:00:00Z'));
    report(3, owed('-470000', '2026-12-02T20:00:00Z'));

    expect(days()).toEqual([
      ['2026-12-01', '-500000'],
      ['2026-12-02', '-470000'],
    ]);
    // The latest balance is still the only one the ledger plan reads.
    expect(store.balances()).toHaveLength(1);
  });

  it('never lets an older batch replace a day, but records a day only it knows', () => {
    report(5, owed('-470000', '2026-12-02T20:00:00Z'));
    report(4, owed('-999999', '2026-12-02T08:00:00Z'));
    report(3, owed('-500000', '2026-12-01T08:00:00Z'));

    expect(days()).toEqual([
      ['2026-12-01', '-500000'],
      ['2026-12-02', '-470000'],
    ]);
  });

  it('dates a balance by its UTC day, whatever offset the bank sent', () => {
    report(1, owed('-500000', '2026-12-01T22:00:00-08:00'));
    expect(days()).toEqual([['2026-12-02', '-500000']]);
  });

  it('keeps the past when the source stops reporting or sends a bad balance', () => {
    report(1, owed('-500000', '2026-12-01T08:00:00Z'));
    report(2, null);
    report(3, undefined);
    const { rejected } = report(4, owed('-1', 'not a time'));

    expect(rejected).toMatchObject([{ kind: 'balance' }]);
    expect(store.balances()).toEqual([]);
    expect(days()).toEqual([['2026-12-01', '-500000']]);
  });

  it('takes the reading updated last when two connections report a day', () => {
    report(1, owed('-500000', '2026-12-01T08:00:00Z'));
    const { id } = store.registerAccount(source, 'loan-1', {
      name: 'Fixture Loan',
      type: 'loan',
      currency,
    });
    const other: Source = { provider: 'plaid', connectionId: 'item-0' };
    store.registerAccount(
      other,
      'loan-x',
      { name: 'Fixture Loan', type: 'loan', currency },
      id,
    );
    report(1, owed('-490000', '2026-12-01T18:00:00Z'), {
      from: other,
      externalId: 'loan-x',
    });

    expect(days()).toEqual([['2026-12-01', '-490000']]);
  });

  it("is sealed, and never shows another profile's balances", () => {
    const theirs = createFinancialStore(db, vault, 'profile-b');
    report(1, owed('-500000', '2026-12-01T08:00:00Z'));
    report(1, owed('-123456', '2026-12-01T08:00:00Z'), { into: theirs });

    expect(days()).toEqual([['2026-12-01', '-500000']]);
    expect(days(theirs)).toEqual([['2026-12-01', '-123456']]);
    expect(
      JSON.stringify(
        db.prepare('SELECT * FROM financial_balance_history').all(),
      ),
    ).not.toMatch(/500000|123456/);
  });

  it('is deleted with its account', () => {
    report(1, owed('-500000', '2026-12-01T08:00:00Z'));
    expect(days()).toHaveLength(1);
    db.prepare('DELETE FROM financial_accounts').run();
    expect(db.prepare('SELECT * FROM financial_balance_history').all()).toEqual(
      [],
    );
  });

  it('leaves investment accounts to their holdings, keeping the latest balance', () => {
    store.ingestBatch(fixtureBrokerageBatch());
    expect(store.balances()).toHaveLength(2);
    expect(days()).toEqual([]);
  });

  it('migrates up, down and up again, twice each', () => {
    dropBalanceHistory(db);
    dropBalanceHistory(db);
    addBalanceHistory(db);
    report(1, owed('-500000', '2026-12-01T08:00:00Z'));
    addBalanceHistory(db);
    expect(days()).toEqual([['2026-12-01', '-500000']]);
  });
});
