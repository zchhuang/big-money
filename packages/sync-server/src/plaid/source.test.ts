import { randomBytes } from 'node:crypto';

import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { applyFinancialSchema } from '#financial/schema';
import { createFinancialStore } from '#financial/store';
import { addPerson, createOwnerTables } from '#profiles/testing';

import type { FinancialRecord } from './models';
import { plaidSourceTransaction } from './normalize';
import { applyPlaidSchema } from './schema';
import { createPlaidIngestion, createPlaidSource } from './source';
import { createPlaidStore } from './store';
import { createVault } from './vault';

const key = randomBytes(32);
const profileId = 'profile-a';
const otherProfileId = 'profile-b';
const itemId = 'item-checking';
let db: Database.Database;
let store: ReturnType<typeof createPlaidStore>;
let ingest: ReturnType<typeof createPlaidIngestion>;

// Synthetic records shaped like the Plaid responses the store keeps. Built as
// plain JSON because that is what the vault returns when they are read back.
function accountRecord(
  id: string,
  patch: Record<string, unknown> = {},
): FinancialRecord {
  return JSON.parse(
    JSON.stringify({
      kind: 'account',
      id,
      accountId: id,
      data: {
        account_id: id,
        name: `Fixture ${id}`,
        type: 'depository',
        subtype: 'checking',
        balances: { iso_currency_code: 'USD', unofficial_currency_code: null },
        ...patch,
      },
    }),
  );
}
function transactionRecord(
  id: string,
  patch: Record<string, unknown> = {},
): FinancialRecord {
  return JSON.parse(
    JSON.stringify({
      kind: 'transaction',
      id,
      accountId: 'checking',
      data: {
        transaction_id: id,
        account_id: 'checking',
        date: '2026-11-11',
        amount: 12.99,
        name: 'Fixture merchant',
        iso_currency_code: 'USD',
        unofficial_currency_code: null,
        pending: false,
        ...patch,
      },
    }),
  );
}
function apply(records: FinancialRecord[], removed: string[] = []) {
  store.apply(
    profileId,
    itemId,
    store.item(profileId, itemId).revision,
    records,
    removed,
  );
}
function run(owner = profileId, item = itemId) {
  const result = ingest(owner, item);
  if (result.status !== 'ok') throw new Error(`failed: ${result.reason}`);
  return result;
}
function canonical(owner = profileId) {
  return createFinancialStore(db, createVault(key), owner).transactions();
}

beforeEach(() => {
  db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  createOwnerTables(db);
  addPerson(db, 'user-a', profileId);
  addPerson(db, 'user-b', otherProfileId);
  applyPlaidSchema(db);
  applyFinancialSchema(db);
  store = createPlaidStore(db, key, 'sandbox');
  ingest = createPlaidIngestion(db, key, store);
  store.saveItem(profileId, itemId, 'access-sandbox-fixture', {});
});
afterEach(() => db.close());

