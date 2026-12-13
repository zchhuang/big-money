import { randomBytes } from 'node:crypto';

import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createVault } from '#plaid/vault';
import { addPerson, createOwnerTables } from '#profiles/testing';

import type { Observation, Source } from './models';
import { addFirstSeen, applyFinancialSchema, dropFirstSeen } from './schema';
import { createFinancialStore } from './store';

// When each canonical transaction first arrived (docs/big-money/
// FINANCIAL_DATA.md, When a transaction first arrived): set once, read by
// alerts to find what is new without opening every payload.
const currency = { code: 'USD', scale: 2 };
const source: Source = { provider: 'plaid', connectionId: 'sandbox-item-1' };
const vault = createVault(randomBytes(32));
const T0 = Date.parse('2026-12-01T12:00:00Z');
let db: Database.Database;
let store: ReturnType<typeof createFinancialStore>;
let accountId: string;

function observation(patch: Partial<Observation> = {}): Observation {
  return {
    externalId: 'purchase-1',
    sourceAccountId: 'account-1',
    accountId,
    version: 1,
    observedAt: '2026-12-01T12:00:00Z',
    date: '2026-12-01',
    amount: { ...currency, minor: '-1299' },
    description: 'Fixture merchant',
    status: 'posted',
    verification: 'verified',
    raw: { source: 'fixture' },
    ...patch,
  };
}

function at(ms: number) {
  vi.setSystemTime(ms);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  at(T0);
  db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  createOwnerTables(db);
  addPerson(db, 'user-a', 'profile-a', ['budget-a']);
  addPerson(db, 'user-b', 'profile-b', ['budget-b']);
  applyFinancialSchema(db);
  store = createFinancialStore(db, vault, 'profile-a');
  accountId = store.registerAccount(source, 'account-1', {
    name: 'Fixture Checking',
    type: 'bank',
    currency,
  }).id;
});
afterEach(() => {
  db.close();
  vi.useRealTimers();
});

describe('when a transaction first arrived', () => {
  it('is set when it is created and kept through later versions', () => {
    const [created] = store.ingest(source, [
      observation({ status: 'pending', externalId: 'pending-1' }),
    ]);
    at(T0 + 60_000);
    // Posted under a new id, replacing the pending one: the same charge.
    const [posted] = store.ingest(source, [
      observation({
        externalId: 'posted-1',
        replacesExternalId: 'pending-1',
        version: 2,
        amount: { ...currency, minor: '-1499' },
      }),
    ]);
    expect(created.outcome).toBe('created');
    expect(posted.id).toBe(created.id);

    const since = store.transactionsFirstSeenSince(
      new Date(T0 - 1).toISOString(),
    );
    expect(since).toHaveLength(1);
    expect(since[0].firstSeenAt).toBe(new Date(T0).toISOString());
    // The latest version, as every other read returns it.
    expect(since[0].value.amount.minor).toBe('-1499');
    expect(since[0].value.status).toBe('posted');
  });

  it('lists only what arrived after the time asked for', () => {
    store.ingest(source, [observation({ externalId: 'early' })]);
    at(T0 + 3_600_000);
    store.ingest(source, [observation({ externalId: 'late', version: 2 })]);

    const after = store.transactionsFirstSeenSince(
      new Date(T0 + 1).toISOString(),
    );
    expect(after.map(row => row.value.date)).toHaveLength(1);
    expect(after[0].firstSeenAt).toBe(new Date(T0 + 3_600_000).toISOString());
  });

  it("never lists or reads another profile's transactions", () => {
    const other = createFinancialStore(db, vault, 'profile-b');
    const otherAccount = other.registerAccount(source, 'account-1', {
      name: 'Other Checking',
      type: 'bank',
      currency,
    }).id;
    const [theirs] = other.ingest(source, [
      observation({ accountId: otherAccount }),
    ]);
    const [mine] = store.ingest(source, [observation()]);

    const since = new Date(T0 - 1).toISOString();
    expect(
      store.transactionsFirstSeenSince(since).map(row => row.value.id),
    ).toEqual([mine.id]);
    expect(
      store.transactionsById([mine.id, theirs.id]).map(value => value.id),
    ).toEqual([mine.id]);
  });
});

describe('the first-seen migration', () => {
  it('dates existing rows to the migration, so history is never new, and goes down and up again', () => {
    store.ingest(source, [observation()]);
    dropFirstSeen(db);
    dropFirstSeen(db);
    expect(columns()).not.toContain('first_seen_at');

    at(T0 + 86_400_000);
    addFirstSeen(db);
    addFirstSeen(db);
    expect(columns()).toContain('first_seen_at');
    expect(
      db.prepare('SELECT first_seen_at FROM financial_transactions').all(),
    ).toEqual([{ first_seen_at: new Date(T0 + 86_400_000).toISOString() }]);
  });
});

function columns() {
  return db
    .prepare<[], { name: string }>(
      "SELECT name FROM pragma_table_info('financial_transactions')",
    )
    .all()
    .map(column => column.name);
}
