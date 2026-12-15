import { randomBytes } from 'node:crypto';

import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createVault } from '#plaid/vault';
import { addPerson, createOwnerTables } from '#profiles/testing';

import type { AccountDefinition } from './models';
import { applyFinancialSchema } from './schema';
import { createFinancialStore } from './store';

// docs/big-money/FINANCIAL_DATA.md, supersededBy and maybeSameAs. Invented
// loans, read through the real store as the app reads them.
const loan: AccountDefinition = {
  name: 'Fixture Loan',
  type: 'loan',
  currency: { code: 'USD', scale: 2 },
  fingerprint: 'fixture|ins-1|loan|student|1234',
};
const vault = createVault(randomBytes(32));
let db: Database.Database;
let ended: Set<string>;

function store(profileId = 'profile-a') {
  return createFinancialStore(db, vault, profileId, {
    isConnected: ({ connectionId }) => !ended.has(connectionId),
  });
}

function link(
  connectionId: string,
  patch: Partial<AccountDefinition> = {},
  { externalId = 'loan', profileId = 'profile-a' } = {},
) {
  return store(profileId).registerAccount(
    { provider: 'plaid', connectionId },
    externalId,
    { ...loan, ...patch },
  ).id;
}

function verdicts(fileId?: string) {
  return Object.fromEntries(
    store()
      .accountList(fileId)
      .map(({ id, supersededBy, maybeSameAs }) => [
        id,
        { supersededBy, maybeSameAs },
      ]),
  );
}
const nothing = { supersededBy: null, maybeSameAs: [] };

beforeEach(() => {
  db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  createOwnerTables(db);
  addPerson(db, 'user-a', 'profile-a', ['budget-a']);
  addPerson(db, 'user-b', 'profile-b', ['budget-b']);
  applyFinancialSchema(db);
  ended = new Set(['old']);
});
afterEach(() => db.close());

describe('a bank account linked again', () => {
  it('is superseded once its old link ended, and nothing names it', () => {
    const before = link('old');
    const after = link('new');
    expect(verdicts()).toEqual({
      [before]: { supersededBy: after, maybeSameAs: [] },
      [after]: nothing,
    });
    expect(JSON.stringify(store().accountList('budget-a'))).not.toMatch(
      /fingerprint|ins-1|1234/,
    );
  });

  it('is only a maybe when two ended logins could each be it', () => {
    ended.add('older');
    const oldest = link('older');
    const before = link('old');
    const after = link('new');
    const others = (...ids: string[]) => ({
      supersededBy: null,
      maybeSameAs: expect.toSatisfy(
        (list: string[]) => [...list].sort().join() === ids.sort().join(),
      ),
    });
    expect(verdicts()).toEqual({
      [oldest]: others(before, after),
      [before]: others(oldest, after),
      [after]: others(oldest, before),
    });
  });

  it.each<[string, Partial<AccountDefinition>]>([
    ['the names differ', { name: 'Another Loan' }],
    ['the new one has no last digits', { fingerprint: undefined }],
  ])('is only a maybe when %s', (_, patch) => {
    const before = link('old');
    const after = link('new', patch);
    expect(verdicts()).toEqual({
      [before]: { supersededBy: null, maybeSameAs: [after] },
      [after]: { supersededBy: null, maybeSameAs: [before] },
    });
  });

  it('is only a maybe while both links work', () => {
    ended.clear();
    const before = link('old');
    const after = link('new');
    expect(verdicts()[before]).toEqual({
      supersededBy: null,
      maybeSameAs: [after],
    });
  });

  it('is only a maybe when it could be either of two', () => {
    const before = link('old');
    const one = link('new');
    const two = link('new', {}, { externalId: 'loan-2' });
    expect(verdicts()[before]).toEqual({
      supersededBy: null,
      maybeSameAs: expect.arrayContaining([one, two]),
    });
  });

  it('is only a maybe when two old accounts could be it', () => {
    const one = link('old');
    const two = link('old', {}, { externalId: 'loan-2' });
    const after = link('new');
    expect(verdicts()).toEqual({
      [one]: { supersededBy: null, maybeSameAs: [after] },
      [two]: { supersededBy: null, maybeSameAs: [after] },
      [after]: {
        supersededBy: null,
        maybeSameAs: expect.arrayContaining([one, two]),
      },
    });
  });

  it('never merges two accounts the owner called different into one', () => {
    ended.clear();
    const one = link('old');
    const two = link('older');
    store().mapAccount(one, 'budget-a', 'actual-1', null);
    store().mapAccount(two, 'budget-a', 'actual-2', null, {
      confirmDistinct: one,
    });
    ended = new Set(['old', 'older']);
    const after = link('new');
    expect(verdicts()).toEqual({
      [one]: { supersededBy: null, maybeSameAs: [after] },
      [two]: { supersededBy: null, maybeSameAs: [after] },
      [after]: {
        supersededBy: null,
        maybeSameAs: expect.arrayContaining([one, two]),
      },
    });
  });

  it('is neither for an unlike account, or one the owner called different', () => {
    const before = link('old');
    link('other', { fingerprint: 'fixture|ins-1|loan|student|9999' });
    expect(verdicts()[before]).toEqual(nothing);

    const after = link('new');
    store().mapAccount(before, 'budget-a', 'actual-1', null);
    store().mapAccount(after, 'budget-a', 'actual-2', null, {
      confirmDistinct: before,
    });
    expect(verdicts()[before]).toEqual(nothing);
    expect(verdicts()[after]).toEqual(nothing);
  });

  it("never looks at another profile's accounts", () => {
    const mine = link('old');
    link('new', {}, { profileId: 'profile-b' });
    expect(verdicts()).toEqual({ [mine]: nothing });
  });
});