describe('Plaid source adapter', () => {
  it('turns stored records into canonical transactions with Actual sign and exact amounts', () => {
    apply([
      accountRecord('checking'),
      accountRecord('card', { type: 'credit' }),
      transactionRecord('coffee', { merchant_name: 'Fixture cafe' }),
      transactionRecord('paycheck', { amount: -2500.1 }),
    ]);
    const summary = run();
    expect(summary).toMatchObject({
      source: { provider: 'plaid', connectionId: itemId },
      accounts: 2,
      created: 2,
      rejected: [],
    });
    const byId = Object.fromEntries(canonical().map(tx => [tx.externalId, tx]));
    expect(byId.coffee).toMatchObject({
      amount: { code: 'USD', scale: 2, minor: '-1299' },
      description: 'Fixture cafe',
      status: 'posted',
    });
    expect(byId.paycheck.amount.minor).toBe('250010');
  });

  it('writes nothing when run again, including after a sync that changed nothing', () => {
    apply([accountRecord('checking'), transactionRecord('coffee')]);
    run();
    const first = canonical();
    expect(run()).toMatchObject({ created: 0, unchanged: 1 });
    apply([]); // A sync with no changes still advances the Item revision.
    expect(run()).toMatchObject({
      created: 0,
      updated: 0,
      unchanged: 1,
      removed: 0,
    });
    expect(canonical()).toEqual(first);
  });

  it('follows a pending charge to its posted version and a later source removal', () => {
    apply([
      accountRecord('checking'),
      transactionRecord('pending-coffee', { pending: true }),
      transactionRecord('lunch'),
    ]);
    run();
    apply(
      [
        transactionRecord('posted-coffee', {
          amount: 13.49,
          pending_transaction_id: 'pending-coffee',
        }),
      ],
      ['pending-coffee'],
    );
    expect(run()).toMatchObject({ updated: 1, removed: 0 });
    expect(canonical()).toHaveLength(2);
    apply([], ['lunch']);
    expect(run()).toMatchObject({ removed: 1 });
    const statuses = Object.fromEntries(
      canonical().map(tx => [tx.externalId, [tx.status, tx.amount.minor]]),
    );
    expect(statuses).toEqual({
      'posted-coffee': ['posted', '-1349'],
      lunch: ['removed', '-1299'],
    });
  });

  it('reports what it cannot normalize and still ingests the rest', () => {
    apply([
      accountRecord('checking'),
      accountRecord('euro', {
        balances: { iso_currency_code: 'EUR', unofficial_currency_code: null },
      }),
      transactionRecord('coffee'),
      transactionRecord('croissant', {
        account_id: 'euro',
        iso_currency_code: 'EUR',
      }),
      transactionRecord('foreign-on-usd', { iso_currency_code: 'CAD' }),
      transactionRecord('sub-cent', { amount: 1.001 }),
      transactionRecord('broken', { amount: 'twelve' }),
      transactionRecord('exponent', { amount: 1e21 }),
    ]);
    const summary = run();
    expect(summary.created).toBe(1);
    expect(summary.rejected).toEqual([
      { kind: 'account', externalId: 'euro', reason: 'unsupported-currency' },
      {
        kind: 'transaction',
        externalId: 'broken',
        reason: 'malformed-record',
      },
      {
        kind: 'transaction',
        externalId: 'croissant',
        reason: 'account-unavailable',
      },
      {
        kind: 'transaction',
        externalId: 'exponent',
        reason: 'invalid-financial-decimal',
      },
      {
        kind: 'transaction',
        externalId: 'foreign-on-usd',
        reason: 'financial-account-currency-mismatch',
      },
      {
        kind: 'transaction',
        externalId: 'sub-cent',
        reason: 'financial-precision-loss',
      },
    ]);
    expect(canonical().map(tx => tx.externalId)).toEqual(['coffee']);
  });

  it("refuses another user's Item and reads only the Item asked for", () => {
    apply([accountRecord('checking'), transactionRecord('coffee')]);
    store.saveItem(otherProfileId, 'item-other', 'access-sandbox-other', {});
    store.apply(otherProfileId, 'item-other', 0, [
      accountRecord('checking'),
      transactionRecord('other-user-purchase'),
    ]);
    expect(ingest(profileId, 'item-other')).toEqual({
      status: 'failed',
      source: null,
      reason: 'financial-ingestion-failed',
    });
    expect(canonical()).toEqual([]);
    expect(
      createPlaidSource(store, profileId, [itemId])
        .read()
        .map(batch => batch.source.connectionId),
    ).toEqual([itemId]);
    run();
    expect(canonical().map(tx => tx.externalId)).toEqual(['coffee']);
    expect(canonical(otherProfileId)).toEqual([]);
    run(otherProfileId, 'item-other');
    expect(canonical(otherProfileId).map(tx => tx.externalId)).toEqual([
      'other-user-purchase',
    ]);
  });
});

