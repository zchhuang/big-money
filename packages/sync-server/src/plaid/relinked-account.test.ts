import { randomBytes } from 'node:crypto';

import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { applyFinancialSchema } from '#financial/schema';
import { createFinancialStore } from '#financial/store';
import { addPerson, createOwnerTables } from '#profiles/testing';

import type { FinancialRecord } from './models';
import { applyPlaidSchema } from './schema';
import { createPlaidIngestion } from './source';
import { createPlaidStore, plaidConnectionCheck } from './store';
import { createVault } from './vault';

// A loan linked through Plaid, disconnected and linked again, as app.ts wires
// the two modules. Invented data.
const key = randomBytes(32);
const profileId = 'profile-a';
let db: Database.Database;
let plaid: ReturnType<typeof createPlaidStore>;

function linkLoan(itemId: string, ids = [`loan-${itemId}`]) {
  plaid.saveItem(profileId, itemId, 'access-sandbox-fixture', {
    institution_id: 'ins_fixture',
  });
  readLoans(itemId, ids);
}

/** What one refresh of the connection reports: these loans, all alike. */
function readLoans(itemId: string, ids: string[]) {
  const records = ids.map((id): FinancialRecord =>
    JSON.parse(
      JSON.stringify({
        kind: 'account',
        id,
        accountId: id,
        data: {
          account_id: id,
          name: 'Fixture Loan',
          mask: '1234',
          type: 'loan',
          subtype: 'student',
          balances: {
            current: 4800,
            iso_currency_code: 'USD',
            unofficial_currency_code: null,
          },
        },
      }),
    ),
  );
  plaid.apply(
    profileId,
    itemId,
    plaid.item(profileId, itemId).revision,
    records,
    [],
    undefined,
    ['account'],
  );
  createPlaidIngestion(db, key, plaid)(profileId, itemId);
}

function loans() {
  return Object.fromEntries(
    createFinancialStore(db, createVault(key), profileId, {
      isConnected: plaidConnectionCheck(db, profileId),
    })
      .accountList()
      .map(({ id, connections, supersededBy, maybeSameAs }) => [
        connections[0].connectionId,
        { id, supersededBy, maybeSameAs },
      ]),
  );
}

beforeEach(() => {
  db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  createOwnerTables(db);
  addPerson(db, 'user-a', profileId);
  applyPlaidSchema(db);
  applyFinancialSchema(db);
  plaid = createPlaidStore(db, key, 'sandbox');
});
afterEach(() => db.close());

describe('a loan linked again', () => {
  it('is only a maybe until its old connection is removed, then superseded', () => {
    linkLoan('item-old');
    linkLoan('item-new');
    let now = loans();
    expect(now['item-old']).toMatchObject({
      supersededBy: null,
      maybeSameAs: [now['item-new'].id],
    });

    plaid.remove(profileId, 'item-old');
    now = loans();
    expect(now['item-old']).toMatchObject({
      supersededBy: now['item-new'].id,
      maybeSameAs: [],
    });
    expect(now['item-new']).toMatchObject({
      supersededBy: null,
      maybeSameAs: [],
    });
  });

  it('is only a maybe when one connection reported both and drops one', () => {
    linkLoan('item-both', ['one', 'two']);
    readLoans('item-both', ['two']);
    const verdicts = createFinancialStore(db, createVault(key), profileId, {
      isConnected: plaidConnectionCheck(db, profileId),
    })
      .accountList()
      .map(account => account.supersededBy);
    expect(verdicts).toEqual([null, null]);
  });
});

describe('plaidConnectionCheck', () => {
  it("knows this profile's connections, and leaves other sources alone", () => {
    linkLoan('item-old');
    const item = { provider: 'plaid', connectionId: 'item-old' };
    expect(plaidConnectionCheck(db, profileId)(item)).toBe(true);
    expect(plaidConnectionCheck(db, 'profile-b')(item)).toBe(false);
    expect(
      plaidConnectionCheck(db, profileId)({ ...item, provider: 'fixture' }),
    ).toBe(true);
  });
});
