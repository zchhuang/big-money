import { randomBytes } from 'node:crypto';

import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createVault } from '#plaid/vault';
import { addPerson, createOwnerTables } from '#profiles/testing';

import type { AccountDefinition } from './models';
import { dropFormerHolderLinks } from './repository';
import { addLeftOut, applyFinancialSchema, dropLeftOut } from './schema';
import { createFinancialStore } from './store';

// docs/big-money/FINANCIAL_DATA.md, Adding an account by itself: which
// accounts nobody has decided about. Invented accounts, through the store.
const card: AccountDefinition = {
  name: 'Fixture Card',
  type: 'credit_card',
  currency: { code: 'USD', scale: 2 },
  fingerprint: 'fixture|ins-1|credit|credit card|1234',
};
const vault = createVault(randomBytes(32));
let db: Database.Database;
let ended: Set<string>;

function store(profileId = 'profile-a') {
  return createFinancialStore(db, vault, profileId, {
    isConnected: ({ connectionId }) => !ended.has(connectionId),
  });
}
function link(connectionId = 'conn', patch: Partial<AccountDefinition> = {}) {
  return store().registerAccount({ provider: 'plaid', connectionId }, 'card', {
    ...card,
    ...patch,
  }).id;
}
function listed(id: string, fileId = 'budget-a') {
  const account = store()
    .accountList(fileId)
    .find(entry => entry.id === id);
  return { leftOut: account?.leftOut, undecided: account?.undecided };
}
const open = { leftOut: false, undecided: true };
const out = { leftOut: true, undecided: false };
const settled = { leftOut: false, undecided: false };

beforeEach(() => {
  db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  createOwnerTables(db);
  addPerson(db, 'user-a', 'profile-a', ['budget-a', 'budget-a2']);
  addPerson(db, 'user-b', 'profile-b', ['budget-b']);
  applyFinancialSchema(db);
  ended = new Set();
});
afterEach(() => db.close());

describe('an account nobody decided about', () => {
  it('is undecided until it is mapped, and left out once unmapped', () => {
    const id = link();
    expect(listed(id)).toEqual(open);
    store().mapAccount(id, 'budget-a', 'actual-1', null);
    expect(listed(id)).toEqual(settled);
    store().unmapAccount(id, 'budget-a');
    expect(listed(id)).toEqual(out);
    store().mapAccount(id, 'budget-a', 'actual-1', null);
    expect(listed(id)).toEqual(settled);
  });

  it('is left out by "Don\'t import" though it was never mapped', () => {
    const id = link();
    store().unmapAccount(id, 'budget-a');
    store().unmapAccount(id, 'budget-a');
    expect(listed(id)).toEqual(out);
  });

  it('is decided in every budget of the profile by a choice in one', () => {
    const mapped = link('one');
    const refused = link('two', { fingerprint: undefined, name: 'Other' });
    store().mapAccount(mapped, 'budget-a2', 'actual-1', null);
    store().unmapAccount(refused, 'budget-a2');
    expect(listed(mapped)).toEqual(settled);
    expect(listed(refused)).toEqual(settled);
    // A deleted budget decides nothing.
    db.prepare("UPDATE files SET deleted=1 WHERE id='budget-a2'").run();
    expect(listed(mapped)).toEqual(open);
    expect(listed(refused)).toEqual(open);
  });

  it('is not undecided without a live connection that reports it', () => {
    const id = link('gone');
    ended.add('gone');
    expect(listed(id)).toEqual(settled);
  });

  it('keeps what was decided before it was linked again', () => {
    const before = link('old');
    store().unmapAccount(before, 'budget-a');
    ended.add('old');
    const after = link('new');
    expect(listed(after)).toEqual(settled);
    // Only likely the same one: not added unasked either.
    const maybe = link('newer', { name: 'Renamed Card' });
    expect(listed(maybe)).toEqual(settled);
  });

  it('adds it once: the second device and a late one are refused', () => {
    const id = link();
    const add = (actualId: string) =>
      store().mapAccount(id, 'budget-a', actualId, null, {
        onlyUndecided: true,
      });
    expect(add('actual-1').actualAccountId).toBe('actual-1');
    expect(() => add('actual-2')).toThrow('financial-account-decided');
    expect(store().account(id, 'budget-a').actualAccountId).toBe('actual-1');
    store().unmapAccount(id, 'budget-a');
    expect(() => add('actual-2')).toThrow('financial-account-decided');
    expect(listed(id)).toEqual(out);
  });

  it('stays left out when a preview is rolled back', () => {
    const id = link();
    store().unmapAccount(id, 'budget-a');
    store().previewMapping(id, 'budget-a', 'actual-1', null, 'USD');
    expect(listed(id)).toEqual(out);
  });

  it('forgets choices of a former holder of the budget', () => {
    const id = link();
    store().unmapAccount(id, 'budget-a');
    db.prepare("UPDATE files SET owner='user-b' WHERE id='budget-a'").run();
    dropFormerHolderLinks(db, 'budget-a');
    expect(
      db.prepare('SELECT * FROM financial_accounts_left_out').all(),
    ).toEqual([]);
  });

  it('migrates up twice and down twice', () => {
    addLeftOut(db);
    dropLeftOut(db);
    dropLeftOut(db);
    addLeftOut(db);
    expect(listed(link())).toEqual(open);
  });
});