describe('Plaid source adapter after a record stops normalizing', () => {
  it.each([
    [
      'an amount that loses precision',
      () => apply([transactionRecord('coffee', { amount: 12.995 })]),
    ],
    [
      'its stored payload losing its transaction ID',
      () => apply([transactionRecord('coffee', { transaction_id: undefined })]),
    ],
    [
      'its account dropping out of a refresh',
      () =>
        store.apply(
          profileId,
          itemId,
          store.item(profileId, itemId).revision,
          [accountRecord('card', { type: 'credit' })],
          [],
          undefined,
          ['account'],
        ),
    ],
  ])('keeps an ingested transaction after %s', (_case, change) => {
    apply([accountRecord('checking'), transactionRecord('coffee')]);
    run();
    change();
    const summary = run();
    expect(summary.removed).toBe(0);
    expect(summary.rejected.map(r => r.externalId)).toContain('coffee');
    expect(canonical()).toMatchObject([
      { externalId: 'coffee', status: 'posted' },
    ]);
  });

  it.each([
    [
      'an account whose type changed',
      { type: 'credit' },
      'financial-account-definition-conflict',
    ],
    [
      'an account with an empty name',
      { name: '' },
      'invalid-financial-identifier',
    ],
  ])('rejects %s and keeps its transactions', (_case, patch, reason) => {
    apply([accountRecord('checking'), transactionRecord('coffee')]);
    run();
    apply([accountRecord('checking', patch), transactionRecord('lunch')]);
    const summary = run();
    expect(summary.rejected).toEqual([
      { kind: 'account', externalId: 'checking', reason },
      {
        kind: 'transaction',
        externalId: 'coffee',
        reason: 'financial-source-account-unavailable',
      },
      {
        kind: 'transaction',
        externalId: 'lunch',
        reason: 'financial-source-account-unavailable',
      },
    ]);
    expect(summary.removed).toBe(0);
    expect(canonical()).toMatchObject([
      { externalId: 'coffee', status: 'posted' },
    ]);
  });

  it('rejects a transaction the store refuses and ingests the rest of the Item', () => {
    apply([accountRecord('checking'), transactionRecord('coffee')]);
    run();
    apply([
      transactionRecord('bad-date', { date: '2026-13-40' }),
      transactionRecord('lunch'),
    ]);
    const summary = run();
    expect(summary.rejected).toEqual([
      {
        kind: 'transaction',
        externalId: 'bad-date',
        reason: 'invalid-financial-date',
      },
    ]);
    expect(canonical().map(tx => [tx.externalId, tx.status])).toEqual(
      expect.arrayContaining([
        ['coffee', 'posted'],
        ['lunch', 'posted'],
      ]),
    );
    expect(canonical()).toHaveLength(2);
  });
});

describe('Plaid normalization', () => {
  it("reverses Plaid's cash-flow sign and keeps the pending link and raw record", () => {
    const value = plaidSourceTransaction(
      {
        transaction_id: 'posted',
        account_id: 'source-account',
        date: '2026-11-11',
        datetime: null,
        amount: 12.99,
        name: 'Test',
        merchant_name: null,
        iso_currency_code: 'USD',
        unofficial_currency_code: null,
        pending: false,
        pending_transaction_id: 'pending',
      },
      { code: 'USD', scale: 2 },
    );
    expect(value.amount.minor).toBe('-1299');
    expect(value.replacesExternalId).toBe('pending');
    expect(value.raw).toMatchObject({ amount: 12.99 });
  });

  it.each([
    ['TRANSFER_OUT', 'TRANSFER_OUT_ACCOUNT_TRANSFER', true],
    ['TRANSFER_IN', 'TRANSFER_IN_ACCOUNT_TRANSFER', true],
    ['LOAN_PAYMENTS', 'LOAN_PAYMENTS_CREDIT_CARD_PAYMENT', true],
    ['LOAN_PAYMENTS', 'LOAN_PAYMENTS_MORTGAGE_PAYMENT', false],
    ['FOOD_AND_DRINK', 'FOOD_AND_DRINK_COFFEE', false],
  ])(
    'reads a %s / %s category as transfer hint %s',
    (primary, detailed, transferHint) => {
      const value = plaidSourceTransaction(
        {
          transaction_id: 'posted',
          account_id: 'source-account',
          date: '2026-11-11',
          datetime: null,
          amount: 12.99,
          name: 'Test',
          merchant_name: null,
          iso_currency_code: 'USD',
          unofficial_currency_code: null,
          pending: false,
          pending_transaction_id: null,
          personal_finance_category: { primary, detailed },
        },
        { code: 'USD', scale: 2 },
      );
      expect(value.transferHint).toBe(transferHint);
    },
  );
});

describe('Plaid counterparty', () => {
  function normalized(patch: Record<string, unknown>) {
    return plaidSourceTransaction(
      {
        transaction_id: 'posted',
        account_id: 'source-account',
        date: '2026-11-11',
        datetime: null,
        amount: 12.99,
        name: 'FIXTURE SHOP #12 RETURN',
        merchant_name: null,
        iso_currency_code: 'USD',
        unofficial_currency_code: null,
        pending: false,
        pending_transaction_id: null,
        ...patch,
      },
      { code: 'USD', scale: 2 },
    );
  }

  it("names the merchant, with Plaid's entity ID when it has one", () => {
    expect(
      normalized({
        merchant_name: 'Fixture Shop',
        merchant_entity_id: 'entity-fixture-shop',
      }).counterparty,
    ).toEqual({
      name: 'Fixture Shop',
      kind: 'merchant',
      entityId: 'entity-fixture-shop',
    });
    expect(normalized({ merchant_name: 'Fixture Shop' }).counterparty).toEqual({
      name: 'Fixture Shop',
      kind: 'merchant',
    });
  });

  it.each([
    ['FIXTURE SHOP #12 RETURN', true],
    ['Refund - Fixture Shop', true],
    ['FIXTURE SHOP CREDIT', undefined],
    ['INTEREST CREDIT', undefined],
    ['CASHBACK CREDIT', undefined],
    ['FIXTURE SHOP #12', undefined],
    ['Returnable bottles', undefined],
  ])("reads Plaid's name %s as refund hint %s", (name, refundHint) => {
    expect(normalized({ name, merchant_name: 'Fixture Shop' }).refundHint).toBe(
      refundHint,
    );
  });

  it("names no counterparty for money moving between the user's own accounts", () => {
    expect(
      normalized({
        merchant_name: 'Fixture Bank',
        personal_finance_category: {
          primary: 'TRANSFER_OUT',
          detailed: 'TRANSFER_OUT_ACCOUNT_TRANSFER',
        },
      }).counterparty,
    ).toBeUndefined();
    expect(
      normalized({
        merchant_name: 'Fixture Card',
        personal_finance_category: {
          primary: 'LOAN_PAYMENTS',
          detailed: 'LOAN_PAYMENTS_CREDIT_CARD_PAYMENT',
        },
      }).counterparty,
    ).toBeUndefined();
  });

  it('collapses runs of spaces in the merchant name', () => {
    expect(
      normalized({ merchant_name: '  Fixture   Shop ' }).counterparty,
    ).toEqual({ name: 'Fixture Shop', kind: 'merchant' });
  });

  it('refuses a stored row whose merchant entity is not a string', () => {
    apply([
      accountRecord('checking'),
      transactionRecord('numbered', { merchant_entity_id: 7 }),
    ]);
    expect(run().rejected).toEqual([
      {
        kind: 'transaction',
        externalId: 'numbered',
        reason: 'malformed-record',
      },
    ]);
  });

  it('names no counterparty when Plaid names no merchant', () => {
    expect(normalized({}).counterparty).toBeUndefined();
    expect(
      normalized({ merchant_name: null, merchant_entity_id: null })
        .counterparty,
    ).toBeUndefined();
  });

  it('gives a row stored before counterparties its merchant at the next refresh', () => {
    apply([
      accountRecord('checking'),
      transactionRecord('return', {
        amount: -40,
        merchant_name: 'Fixture Shop',
        merchant_entity_id: 'entity-fixture-shop',
      }),
    ]);
    // What an older server stored: the same observation without one.
    const [batch] = createPlaidSource(store, profileId, [itemId]).read();
    createFinancialStore(db, createVault(key), profileId).ingestBatch({
      ...batch,
      transactions: batch.transactions.map(
        ({ counterparty: _counterparty, ...rest }) => rest,
      ),
    });
    expect(canonical()[0].counterparty).toBeUndefined();

    // A refresh stores what Plaid sent again and raises the Item's revision.
    apply([]);
    const summary = run();
    expect(summary).toMatchObject({ rejected: [] });
    expect(canonical()[0].counterparty).toEqual({
      name: 'Fixture Shop',
      kind: 'merchant',
      entityId: 'entity-fixture-shop',
    });
  });
});

describe('Plaid balances', () => {
  function balances(patch: Record<string, unknown>) {
    return {
      iso_currency_code: 'USD',
      unofficial_currency_code: null,
      ...patch,
    };
  }
  function saved() {
    const financial = createFinancialStore(db, createVault(key), profileId);
    const names = new Map(financial.accounts().map(a => [a.id, a.name]));
    return Object.fromEntries(
      financial
        .balances()
        .map(b => [names.get(b.accountId), [b.current.minor, b.asOf]]),
    );
  }

  it('reads the current balance, as owed for cards and loans, with when the bank last updated it', () => {
    apply([
      accountRecord('checking', {
        balances: balances({
          current: 1234.56,
          last_updated_datetime: '2026-11-20T08:00:00Z',
        }),
      }),
      accountRecord('card', {
        type: 'credit',
        balances: balances({
          current: 200,
          last_updated_datetime: '2026-11-20T09:00:00Z',
        }),
      }),
      // Plaid's older brokerage type holds securities, valued elsewhere.
      accountRecord('broker', {
        type: 'brokerage',
        balances: balances({ current: 99.99 }),
      }),
      accountRecord('mortgage', {
        type: 'loan',
        balances: balances({
          current: 1000.5,
          last_updated_datetime: '2026-11-20T10:00:00Z',
        }),
      }),
    ]);
    expect(run().rejected).toEqual([]);
    expect(saved()).toEqual({
      'Fixture checking': ['123456', '2026-11-20T08:00:00Z'],
      'Fixture card': ['-20000', '2026-11-20T09:00:00Z'],
      'Fixture mortgage': ['-100050', '2026-11-20T10:00:00Z'],
    });
  });

  it('dates a balance by when it was stored when the bank gives no time, and has none when the bank reports none', () => {
    apply([
      accountRecord('checking', { balances: balances({ current: 10 }) }),
      accountRecord('savings', { balances: balances({ current: null }) }),
    ]);
    run();
    const result = saved();
    expect(Object.keys(result)).toEqual(['Fixture checking']);
    expect(result['Fixture checking'][0]).toBe('1000');
    expect(Number.isNaN(Date.parse(result['Fixture checking'][1]))).toBe(false);
  });

  it('reports a balance it cannot read exactly and still imports the account', () => {
    apply([
      accountRecord('checking', { balances: balances({ current: 1.005 }) }),
      transactionRecord('coffee'),
    ]);
    const summary = run();
    expect(summary).toMatchObject({ accounts: 1, created: 1 });
    expect(summary.rejected).toEqual([
      {
        kind: 'balance',
        externalId: 'checking',
        reason: 'financial-precision-loss',
      },
    ]);
    expect(saved()).toEqual({});
  });
});

describe('Plaid source adapter and when each account was last collected', () => {
  function collections() {
    return Object.fromEntries(
      createFinancialStore(db, createVault(key), profileId)
        .accountList()
        .map(account => [account.name, account.collections]),
    );
  }
  function readAccounts(records: FinancialRecord[]) {
    store.apply(
      profileId,
      itemId,
      store.item(profileId, itemId).revision,
      records,
      [],
      undefined,
      ['account'],
    );
  }

  it('flags only the account an accounts read stopped returning', () => {
    readAccounts([accountRecord('checking'), accountRecord('savings')]);
    run();
    readAccounts([accountRecord('checking')]);
    run();
    const listed = collections();
    expect(listed['Fixture checking']).toEqual([
      expect.objectContaining({ connectionId: itemId, missing: false }),
    ]);
    expect(listed['Fixture savings']).toEqual([
      expect.objectContaining({ connectionId: itemId, missing: true }),
    ]);
  });

  it('keeps the date of the last accounts read when another read re-sends the accounts', () => {
    readAccounts([accountRecord('checking')]);
    // When the accounts read stored it, set apart from any later batch.
    const fetched = '2026-11-01T00:00:00.000Z';
    db.prepare(
      "UPDATE plaid_records SET updated_at=? WHERE kind='account'",
    ).run(fetched);
    run();
    const [before] = collections()['Fixture checking'];
    expect(before.seenAt).toBe(fetched);
    // A transactions read later re-sends the stored account in its batch.
    apply([transactionRecord('coffee')]);
    run();
    expect(collections()['Fixture checking']).toEqual([
      { ...before, missing: false },
    ]);
  });
});

describe('Plaid account fingerprints', () => {
  const budget = 'budget-a';
  const relinkedItem = 'item-relinked';
  function financial() {
    return createFinancialStore(db, createVault(key), profileId);
  }
  function applyTo(item: string, records: FinancialRecord[]) {
    store.apply(
      profileId,
      item,
      store.item(profileId, item).revision,
      records,
      [],
    );
  }
  // One budget, the first Item's checking mapped into it, and the same bank
  // linked again as a second Item.
  function link(secondMask: string | null, firstMask: string | null = '1234') {
    db.prepare('INSERT INTO files(id, owner) VALUES (?, ?)').run(
      budget,
      'user-a',
    );
    store.saveItem(profileId, itemId, 'access-sandbox-fixture', {
      institution_id: 'ins_1',
    });
    store.saveItem(profileId, relinkedItem, 'access-sandbox-relinked', {
      institution_id: 'ins_1',
    });
    applyTo(itemId, [accountRecord('checking', { mask: firstMask })]);
    applyTo(relinkedItem, [accountRecord('checking-2', { mask: secondMask })]);
    run(profileId, itemId);
    run(profileId, relinkedItem);
    const [first, second] = financial()
      .accountList(budget)
      .sort((a, b) =>
        a.connections[0].connectionId === itemId
          ? -1
          : b.connections[0].connectionId === itemId
            ? 1
            : 0,
      );
    financial().mapAccount(first.id, budget, 'actual-checking', null);
    return { first, second };
  }
  function looksLike(id: string) {
    return financial()
      .accountList(budget)
      .find(a => a.id === id)?.looksLike;
  }

  it("names the mapped account a re-linked Item's account looks like: same institution, type, subtype and mask", () => {
    const { first, second } = link('1234');
    expect(looksLike(second.id)).toBe(first.id);
    expect(looksLike(first.id)).toBeNull();
  });

  it('names none for another mask', () => {
    expect(looksLike(link('5678').second.id)).toBeNull();
  });

  it('names none when the bank sends no mask', () => {
    expect(looksLike(link(null, null).second.id)).toBeNull();
  });

  it('gives an account stored before fingerprints its fingerprint at the next refresh', () => {
    db.prepare('INSERT INTO files(id, owner) VALUES (?, ?)').run(
      budget,
      'user-a',
    );
    // Stored by a server that sent no fingerprint: the Item had no
    // institution recorded.
    applyTo(itemId, [accountRecord('checking', { mask: '1234' })]);
    run(profileId, itemId);
    const [first] = financial().accountList(budget);
    financial().mapAccount(first.id, budget, 'actual-checking', null);
    store.saveItem(profileId, itemId, 'access-sandbox-fixture', {
      institution_id: 'ins_1',
    });
    applyTo(itemId, [
      accountRecord('checking', { mask: '1234', name: 'Renamed' }),
    ]);
    run(profileId, itemId);
    store.saveItem(profileId, relinkedItem, 'access-sandbox-relinked', {
      institution_id: 'ins_1',
    });
    applyTo(relinkedItem, [accountRecord('checking-2', { mask: '1234' })]);
    run(profileId, relinkedItem);
    const second = financial()
      .accountList(budget)
      .find(a => a.id !== first.id)!;
    expect(looksLike(second.id)).toBe(first.id);
  });
});
