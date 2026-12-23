import { randomBytes, randomUUID } from 'node:crypto';

import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { getAccountDb } from '#account-db';
import { createVault } from '#plaid/vault';
import { createProfileService } from '#profiles/service';

import type { Observation } from './models';
import {
  FIXTURE_SOURCE,
  FIXTURE_TAXABLE_TOTAL,
  fixtureBrokerageBatch,
} from './portfolio/testing';
import { createFinancialRepository } from './repository';
import { allowsFixtureData, createFinancialRouter } from './router';
import type { OpenFinancialStore } from './router';
import { createFinancialStore } from './store';

const vault = createVault(randomBytes(32));
const source = { provider: 'fixture', connectionId: 'connection-1' };
const definition = {
  name: 'Fixture checking',
  type: 'bank' as const,
  currency: { code: 'USD', scale: 2 },
};
// valid-token signs in as genericAdmin, the owner of fileId and otherFileId;
// genericUser (valid-token-user) owns userFileId. ME and THEM are their
// personal profiles.
const profiles = createProfileService(getAccountDb().db);
const ME = profiles.ensurePersonalProfile('genericAdmin');
const THEM = profiles.ensurePersonalProfile('genericUser');
let fileId: string;
let otherFileId: string;
let userFileId: string;
let opened: string[];

function store(profileId = ME) {
  return createFinancialStore(getAccountDb().db, vault, profileId);
}
function app(open: OpenFinancialStore = profileId => store(profileId)) {
  return express()
    .use(express.json())
    .use(
      createFinancialRouter(profileId => {
        opened.push(profileId);
        return open(profileId);
      }),
    );
}
function send(path: string, body: object = {}, budget = fileId) {
  return request(app())
    .post(path)
    .set('x-actual-token', 'valid-token')
    .set('x-actual-file-id', budget)
    .send(body);
}

beforeEach(() => {
  fileId = `financial-${randomUUID()}`;
  otherFileId = `financial-${randomUUID()}`;
  userFileId = `financial-${randomUUID()}`;
  opened = [];
  for (const [id, owner] of [
    [fileId, 'genericAdmin'],
    [otherFileId, 'genericAdmin'],
    [userFileId, 'genericUser'],
  ]) {
    getAccountDb().mutate(
      'INSERT INTO files (id, owner, deleted) VALUES (?, ?, 0)',
      [id, owner],
    );
  }
});
afterEach(() => {
  for (const profileId of [ME, THEM]) {
    getAccountDb().mutate(
      'DELETE FROM financial_accounts WHERE profile_id = ?',
      [profileId],
    );
  }
  for (const id of [fileId, otherFileId, userFileId]) {
    getAccountDb().mutate('DELETE FROM user_access WHERE file_id = ?', [id]);
    getAccountDb().mutate('DELETE FROM files WHERE id = ?', [id]);
  }
});

describe('financial API authorization', () => {
  it('requires a session and a budget the user can access, and opens no store otherwise', async () => {
    await request(app()).post('/accounts').expect(401);
    await request(app())
      .post('/accounts')
      .set('x-actual-token', 'valid-token')
      .expect(400);
    await request(app())
      .post('/accounts')
      .set('x-actual-token', 'valid-token-user')
      .set('x-actual-file-id', fileId)
      .expect(403);
    expect(opened).toEqual([]);
  });

  it('refuses a budget shared with the user but held by another profile, and opens no store', async () => {
    store().registerAccount(source, 'account-1', definition);
    // Actual's file sharing lets genericUser open the budget itself...
    getAccountDb().mutate(
      'INSERT INTO user_access (user_id, file_id) VALUES (?, ?)',
      ['genericUser', fileId],
    );
    for (const path of ['/accounts', '/plan']) {
      const response = await request(app())
        .post(path)
        .set('x-actual-token', 'valid-token-user')
        .set('x-actual-file-id', fileId)
        .send({ budgetCurrency: 'USD' })
        .expect(403);
      // ...but not the bank data of the profile that holds it.
      expect(response.body.reason).toBe('budget-not-in-profile');
    }
    const named = await request(app())
      .post('/accounts')
      .set('x-actual-token', 'valid-token-user')
      .set('x-actual-file-id', fileId)
      .set('x-actual-profile-id', ME)
      .expect(403);
    expect(named.body.reason).toBe('profile-access-denied');
    expect(opened).toEqual([]);
  });

  it('says whether each account brings its holdings', async () => {
    store().registerAccount(source, 'account-1', definition);
    store().registerAccount(source, 'account-2', {
      ...definition,
      name: 'Fixture IRA',
      type: 'investment',
    });
    const listed = await send('/accounts').expect(200);
    expect(
      listed.body.data.map((account: { name: string; holdings: unknown }) => [
        account.name,
        account.holdings,
      ]),
    ).toEqual(
      expect.arrayContaining([
        ['Fixture checking', null],
        ['Fixture IRA', 'missing'],
      ]),
    );
  });

  it("cannot read or map another profile's account", async () => {
    const theirs = store(THEM).registerAccount(source, 'account-1', definition);
    const listed = await send('/accounts').expect(200);
    expect(listed.body.data).toEqual([]);
    const mapped = await send(`/accounts/${theirs.id}/map`, {
      actualAccountId: 'actual-checking',
      importStartDate: null,
    }).expect(404);
    expect(mapped.body.reason).toBe('financial-account-not-found');
    expect(
      store(THEM).account(theirs.id, userFileId).actualAccountId,
    ).toBeNull();
  });

  it('reports a server without a financial key as unavailable', async () => {
    const response = await request(app(() => null))
      .post('/accounts')
      .set('x-actual-token', 'valid-token')
      .set('x-actual-file-id', fileId)
      .expect(503);
    expect(response.body.reason).toBe('financial-not-configured');
  });

  it('reports a server whose financial key cannot be read as unavailable', async () => {
    const response = await request(
      app(() => {
        throw new Error('PLAID_ENCRYPTION_KEY must be a base64-encoded key');
      }),
    )
      .post('/accounts')
      .set('x-actual-token', 'valid-token')
      .set('x-actual-file-id', fileId)
      .expect(503);
    expect(response.body.reason).toBe('financial-invalid-configuration');
  });
});

describe('financial API accounts', () => {
  it('lists accounts and maps one to an Actual account with a start date', async () => {
    const account = store().registerAccount(source, 'account-1', definition);
    const listed = await send('/accounts').expect(200);
    expect(listed.body.data).toEqual([
      {
        ...definition,
        id: account.id,
        actualFileId: null,
        actualAccountId: null,
        importStartDate: null,
        connections: [source],
        holdings: null,
        looksLike: null,
        leftOut: false,
        undecided: true,
        supersededBy: null,
        maybeSameAs: [],
        collections: [{ ...source, seenAt: null, missing: false }],
      },
    ]);
    expect(listed.headers['cache-control']).toBe('no-store');

    const mapped = await send(`/accounts/${account.id}/map`, {
      actualAccountId: 'actual-checking',
      importStartDate: '2026-11-01',
    }).expect(200);
    expect(mapped.body.data).toMatchObject({
      actualFileId: fileId,
      actualAccountId: 'actual-checking',
      importStartDate: '2026-11-01',
    });
    expect(store().account(account.id, fileId)).toMatchObject({
      actualAccountId: 'actual-checking',
      importStartDate: '2026-11-01',
    });
  });

  it.each([
    [
      'a different Actual account',
      { actualAccountId: 'actual-savings', importStartDate: null },
      409,
      'financial-account-already-mapped',
    ],
    [
      'an impossible start date',
      { actualAccountId: 'actual-checking', importStartDate: '2026-02-30' },
      400,
      'invalid-financial-date',
    ],
    [
      'a missing Actual account',
      { importStartDate: null },
      400,
      'invalid-actual-account-id',
    ],
  ])('refuses %s and keeps the mapping', async (_case, body, code, reason) => {
    const account = store().registerAccount(source, 'account-1', definition);
    store().mapAccount(account.id, fileId, 'actual-checking', '2026-11-01');
    const response = await send(`/accounts/${account.id}/map`, body).expect(
      code,
    );
    expect(response.body.reason).toBe(reason);
    expect(store().account(account.id, fileId)).toMatchObject({
      actualAccountId: 'actual-checking',
      importStartDate: '2026-11-01',
    });
  });

  it('maps a second financial account to an Actual account already in use', async () => {
    const first = store().registerAccount(source, 'account-1', definition);
    const second = store().registerAccount(source, 'account-2', definition);
    store().mapAccount(first.id, fileId, 'actual-checking', null);
    const response = await send(`/accounts/${second.id}/map`, {
      actualAccountId: 'actual-checking',
      importStartDate: null,
    }).expect(200);
    expect(response.body.data).toMatchObject({
      id: second.id,
      actualAccountId: 'actual-checking',
    });
    expect(store().account(first.id, fileId).actualAccountId).toBe(
      'actual-checking',
    );
  });
});

describe('financial API ledger plan', () => {
  function observation(
    accountId: string,
    externalId: string,
    patch: Partial<Observation> = {},
  ): Observation {
    return {
      externalId,
      accountId,
      sourceAccountId: 'account-1',
      version: 1,
      observedAt: '2026-11-12T12:00:00Z',
      date: '2026-11-11',
      amount: { code: 'USD', scale: 2, minor: '-1299' },
      description: 'Fixture purchase',
      status: 'posted',
      verification: 'verified',
      raw: { fixture: true },
      ...patch,
    };
  }
  // A mapped account holding one posted, one pending, and one removed
  // transaction. Returns their canonical IDs.
  function seed(budget: string, profileId = ME) {
    const userStore = store(profileId);
    // One bank connection per budget, each mapped into its own budget.
    const bank = { provider: 'fixture', connectionId: `connection-${budget}` };
    const account = userStore.registerAccount(bank, 'account-1', definition);
    userStore.mapAccount(account.id, budget, `actual-${budget}`, null);
    const [posted, pending, removed] = userStore.ingest(bank, [
      observation(account.id, 'posted'),
      observation(account.id, 'pending', { status: 'pending' }),
      observation(account.id, 'removed'),
    ]);
    userStore.ingest(bank, [
      observation(account.id, 'removed', { version: 2, status: 'removed' }),
    ]);
    return {
      account: account.id,
      posted: posted.id,
      pending: pending.id,
      removed: removed.id,
    };
  }
  function acknowledgedRows(budget: string, profileId = ME) {
    return store(profileId)
      .projection(budget, 'USD')
      .upserts.filter(u => u.actualTransactionId !== null);
  }

  it("returns this budget's plan, with pending rows marked and removals listed", async () => {
    const ids = seed(fileId);
    seed(otherFileId);

    const response = await send('/plan', { budgetCurrency: 'USD' }).expect(200);

    const upserts = response.body.data.upserts.map(
      (u: { canonicalId: string; transaction: { pending: boolean } }) => [
        u.canonicalId,
        u.transaction.pending,
      ],
    );
    expect(upserts).toHaveLength(2);
    expect(upserts).toEqual(
      expect.arrayContaining([
        [ids.posted, false],
        [ids.pending, true],
      ]),
    );
    expect(response.body.data.deletions).toEqual([
      {
        canonicalId: ids.removed,
        account: `actual-${fileId}`,
        actualTransactionId: null,
        importedId: `big-money:${ids.removed}`,
        removalAcknowledged: false,
      },
    ]);
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it.each([
    ['a missing currency', {}],
    ['a lowercase currency', { budgetCurrency: 'usd' }],
  ])('refuses a plan request with %s', async (_case, body) => {
    const response = await send('/plan', body).expect(400);
    expect(response.body.reason).toBe('invalid-budget-currency');
  });

  it('records acknowledged rows and completed removals, so the next plan reflects them', async () => {
    const ids = seed(fileId);
    const body = {
      transactions: [
        { canonicalId: ids.posted, actualTransactionId: 'row-posted' },
      ],
      removals: [ids.removed],
    };

    await send('/acknowledge', body).expect(200);
    // Repeating an acknowledgement is harmless.
    await send('/acknowledge', body).expect(200);

    const plan = store().projection(fileId, 'USD');
    expect(
      plan.upserts.find(u => u.canonicalId === ids.posted)?.actualTransactionId,
    ).toBe('row-posted');
    expect(plan.deletions).toEqual([
      expect.objectContaining({
        canonicalId: ids.removed,
        removalAcknowledged: true,
      }),
    ]);
  });

  it.each([
    [
      'an unknown transaction',
      (ids: ReturnType<typeof seed>) => ({
        transactions: [
          { canonicalId: ids.posted, actualTransactionId: 'row-posted' },
          { canonicalId: 'unknown', actualTransactionId: 'row-unknown' },
        ],
        removals: [],
      }),
      404,
      'financial-transaction-not-found',
    ],
    [
      'a removal for a transaction that was not removed',
      (ids: ReturnType<typeof seed>) => ({
        transactions: [
          { canonicalId: ids.posted, actualTransactionId: 'row-posted' },
        ],
        removals: [ids.pending],
      }),
      409,
      'financial-transaction-not-removed',
    ],
    [
      'a second budget row for one transaction',
      (ids: ReturnType<typeof seed>) => ({
        transactions: [
          { canonicalId: ids.posted, actualTransactionId: 'row-posted' },
          { canonicalId: ids.posted, actualTransactionId: 'row-other' },
        ],
        removals: [],
      }),
      409,
      'financial-transaction-already-mapped',
    ],
    [
      'one budget row for two transactions',
      (ids: ReturnType<typeof seed>) => ({
        transactions: [
          { canonicalId: ids.posted, actualTransactionId: 'row-shared' },
          { canonicalId: ids.pending, actualTransactionId: 'row-shared' },
        ],
        removals: [],
      }),
      409,
      'financial-transaction-already-mapped',
    ],
    [
      'a malformed body',
      () => ({ transactions: [{ canonicalId: 1 }], removals: [] }),
      400,
      'invalid-acknowledgement',
    ],
    // With a row that would be recorded, so the whole body is refused.
    [
      'a malformed market value row',
      (ids: ReturnType<typeof seed>) => ({
        transactions: [
          { canonicalId: ids.posted, actualTransactionId: 'row-posted' },
        ],
        removals: [],
        valuations: [
          {
            financialAccountId: ids.account,
            month: 202612,
            actualTransactionId: 'row-value',
          },
        ],
      }),
      400,
      'invalid-acknowledgement',
    ],
    [
      'a market value row for a bank account that is not an investment',
      (ids: ReturnType<typeof seed>) => ({
        transactions: [
          { canonicalId: ids.posted, actualTransactionId: 'row-posted' },
        ],
        removals: [],
        valuations: [
          {
            financialAccountId: ids.account,
            month: '2026-12',
            actualTransactionId: 'row-value',
          },
        ],
      }),
      404,
      'financial-portfolio-account-not-investment',
    ],
  ])('refuses %s and records nothing', async (_case, body, code, reason) => {
    const ids = seed(fileId);

    const response = await send('/acknowledge', body(ids)).expect(code);

    expect(response.body.reason).toBe(reason);
    expect(acknowledgedRows(fileId)).toEqual([]);
    expect(store().projection(fileId, 'USD').deletions).toHaveLength(1);
  });

  it('records the row of an opening, and refuses a malformed one or one in another budget', async () => {
    const bank = { provider: 'fixture', connectionId: 'connection-opening' };
    function withBalance(budget: string) {
      const own = store();
      own.ingestBatch({
        source: bank,
        version: 1,
        observedAt: '2026-11-12T12:00:00Z',
        accounts: [
          {
            externalId: 'account-1',
            definition,
            balance: {
              current: { code: 'USD', scale: 2, minor: '1000' },
              asOf: '2026-11-12T12:00:00Z',
            },
          },
        ],
        transactions: [],
        coverage: { kind: 'full' },
        rejected: [],
      });
      const [acct] = own.accounts();
      own.mapAccount(acct.id, budget, `actual-${budget}`, null);
      return acct.id;
    }
    const id = withBalance(fileId);
    withBalance(otherFileId);
    const ack = { financialAccountId: id, actualTransactionId: 'row-open' };

    await send('/acknowledge', {
      transactions: [],
      removals: [],
      openings: [{ financialAccountId: id }],
    }).expect(400);
    await send(
      '/acknowledge',
      { transactions: [], removals: [], openings: [ack] },
      otherFileId,
    ).expect(200);
    expect(
      store().projection(fileId, 'USD').openings?.[0].actualTransactionId,
    ).toBeNull();

    await send('/acknowledge', {
      transactions: [],
      removals: [],
      openings: [ack],
    }).expect(200);
    const response = await send('/plan', { budgetCurrency: 'USD' }).expect(200);
    expect(response.body.data.openings).toEqual([
      expect.objectContaining({
        financialAccountId: id,
        actualTransactionId: 'row-open',
      }),
    ]);
  });

  it("cannot acknowledge the profile's transactions of another budget", async () => {
    const elsewhere = seed(otherFileId);
    seed(fileId);

    const response = await send('/acknowledge', {
      transactions: [
        { canonicalId: elsewhere.posted, actualTransactionId: 'row-posted' },
      ],
      removals: [elsewhere.removed],
    }).expect(404);

    expect(response.body.reason).toBe('financial-transaction-not-in-budget');
    expect(acknowledgedRows(otherFileId)).toEqual([]);
    expect(store().projection(otherFileId, 'USD').deletions).toHaveLength(1);
  });

  it("cannot acknowledge another profile's transactions", async () => {
    const theirs = seed(userFileId, THEM);
    seed(fileId);

    const response = await send('/acknowledge', {
      transactions: [
        { canonicalId: theirs.posted, actualTransactionId: 'row-posted' },
      ],
      removals: [theirs.removed],
    }).expect(404);

    expect(response.body.reason).toBe('financial-transaction-not-found');
    expect(acknowledgedRows(userFileId, THEM)).toEqual([]);
    expect(store(THEM).projection(userFileId, 'USD').deletions).toHaveLength(1);
  });

  it("cannot reach another person's budget even with an account of one's own", async () => {
    seed(fileId);
    const response = await send(
      '/plan',
      { budgetCurrency: 'USD' },
      userFileId,
    ).expect(403);
    expect(response.body.reason).toBe('file-access-denied');
    expect(opened).toEqual([]);
  });
});

describe('financial API unmapping', () => {
  const bank = { provider: 'fixture', connectionId: 'connection-1' };
  function observation(
    accountId: string,
    externalId: string,
    sourceAccountId: string,
  ): Observation {
    return {
      externalId,
      accountId,
      sourceAccountId,
      version: 1,
      observedAt: '2026-11-12T12:00:00Z',
      date: '2026-11-11',
      amount: { code: 'USD', scale: 2, minor: '-1299' },
      description: 'Fixture purchase',
      status: 'posted',
      verification: 'verified',
      raw: { fixture: true },
    };
  }
  // Two bank accounts feeding one Actual account, each with an imported row
  // acknowledged in this budget; the first is also mapped in another budget.
  function seed() {
    const first = store().registerAccount(bank, 'account-1', definition);
    const second = store().registerAccount(bank, 'account-2', definition);
    for (const account of [first, second]) {
      store().mapAccount(account.id, fileId, 'actual-checking', null);
    }
    store().mapAccount(first.id, otherFileId, 'actual-other', null);
    const [fromFirst, fromSecond] = store().ingest(bank, [
      observation(first.id, 'tx-first', 'account-1'),
      observation(second.id, 'tx-second', 'account-2'),
    ]);
    store().acknowledgeLedger(fileId, {
      transactions: [
        { canonicalId: fromFirst.id, actualTransactionId: 'row-first' },
        { canonicalId: fromSecond.id, actualTransactionId: 'row-second' },
      ],
      removals: [],
    });
    store().acknowledgeLedger(otherFileId, {
      transactions: [
        { canonicalId: fromFirst.id, actualTransactionId: 'row-other' },
      ],
      removals: [],
    });
    return {
      first,
      second,
      fromFirst: fromFirst.id,
      fromSecond: fromSecond.id,
    };
  }
  function upserts(budget: string) {
    return store().projection(budget, 'USD').upserts;
  }

  it("removes one account's mapping and row links in this budget only", async () => {
    const { first, second, fromFirst, fromSecond } = seed();
    const response = await send(`/accounts/${first.id}/unmap`).expect(200);
    expect(response.body.data).toMatchObject({
      id: first.id,
      actualFileId: null,
      actualAccountId: null,
      importStartDate: null,
    });
    expect(store().account(first.id, fileId).actualAccountId).toBeNull();
    // Its rows leave this budget's plan; the account sharing the Actual
    // account and the other budget keep theirs.
    expect(upserts(fileId).map(u => u.canonicalId)).toEqual([fromSecond]);
    expect(store().account(second.id, fileId).actualAccountId).toBe(
      'actual-checking',
    );
    expect(upserts(otherFileId)).toEqual([
      expect.objectContaining({
        canonicalId: fromFirst,
        actualTransactionId: 'row-other',
      }),
    ]);
  });

  it('maps it again elsewhere with the same import IDs, and no row linked yet', async () => {
    const { first, fromFirst } = seed();
    const before = upserts(fileId).find(u => u.canonicalId === fromFirst);
    await send(`/accounts/${first.id}/unmap`).expect(200);
    await send(`/accounts/${first.id}/map`, {
      actualAccountId: 'actual-savings',
      importStartDate: null,
    }).expect(200);
    const after = upserts(fileId).find(u => u.canonicalId === fromFirst);
    // The app finds the row already imported by this ID, in whatever
    // account it sits, and links it rather than adding a copy.
    expect(after).toMatchObject({
      actualTransactionId: null,
      transaction: {
        account: 'actual-savings',
        imported_id: before?.transaction.imported_id,
      },
    });
    expect(before?.transaction.imported_id).toBe(`big-money:${fromFirst}`);
  });

  it('records an account not mapped in this budget as left out, and changes no other budget', async () => {
    const account = store().registerAccount(bank, 'account-1', definition);
    store().mapAccount(account.id, otherFileId, 'actual-other', null);
    await send(`/accounts/${account.id}/unmap`).expect(200);
    const listed = await send('/accounts').expect(200);
    expect(listed.body.data).toEqual([
      expect.objectContaining({ leftOut: true, undecided: false }),
    ]);
    expect(store().account(account.id, otherFileId).actualAccountId).toBe(
      'actual-other',
    );
  });

  it('refuses to add by itself an account someone decided about', async () => {
    const account = store().registerAccount(bank, 'account-1', definition);
    const add = (body: object) =>
      send(`/accounts/${account.id}/map`, {
        actualAccountId: 'actual-new',
        importStartDate: null,
        ...body,
      });
    await add({ onlyUndecided: 'yes' }).expect(400);
    await send(`/accounts/${account.id}/unmap`).expect(200);
    const refused = await add({ onlyUndecided: true }).expect(409);
    expect(refused.body.reason).toBe('financial-account-decided');
    await add({}).expect(200);
  });

  it("answers 404 for another profile's account, and changes nothing", async () => {
    const theirs = store(THEM).registerAccount(bank, 'account-1', definition);
    store(THEM).mapAccount(theirs.id, userFileId, 'actual-theirs', null);
    await send(`/accounts/${theirs.id}/unmap`).expect(404);
    expect(store(THEM).account(theirs.id, userFileId).actualAccountId).toBe(
      'actual-theirs',
    );
  });

  it('lists which connection each account came from, and nothing else of the source', async () => {
    const account = store().registerAccount(bank, 'account-1', definition);
    const listed = await send('/accounts').expect(200);
    expect(listed.body.data).toEqual([
      expect.objectContaining({
        id: account.id,
        connections: [{ provider: 'fixture', connectionId: 'connection-1' }],
      }),
    ]);
    expect(JSON.stringify(listed.body.data)).not.toContain('account-1');
  });
});

describe('financial API mapping again after unmapping', () => {
  const bank = { provider: 'fixture', connectionId: 'connection-1' };
  function seen(
    accountId: string,
    externalId: string,
    patch: Partial<Observation> = {},
  ): Observation {
    return {
      externalId,
      accountId,
      sourceAccountId: 'account-1',
      version: 1,
      observedAt: '2026-11-12T12:00:00Z',
      date: '2026-11-11',
      amount: { code: 'USD', scale: 2, minor: '-1299' },
      description: 'Fixture purchase',
      status: 'posted',
      verification: 'verified',
      raw: { fixture: true },
      ...patch,
    };
  }
  // Mapped with all history; a January row and a July row are imported and
  // acknowledged, then the account is unmapped.
  function seedUnmapped() {
    const account = store().registerAccount(bank, 'account-1', definition);
    store().mapAccount(account.id, fileId, 'actual-checking', null);
    const [january, july] = store().ingest(bank, [
      seen(account.id, 'january', { date: '2026-01-01' }),
      seen(account.id, 'july', { date: '2026-07-01' }),
    ]);
    store().acknowledgeLedger(fileId, {
      transactions: [
        { canonicalId: january.id, actualTransactionId: 'row-january' },
        { canonicalId: july.id, actualTransactionId: 'row-july' },
      ],
      removals: [],
    });
    store().unmapAccount(account.id, fileId);
    return { account, january: january.id, july: july.id };
  }
  function remove(accountId: string, externalId: string, date: string) {
    store().ingest(bank, [
      seen(accountId, externalId, { version: 2, status: 'removed', date }),
    ]);
  }
  function deletions() {
    return store()
      .projection(fileId, 'USD')
      .deletions.map(deletion => deletion.canonicalId);
  }

  it('does not delete a row the bank removed while the account was unmapped', async () => {
    const { account } = seedUnmapped();
    remove(account.id, 'january', '2026-01-01');
    remove(account.id, 'july', '2026-07-01');
    await send(`/accounts/${account.id}/map`, {
      actualAccountId: 'actual-savings',
      importStartDate: '2026-06-01',
    }).expect(200);
    expect(deletions()).toEqual([]);
  });

  it('does not delete a row from before the new start date that the bank removes later', async () => {
    const { account } = seedUnmapped();
    await send(`/accounts/${account.id}/map`, {
      actualAccountId: 'actual-savings',
      importStartDate: '2026-06-01',
    }).expect(200);
    remove(account.id, 'january', '2026-01-01');
    expect(deletions()).toEqual([]);
  });

  it('deletes a row inside the new window that the bank removes after the re-map', async () => {
    const { account, july } = seedUnmapped();
    await send(`/accounts/${account.id}/map`, {
      actualAccountId: 'actual-savings',
      importStartDate: '2026-06-01',
    }).expect(200);
    remove(account.id, 'july', '2026-07-01');
    expect(deletions()).toEqual([july]);
  });

  // Mapped, a July row imported and acknowledged, then its removal recorded
  // but not yet synced by the budget.
  function seedPendingRemoval() {
    const account = store().registerAccount(bank, 'account-1', definition);
    store().mapAccount(account.id, fileId, 'actual-checking', null);
    const [july] = store().ingest(bank, [
      seen(account.id, 'july', { date: '2026-07-01' }),
    ]);
    store().acknowledgeLedger(fileId, {
      transactions: [{ canonicalId: july.id, actualTransactionId: 'row-july' }],
      removals: [],
    });
    remove(account.id, 'july', '2026-07-01');
    expect(deletions()).toEqual([july.id]);
    return { account, july: july.id };
  }

  it.each([
    [
      'mapped back to the same account (a failed move restored)',
      'actual-checking',
    ],
    ['moved to another account', 'actual-savings'],
  ])(
    'still deletes a removal recorded before the unmap when %s',
    async (_case, actualAccountId) => {
      const { account, july } = seedPendingRemoval();
      await send(`/accounts/${account.id}/unmap`).expect(200);
      await send(`/accounts/${account.id}/map`, {
        actualAccountId,
        importStartDate: null,
      }).expect(200);
      expect(store().projection(fileId, 'USD').deletions).toEqual([
        expect.objectContaining({
          canonicalId: july,
          actualTransactionId: 'row-july',
        }),
      ]);
    },
  );

  // The source brings the transaction back and removes it again.
  function restoreThenRemove(accountId: string, externalId: string) {
    store().ingest(bank, [
      seen(accountId, externalId, { version: 3, date: '2026-07-01' }),
    ]);
    store().ingest(bank, [
      seen(accountId, externalId, {
        version: 4,
        status: 'removed',
        date: '2026-07-01',
      }),
    ]);
  }

  it('does not delete a row whose pending removal was undone and redone while unmapped', async () => {
    const { account } = seedPendingRemoval();
    await send(`/accounts/${account.id}/unmap`).expect(200);
    restoreThenRemove(account.id, 'july');
    await send(`/accounts/${account.id}/map`, {
      actualAccountId: 'actual-checking',
      importStartDate: null,
    }).expect(200);
    expect(deletions()).toEqual([]);
  });

  it('does not delete a kept row removed, restored and removed again across two unmaps', async () => {
    const { account } = seedUnmapped();
    remove(account.id, 'july', '2026-07-01');
    await send(`/accounts/${account.id}/map`, {
      actualAccountId: 'actual-checking',
      importStartDate: null,
    }).expect(200);
    expect(deletions()).toEqual([]);
    await send(`/accounts/${account.id}/unmap`).expect(200);
    restoreThenRemove(account.id, 'july');
    await send(`/accounts/${account.id}/map`, {
      actualAccountId: 'actual-checking',
      importStartDate: null,
    }).expect(200);
    expect(deletions()).toEqual([]);
  });

  it('still deletes a row restored and removed again while the account stays mapped', async () => {
    const { account, july } = seedPendingRemoval();
    restoreThenRemove(account.id, 'july');
    expect(deletions()).toEqual([july]);
  });

  it('applies a pending removal after a re-map even before the new start date', async () => {
    const account = store().registerAccount(bank, 'account-1', definition);
    store().mapAccount(account.id, fileId, 'actual-checking', null);
    const [january] = store().ingest(bank, [
      seen(account.id, 'january', { date: '2026-01-01' }),
    ]);
    store().acknowledgeLedger(fileId, {
      transactions: [
        { canonicalId: january.id, actualTransactionId: 'row-january' },
      ],
      removals: [],
    });
    remove(account.id, 'january', '2026-01-01');
    await send(`/accounts/${account.id}/unmap`).expect(200);
    await send(`/accounts/${account.id}/map`, {
      actualAccountId: 'actual-checking',
      importStartDate: '2026-06-01',
    }).expect(200);
    expect(deletions()).toEqual([january.id]);
  });

  it('keeps applying removals the budget has not synced when only the start date changes', async () => {
    const account = store().registerAccount(bank, 'account-1', definition);
    store().mapAccount(account.id, fileId, 'actual-checking', null);
    const [july] = store().ingest(bank, [
      seen(account.id, 'july', { date: '2026-07-01' }),
    ]);
    remove(account.id, 'july', '2026-07-01');
    await send(`/accounts/${account.id}/map`, {
      actualAccountId: 'actual-checking',
      importStartDate: '2026-06-01',
    }).expect(200);
    expect(deletions()).toEqual([july.id]);
  });
});

// W2.3 slice 1 (plans/w2-3-history.md), milestone 1: what a mapping would
// write, before it is made.
describe('financial API mapping preview', () => {
  const bank = { provider: 'fixture', connectionId: 'connection-preview' };
  function observation(
    accountId: string,
    externalId: string,
    date: string,
    minor: string,
    patch: Partial<Observation> = {},
  ): Observation {
    return {
      externalId,
      accountId,
      sourceAccountId: 'account-1',
      version: 1,
      observedAt: '2026-11-30T12:00:00Z',
      date,
      amount: { code: 'USD', scale: 2, minor },
      description: `Fixture ${externalId}`,
      status: 'posted',
      verification: 'verified',
      raw: { fixture: true },
      ...patch,
    };
  }
  // An account with a row before the start date, two after it (one pending),
  // and a balance, so the plan has an opening.
  function seed() {
    const account = store().registerAccount(bank, 'account-1', definition);
    store().ingest(bank, [
      observation(account.id, 'old', '2026-10-20', '-500'),
      observation(account.id, 'rent', '2026-11-03', '-120000'),
      observation(account.id, 'coffee', '2026-11-20', '-450', {
        status: 'pending',
      }),
    ]);
    store().ingestBatch({
      source: bank,
      version: 2,
      observedAt: '2026-11-30T12:00:00Z',
      accounts: [
        {
          externalId: 'account-1',
          definition,
          balance: {
            current: { code: 'USD', scale: 2, minor: '250000' },
            asOf: '2026-11-30T12:00:00Z',
          },
        },
      ],
      transactions: [],
      coverage: { kind: 'partial', removed: [] },
      rejected: [],
    });
    return account;
  }
  type Row = {
    canonicalId: string;
    transaction: {
      imported_id: string;
      date: string;
      amount: number;
      pending: boolean;
    };
  };
  function rowsOf(upserts: Row[]) {
    return upserts
      .map(u => [
        u.canonicalId,
        u.transaction.imported_id,
        u.transaction.date,
        u.transaction.amount,
        u.transaction.pending,
      ])
      .sort((a, b) => String(a[1]).localeCompare(String(b[1])));
  }
  const body = {
    actualAccountId: 'actual-checking',
    importStartDate: '2026-11-01',
    budgetCurrency: 'USD',
  };

  it('returns the rows and opening the mapping would plan, and stores nothing', async () => {
    const account = seed();
    const preview = await send(`/accounts/${account.id}/preview`, body).expect(
      200,
    );
    expect(store().account(account.id, fileId).actualAccountId).toBeNull();
    expect(store().projection(fileId, 'USD').upserts).toEqual([]);

    await send(`/accounts/${account.id}/map`, {
      ...body,
      previewRevision: preview.body.data.revision,
    }).expect(200);
    const plan = (await send('/plan', { budgetCurrency: 'USD' }).expect(200))
      .body.data;
    expect(rowsOf(preview.body.data.upserts)).toEqual(rowsOf(plan.upserts));
    expect(rowsOf(preview.body.data.upserts)).toHaveLength(2);
    expect(preview.body.data.openings).toEqual(plan.openings);
    expect(preview.body.data.openings).toHaveLength(1);
    expect(preview.body.data.revision).toMatch(/^[0-9a-f]{64}$/);
    // The opening carries the bank's balance; the balance itself is not
    // part of what a mapping writes.
    expect(preview.body.data).not.toHaveProperty('balance');
  });

  it('previews a move to another budget account without moving it', async () => {
    const account = seed();
    store().mapAccount(account.id, fileId, 'actual-old', '2026-11-01');
    const preview = await send(`/accounts/${account.id}/preview`, {
      actualAccountId: 'actual-checking',
      importStartDate: null,
      budgetCurrency: 'USD',
    }).expect(200);
    expect(
      new Set(
        preview.body.data.upserts.map(
          (u: { transaction: { account: string } }) => u.transaction.account,
        ),
      ),
    ).toEqual(new Set(['actual-checking']));
    // All history: the October row too.
    expect(preview.body.data.upserts).toHaveLength(3);
    expect(store().account(account.id, fileId)).toMatchObject({
      actualAccountId: 'actual-old',
      importStartDate: '2026-11-01',
    });
  });

  it("refuses another profile's account", async () => {
    const theirs = store(THEM).registerAccount(bank, 'account-1', definition);
    const response = await send(`/accounts/${theirs.id}/preview`, body).expect(
      404,
    );
    expect(response.body.reason).toBe('financial-account-not-found');
  });

  it('refuses a deleted budget and opens no store', async () => {
    const account = seed();
    opened = [];
    getAccountDb().mutate('UPDATE files SET deleted = 1 WHERE id = ?', [
      fileId,
    ]);
    const response = await send(`/accounts/${account.id}/preview`, body);
    // The shared middleware refuses it before the store opens.
    expect(response.status).toBe(403);
    expect(response.body.reason).toBe('file-access-denied');
    expect(opened).toEqual([]);
  });

  it('refuses a mapping whose rows changed since the preview, and maps with a current one', async () => {
    const account = seed();
    const preview = await send(`/accounts/${account.id}/preview`, body).expect(
      200,
    );
    // The bank amends the rent before the user confirms.
    store().ingest(bank, [
      observation(account.id, 'rent', '2026-11-03', '-125000', { version: 3 }),
    ]);
    const stale = await send(`/accounts/${account.id}/map`, {
      ...body,
      previewRevision: preview.body.data.revision,
    }).expect(409);
    expect(stale.body.reason).toBe('financial-preview-changed');
    expect(store().account(account.id, fileId).actualAccountId).toBeNull();

    const again = await send(`/accounts/${account.id}/preview`, body).expect(
      200,
    );
    expect(again.body.data.revision).not.toBe(preview.body.data.revision);
    await send(`/accounts/${account.id}/map`, {
      ...body,
      previewRevision: again.body.data.revision,
    }).expect(200);
    expect(store().account(account.id, fileId).actualAccountId).toBe(
      'actual-checking',
    );
  });

  it('gives the same revision for a new budget account whatever its ID', async () => {
    const account = seed();
    const first = await send(`/accounts/${account.id}/preview`, {
      actualAccountId: 'new-account-a',
      importStartDate: '2026-11-01',
      budgetCurrency: 'USD',
    }).expect(200);
    const second = await send(`/accounts/${account.id}/preview`, {
      actualAccountId: 'new-account-b',
      importStartDate: '2026-11-01',
      budgetCurrency: 'USD',
    }).expect(200);
    expect(first.body.data.revision).toBe(second.body.data.revision);
  });

  it('refuses a budget currency sent without a preview revision', async () => {
    const account = seed();
    const response = await send(`/accounts/${account.id}/map`, {
      actualAccountId: 'actual-checking',
      importStartDate: null,
      budgetCurrency: 'USD',
    }).expect(400);
    expect(response.body.reason).toBe('invalid-preview-revision');
    expect(store().account(account.id, fileId).actualAccountId).toBeNull();
  });

  it('shows the removals a mapping back still applies', async () => {
    const account = seed();
    store().mapAccount(account.id, fileId, 'actual-old', '2026-11-01');
    const rent = store()
      .transactions()
      .find(t => t.externalId === 'rent');
    store().acknowledgeLedger(fileId, {
      transactions: [
        { canonicalId: rent!.id, actualTransactionId: 'row-rent' },
      ],
      removals: [],
    });
    store().ingest(bank, [
      observation(account.id, 'rent', '2026-11-03', '-120000', {
        version: 3,
        status: 'removed',
      }),
    ]);
    store().unmapAccount(account.id, fileId);

    const preview = await send(`/accounts/${account.id}/preview`, {
      ...body,
      actualAccountId: 'actual-new',
    }).expect(200);
    expect(
      preview.body.data.deletions.map(
        (d: { canonicalId: string }) => d.canonicalId,
      ),
    ).toEqual([rent!.id]);
    await send(`/accounts/${account.id}/map`, {
      ...body,
      actualAccountId: 'actual-new',
      previewRevision: preview.body.data.revision,
    }).expect(200);
    expect(
      store()
        .projection(fileId, 'USD')
        .deletions.map(d => d.canonicalId),
    ).toEqual([rent!.id]);
  });

  describe('moving to another budget account in one call', () => {
    function moveBody(revision?: string) {
      return revision
        ? { ...body, moveFrom: 'actual-old', previewRevision: revision }
        : {
            actualAccountId: body.actualAccountId,
            importStartDate: body.importStartDate,
            moveFrom: 'actual-old',
          };
    }

    it('moves with the revision the preview of the move gave', async () => {
      const account = seed();
      store().mapAccount(account.id, fileId, 'actual-old', '2026-11-01');
      const preview = await send(
        `/accounts/${account.id}/preview`,
        body,
      ).expect(200);
      await send(
        `/accounts/${account.id}/map`,
        moveBody(preview.body.data.revision),
      ).expect(200);
      expect(store().account(account.id, fileId)).toMatchObject({
        actualAccountId: 'actual-checking',
        importStartDate: '2026-11-01',
      });
      // The real move plans what its preview showed.
      const after = await send(`/accounts/${account.id}/preview`, body).expect(
        200,
      );
      expect(after.body.data.revision).toBe(preview.body.data.revision);
    });

    it('keeps the old mapping when the rows changed since the preview', async () => {
      const account = seed();
      store().mapAccount(account.id, fileId, 'actual-old', '2026-11-01');
      const preview = await send(
        `/accounts/${account.id}/preview`,
        body,
      ).expect(200);
      store().ingest(bank, [
        observation(account.id, 'rent', '2026-11-03', '-125000', {
          version: 3,
        }),
      ]);
      const response = await send(
        `/accounts/${account.id}/map`,
        moveBody(preview.body.data.revision),
      ).expect(409);
      expect(response.body.reason).toBe('financial-preview-changed');
      expect(store().account(account.id, fileId).actualAccountId).toBe(
        'actual-old',
      );
    });

    it.each([
      ['mapped elsewhere', 'actual-other'],
      ['not mapped', null],
    ])(
      'refuses a move from an account it is not mapped to (%s)',
      async (_case, current) => {
        const account = seed();
        if (current) {
          store().mapAccount(account.id, fileId, current, '2026-11-01');
        }
        const response = await send(
          `/accounts/${account.id}/map`,
          moveBody(),
        ).expect(409);
        expect(response.body.reason).toBe('financial-mapping-changed');
        expect(store().account(account.id, fileId).actualAccountId).toBe(
          current,
        );
      },
    );
  });
});

describe('financial API replacing a mapping', () => {
  // The same bank account through two connections: an old Plaid Item and the
  // one it was linked again as. Same institution, type, subtype and mask.
  const old = { provider: 'fixture', connectionId: 'connection-old' };
  const relinked = { provider: 'fixture', connectionId: 'connection-new' };
  const lookalike = { ...definition, fingerprint: 'fixture|ins-1|bank|1234' };
  function observation(
    accountId: string,
    externalId: string,
    minor: string,
  ): Observation {
    return {
      externalId,
      accountId,
      sourceAccountId: 'account-1',
      version: 1,
      observedAt: '2026-11-30T12:00:00Z',
      date: '2026-11-03',
      amount: { code: 'USD', scale: 2, minor },
      description: `Fixture ${externalId}`,
      status: 'posted',
      verification: 'verified',
      raw: { fixture: true },
    };
  }
  function seed(newDefinition = lookalike) {
    const before = store().registerAccount(old, 'account-1', lookalike);
    store().ingest(old, [observation(before.id, 'rent', '-120000')]);
    store().mapAccount(before.id, fileId, 'actual-checking', '2026-11-01');
    const after = store().registerAccount(relinked, 'account-1', newDefinition);
    store().ingest(relinked, [observation(after.id, 'rent', '-120000')]);
    return { before, after };
  }
  const body = {
    actualAccountId: 'actual-checking',
    importStartDate: '2026-11-01',
  };
  function mapped(id: string, budget = fileId) {
    const { actualAccountId, importStartDate } = store().account(id, budget);
    return { actualAccountId, importStartDate };
  }

  it('refuses a plain mapping of an account that looks like one already mapped here, and maps nothing', async () => {
    const { before, after } = seed();
    for (const target of ['actual-checking', 'actual-elsewhere']) {
      for (const path of ['map', 'preview']) {
        const response = await send(`/accounts/${after.id}/${path}`, {
          ...body,
          actualAccountId: target,
          ...(path === 'preview' ? { budgetCurrency: 'USD' } : {}),
        }).expect(409);
        expect(response.body.reason).toBe('financial-account-looks-mapped');
      }
    }
    expect(mapped(after.id)).toEqual({
      actualAccountId: null,
      importStartDate: null,
    });
    expect(mapped(before.id).actualAccountId).toBe('actual-checking');
  });

  it('maps an account that looks like none mapped in this budget', async () => {
    // Unlike, or alike but mapped only in another budget.
    const { before, after } = seed({
      ...lookalike,
      fingerprint: 'fixture|ins-1|bank|9999',
    });
    await send(`/accounts/${after.id}/map`, body).expect(200);
    store().unmapAccount(after.id, fileId);
    store().unmapAccount(before.id, fileId);
    store().mapAccount(before.id, otherFileId, 'actual-other', null);
    const twin = store().registerAccount(
      { provider: 'fixture', connectionId: 'connection-third' },
      'account-1',
      lookalike,
    );
    await send(`/accounts/${twin.id}/map`, body).expect(200);
    expect(mapped(twin.id).actualAccountId).toBe('actual-checking');
  });

  it('lists which mapped account each account looks like, and never the fingerprint', async () => {
    const { before, after } = seed();
    const response = await send('/accounts').expect(200);
    const looksLike = Object.fromEntries(
      response.body.data.map((a: { id: string; looksLike: string | null }) => [
        a.id,
        a.looksLike,
      ]),
    );
    expect(looksLike).toEqual({ [before.id]: null, [after.id]: before.id });
    expect(JSON.stringify(response.body)).not.toContain('fingerprint');
    // Neither the mask nor anything holding it; a random ID may contain 1234.
    expect(JSON.stringify(response.body)).not.toMatch(/["|]1234"/);
  });

  it('replaces the old mapping in one call, and previews what it makes', async () => {
    const { before, after } = seed();
    const preview = await send(`/accounts/${after.id}/preview`, {
      ...body,
      budgetCurrency: 'USD',
      replaces: before.id,
    }).expect(200);
    // The preview stores nothing.
    expect(mapped(before.id).actualAccountId).toBe('actual-checking');
    expect(mapped(after.id).actualAccountId).toBeNull();

    await send(`/accounts/${after.id}/map`, {
      ...body,
      budgetCurrency: 'USD',
      previewRevision: preview.body.data.revision,
      replaces: before.id,
    }).expect(200);
    expect(mapped(before.id)).toEqual({
      actualAccountId: null,
      importStartDate: null,
    });
    expect(mapped(after.id)).toEqual({
      actualAccountId: 'actual-checking',
      importStartDate: '2026-11-01',
    });
    // The plan now carries the new account's rows only.
    const plan = store().projection(fileId, 'USD');
    const mine = new Set(
      store()
        .transactions()
        .filter(t => t.accountId === after.id)
        .map(t => t.id),
    );
    expect(plan.upserts.map(u => mine.has(u.canonicalId))).toEqual([true]);
    // What the preview showed is what the map made.
    const again = await send(`/accounts/${after.id}/preview`, {
      ...body,
      budgetCurrency: 'USD',
    }).expect(200);
    expect(again.body.data.revision).toBe(preview.body.data.revision);
  });

  it('plans one Starting Balance for the budget account after a replacement, and after its undo', async () => {
    const { before, after } = seed();
    for (const [connection, minor] of [
      [old, '100000'],
      [relinked, '250000'],
    ] as const) {
      store().ingestBatch({
        source: connection,
        version: 2,
        observedAt: '2026-11-30T12:00:00Z',
        accounts: [
          {
            externalId: 'account-1',
            definition: lookalike,
            balance: {
              current: { code: 'USD', scale: 2, minor },
              asOf: '2026-11-30T12:00:00Z',
            },
          },
        ],
        transactions: [],
        coverage: { kind: 'partial', removed: [] },
        rejected: [],
      });
    }
    function openings() {
      return (store().projection(fileId, 'USD').openings ?? [])
        .filter(o => o.transaction.account === 'actual-checking')
        .map(o => o.financialAccountId);
    }
    expect(openings()).toEqual([before.id]);
    await send(`/accounts/${after.id}/map`, {
      ...body,
      replaces: before.id,
    }).expect(200);
    expect(openings()).toEqual([after.id]);
    await send(`/accounts/${before.id}/map`, {
      ...body,
      replaces: after.id,
    }).expect(200);
    expect(openings()).toEqual([before.id]);
  });

  it('undoes a replacement by replacing back, restoring the old start date itself', async () => {
    const { before, after } = seed();
    await send(`/accounts/${after.id}/map`, {
      ...body,
      importStartDate: '2026-11-15',
      replaces: before.id,
    }).expect(200);
    // No start date sent: the server puts back the one the old account had.
    await send(`/accounts/${before.id}/map`, {
      actualAccountId: 'actual-checking',
      replaces: after.id,
    }).expect(200);
    expect(mapped(before.id)).toEqual({
      actualAccountId: 'actual-checking',
      importStartDate: '2026-11-01',
    });
    expect(mapped(after.id).actualAccountId).toBeNull();
  });

  it('refuses to replace an account not mapped to that budget account, and changes nothing', async () => {
    const { before, after } = seed();
    const third = store().registerAccount(
      { provider: 'fixture', connectionId: 'connection-third' },
      'account-1',
      { ...definition, name: 'Unmapped' },
    );
    for (const replaces of [third.id, after.id]) {
      const response = await send(`/accounts/${after.id}/map`, {
        ...body,
        replaces,
      }).expect(409);
      expect(response.body.reason).toBe('financial-replace-mismatch');
    }
    const elsewhere = await send(`/accounts/${after.id}/map`, {
      ...body,
      actualAccountId: 'actual-elsewhere',
      replaces: before.id,
    }).expect(409);
    expect(elsewhere.body.reason).toBe('financial-replace-mismatch');
    expect(mapped(before.id).actualAccountId).toBe('actual-checking');
    expect(mapped(after.id).actualAccountId).toBeNull();
  });

  it("refuses to replace another profile's account, and changes nothing", async () => {
    const { before, after } = seed();
    const theirs = store(THEM).registerAccount(old, 'account-1', lookalike);
    store(THEM).mapAccount(theirs.id, userFileId, 'actual-checking', null);
    const response = await send(`/accounts/${after.id}/map`, {
      ...body,
      replaces: theirs.id,
    }).expect(404);
    expect(response.body.reason).toBe('financial-account-not-found');
    expect(mapped(before.id).actualAccountId).toBe('actual-checking');
    expect(mapped(after.id).actualAccountId).toBeNull();
  });

  it('refuses a missing start date unless it undoes that replacement', async () => {
    const { before, after } = seed();
    const third = store().registerAccount(
      { provider: 'fixture', connectionId: 'connection-third' },
      'account-1',
      { ...definition, name: 'Unrelated' },
    );
    // Not a replacement at all: a missing start date.
    const plain = await send(`/accounts/${after.id}/map`, {
      actualAccountId: 'actual-checking',
    }).expect(400);
    expect(plain.body.reason).toBe('invalid-financial-date');
    // A replacement nothing recorded: no undo to make.
    const undone = await send(`/accounts/${third.id}/map`, {
      actualAccountId: 'actual-checking',
      replaces: before.id,
    }).expect(409);
    expect(undone.body.reason).toBe('financial-undo-expired');
    expect(mapped(before.id).actualAccountId).toBe('actual-checking');
    expect(mapped(third.id).actualAccountId).toBeNull();
  });

  it('maps a lookalike the owner says is a different account, and does not ask again', async () => {
    const { before, after } = seed();
    // The preview with the confirmation plans it and stores nothing.
    await send(`/accounts/${after.id}/preview`, {
      ...body,
      actualAccountId: 'actual-elsewhere',
      budgetCurrency: 'USD',
      confirmDistinct: before.id,
    }).expect(200);
    expect(mapped(after.id).actualAccountId).toBeNull();
    await send(`/accounts/${after.id}/map`, {
      ...body,
      actualAccountId: 'actual-elsewhere',
      confirmDistinct: before.id,
    }).expect(200);
    expect(mapped(after.id).actualAccountId).toBe('actual-elsewhere');
    expect(mapped(before.id).actualAccountId).toBe('actual-checking');
    // A refresh re-sends the account; unmapped and mapped plainly again, it
    // is not refused, and neither account is listed as the other's.
    store().registerAccount(relinked, 'account-1', lookalike);
    store().unmapAccount(after.id, fileId);
    const list = await send('/accounts').expect(200);
    expect(
      list.body.data.find((a: { id: string }) => a.id === after.id).looksLike,
    ).toBeNull();
    await send(`/accounts/${after.id}/map`, body).expect(200);
    store().unmapAccount(before.id, fileId);
    await send(`/accounts/${before.id}/map`, {
      ...body,
      actualAccountId: 'actual-other',
    }).expect(200);
  });

  it('never counts two accounts of one connection as one bank account', async () => {
    // Two cards on one login that report the same last digits.
    const first = store().registerAccount(old, 'card-a', lookalike);
    const second = store().registerAccount(old, 'card-b', lookalike);
    await send(`/accounts/${first.id}/map`, body).expect(200);
    const list = await send('/accounts').expect(200);
    expect(
      list.body.data.find((a: { id: string }) => a.id === second.id).looksLike,
    ).toBeNull();
    // A replacement cannot unmap its sibling.
    const replaced = await send(`/accounts/${second.id}/map`, {
      ...body,
      replaces: first.id,
    }).expect(409);
    expect(replaced.body.reason).toBe('financial-replace-mismatch');
    expect(mapped(first.id).actualAccountId).toBe('actual-checking');
    expect(mapped(second.id).actualAccountId).toBeNull();
    await send(`/accounts/${second.id}/map`, body).expect(200);
  });

  it('refuses a preview of a replacement for an account mapped elsewhere, as the mapping does', async () => {
    const { before, after } = seed();
    store().mapAccount(after.id, fileId, 'actual-elsewhere', null, {
      confirmDistinct: before.id,
    });
    const response = await send(`/accounts/${after.id}/preview`, {
      ...body,
      budgetCurrency: 'USD',
      replaces: before.id,
    }).expect(400);
    expect(response.body.reason).toBe('invalid-financial-replacement');
    expect(mapped(after.id).actualAccountId).toBe('actual-elsewhere');
    expect(mapped(before.id).actualAccountId).toBe('actual-checking');
  });

  it('refuses a confirmation naming another account than the one it looks like, and records only the one the owner saw', async () => {
    const { before, after } = seed();
    // A second link of the same bank account, mapped elsewhere in the budget.
    const third = store().registerAccount(
      { provider: 'fixture', connectionId: 'connection-third' },
      'account-1',
      lookalike,
    );
    await send(`/accounts/${third.id}/map`, {
      ...body,
      actualAccountId: 'actual-other',
      confirmDistinct: before.id,
    }).expect(200);
    let list = await send('/accounts').expect(200);
    const named = list.body.data.find(
      (a: { id: string }) => a.id === after.id,
    ).looksLike;
    expect([before.id, third.id]).toContain(named);
    const other = named === before.id ? third.id : before.id;
    for (const path of ['preview', 'map']) {
      const response = await send(`/accounts/${after.id}/${path}`, {
        ...body,
        actualAccountId: 'actual-elsewhere',
        budgetCurrency: path === 'preview' ? 'USD' : undefined,
        confirmDistinct: other,
      }).expect(409);
      expect(response.body.reason).toBe('financial-distinct-changed');
    }
    expect(mapped(after.id).actualAccountId).toBeNull();
    await send(`/accounts/${after.id}/map`, {
      ...body,
      actualAccountId: 'actual-elsewhere',
      confirmDistinct: named,
    }).expect(200);
    // Only the account the owner saw was recorded: mapped again, it is
    // asked about the other, and then not again.
    store().unmapAccount(after.id, fileId);
    const again = await send(`/accounts/${after.id}/map`, {
      ...body,
      actualAccountId: 'actual-elsewhere',
    }).expect(409);
    expect(again.body.reason).toBe('financial-account-looks-mapped');
    list = await send('/accounts').expect(200);
    expect(
      list.body.data.find((a: { id: string }) => a.id === after.id).looksLike,
    ).toBe(other);
    await send(`/accounts/${after.id}/map`, {
      ...body,
      actualAccountId: 'actual-elsewhere',
      confirmDistinct: other,
    }).expect(200);
    store().unmapAccount(after.id, fileId);
    await send(`/accounts/${after.id}/map`, {
      ...body,
      actualAccountId: 'actual-elsewhere',
    }).expect(200);
  });

  describe('an account given a new ID inside the same connection', () => {
    // The bank account reported again as account-2, once the connection's
    // latest batch no longer carries account-1.
    function batch(version: number, accounts: string[]) {
      store().ingestBatch({
        source: old,
        version,
        observedAt: '2026-11-30T12:00:00Z',
        accounts: accounts.map(externalId => ({
          externalId,
          definition: lookalike,
        })),
        transactions: [],
        coverage: { kind: 'partial', removed: [] },
        rejected: [],
      });
    }
    it('flags it and replaces the gone account, but leaves a sibling still reported alone', async () => {
      batch(1, ['account-1']);
      const gone = store().accountList()[0];
      store().mapAccount(gone.id, fileId, 'actual-checking', '2026-11-01');
      // Both reported: two accounts of one login, never one bank account.
      batch(2, ['account-1', 'account-2']);
      const fresh = store()
        .accountList()
        .find(a => a.id !== gone.id)!;
      let list = await send('/accounts').expect(200);
      expect(
        list.body.data.find((a: { id: string }) => a.id === fresh.id).looksLike,
      ).toBeNull();
      const sibling = await send(`/accounts/${fresh.id}/map`, {
        ...body,
        replaces: gone.id,
      }).expect(409);
      expect(sibling.body.reason).toBe('financial-replace-mismatch');
      // The next batch no longer carries account-1: it was given a new ID.
      batch(3, ['account-2']);
      list = await send('/accounts').expect(200);
      expect(
        list.body.data.find((a: { id: string }) => a.id === fresh.id).looksLike,
      ).toBe(gone.id);
      const plain = await send(`/accounts/${fresh.id}/map`, body).expect(409);
      expect(plain.body.reason).toBe('financial-account-looks-mapped');
      const planBefore = store().projection(fileId, 'USD');
      await send(`/accounts/${fresh.id}/map`, {
        ...body,
        replaces: gone.id,
      }).expect(200);
      expect(mapped(fresh.id).actualAccountId).toBe('actual-checking');
      expect(mapped(gone.id).actualAccountId).toBeNull();
      // Undone, though the connection still reports the new account and no
      // longer the old one: back exactly.
      await send(`/accounts/${gone.id}/map`, {
        actualAccountId: 'actual-checking',
        replaces: fresh.id,
      }).expect(200);
      expect(mapped(gone.id)).toEqual({
        actualAccountId: 'actual-checking',
        importStartDate: '2026-11-01',
      });
      expect(mapped(fresh.id)).toEqual({
        actualAccountId: null,
        importStartDate: null,
      });
      expect(store().projection(fileId, 'USD')).toEqual(planBefore);
      // The undo leaves nothing to undo: the new account cannot take the
      // old one's place back without a start date of its own.
      const redo = await send(`/accounts/${fresh.id}/map`, {
        actualAccountId: 'actual-checking',
        replaces: gone.id,
      }).expect(409);
      expect(redo.body.reason).toBe('financial-undo-expired');
    });
  });

  describe('how long a replacement can be undone', () => {
    function undo(before: { id: string }, after: { id: string }) {
      return send(`/accounts/${before.id}/map`, {
        actualAccountId: 'actual-checking',
        replaces: after.id,
      });
    }

    it('refuses the undo once a sync has written a row of the new account', async () => {
      const { before, after } = seed();
      await send(`/accounts/${after.id}/map`, {
        ...body,
        replaces: before.id,
      }).expect(200);
      const rent = store()
        .transactions()
        .find(t => t.accountId === after.id)!;
      store().acknowledgeLedger(fileId, {
        transactions: [{ canonicalId: rent.id, actualTransactionId: 'row-1' }],
        removals: [],
      });
      const response = await undo(before, after).expect(409);
      expect(response.body.reason).toBe('financial-undo-expired');
      expect(mapped(after.id).actualAccountId).toBe('actual-checking');
      expect(mapped(before.id).actualAccountId).toBeNull();
    });

    it('refuses the undo once the new account was unmapped, and when nothing was replaced', async () => {
      const { before, after } = seed();
      await send(`/accounts/${after.id}/map`, {
        ...body,
        replaces: before.id,
      }).expect(200);
      store().unmapAccount(after.id, fileId);
      store().mapAccount(after.id, fileId, 'actual-checking', '2026-11-01', {
        confirmDistinct: before.id,
      });
      const response = await undo(before, after).expect(409);
      expect(response.body.reason).toBe('financial-undo-expired');
      expect(mapped(before.id).actualAccountId).toBeNull();
    });

    it('refuses the undo once a sync records a new row, after re-acknowledging an old one', async () => {
      const { before, after } = seed();
      store().ingest(relinked, [observation(after.id, 'coffee', '-450')]);
      const rows = store()
        .transactions()
        .filter(t => t.accountId === after.id);
      const rent = rows.find(t => t.amount.minor === '-120000')!;
      const coffee = rows.find(t => t.amount.minor === '-450')!;
      // The new account's rent already paired with a budget row (as an
      // adopted row is), while both links import here.
      store().mapAccount(after.id, fileId, 'actual-checking', '2026-11-01', {
        confirmDistinct: before.id,
      });
      const ack = (canonicalId: string, actualTransactionId: string) =>
        store().acknowledgeLedger(fileId, {
          transactions: [{ canonicalId, actualTransactionId }],
          removals: [],
        });
      ack(rent.id, 'row-rent');
      await send(`/accounts/${after.id}/map`, {
        ...body,
        replaces: before.id,
      }).expect(200);
      // The next sync acknowledges the same pair again, then a genuinely
      // new row: that ends the undo.
      ack(rent.id, 'row-rent');
      ack(coffee.id, 'row-coffee');
      const response = await undo(before, after).expect(409);
      expect(response.body.reason).toBe('financial-undo-expired');
    });

    it('still undoes when the same pair is acknowledged again', async () => {
      const { before, after } = seed();
      const rent = store()
        .transactions()
        .find(t => t.accountId === after.id)!;
      store().mapAccount(after.id, fileId, 'actual-checking', '2026-11-01', {
        confirmDistinct: before.id,
      });
      store().acknowledgeLedger(fileId, {
        transactions: [
          { canonicalId: rent.id, actualTransactionId: 'row-rent' },
        ],
        removals: [],
        openings: [
          { financialAccountId: after.id, actualTransactionId: 'row-open' },
        ],
      });
      await send(`/accounts/${after.id}/map`, {
        ...body,
        replaces: before.id,
      }).expect(200);
      store().acknowledgeLedger(fileId, {
        transactions: [
          { canonicalId: rent.id, actualTransactionId: 'row-rent' },
        ],
        removals: [],
        openings: [
          { financialAccountId: after.id, actualTransactionId: 'row-open' },
        ],
      });
      await undo(before, after).expect(200);
      expect(mapped(before.id)).toEqual({
        actualAccountId: 'actual-checking',
        importStartDate: '2026-11-01',
      });
      expect(mapped(after.id).actualAccountId).toBeNull();
    });
  });

  it('refuses to replace an investment account, or with one, and changes nothing', async () => {
    const investment = { ...definition, type: 'investment' as const };
    const { before } = seed();
    // The new account is an investment account.
    const after = store().registerAccount(
      { provider: 'fixture', connectionId: 'connection-new-broker' },
      'account-7',
      investment,
    );
    // The old account is one, mapped off budget elsewhere in the budget.
    const oldBroker = store().registerAccount(
      { provider: 'fixture', connectionId: 'connection-broker' },
      'account-9',
      investment,
    );
    store().mapAccount(oldBroker.id, fileId, 'actual-brokerage', null, {
      offBudget: true,
    });
    const newBank = store().registerAccount(
      { provider: 'fixture', connectionId: 'connection-bank' },
      'account-8',
      definition,
    );
    for (const [id, replaces, actualAccountId] of [
      [after.id, before.id, 'actual-checking'],
      [newBank.id, oldBroker.id, 'actual-brokerage'],
    ] as const) {
      for (const path of ['map', 'preview']) {
        const response = await send(`/accounts/${id}/${path}`, {
          actualAccountId,
          importStartDate: '2026-11-01',
          offBudget: true,
          replaces,
          ...(path === 'preview' ? { budgetCurrency: 'USD' } : {}),
        }).expect(409);
        expect(response.body.reason).toBe('financial-replace-investment');
      }
      expect(mapped(replaces).actualAccountId).toBe(actualAccountId);
      expect(mapped(id).actualAccountId).toBeNull();
    }
  });

  describe('adopting the old rows in the replacement', () => {
    // The old account's rent and opening are in the budget; the replacement
    // pairs the new account's rent and opening with those same budget rows.
    function seedInBudget() {
      const { before, after } = seed();
      // Both report a balance, so each plans an opening.
      for (const connection of [old, relinked]) {
        store().ingestBatch({
          source: connection,
          version: 2,
          observedAt: '2026-11-30T12:00:00Z',
          accounts: [
            {
              externalId: 'account-1',
              definition: lookalike,
              balance: {
                current: { code: 'USD', scale: 2, minor: '100000' },
                asOf: '2026-11-30T12:00:00Z',
              },
            },
          ],
          transactions: [],
          coverage: { kind: 'partial', removed: [] },
          rejected: [],
        });
      }
      const rentOf = (id: string) =>
        store()
          .transactions()
          .find(t => t.accountId === id)!.id;
      store().acknowledgeLedger(fileId, {
        transactions: [
          { canonicalId: rentOf(before.id), actualTransactionId: 'row-rent' },
        ],
        removals: [],
        openings: [
          { financialAccountId: before.id, actualTransactionId: 'row-open' },
        ],
      });
      return {
        before,
        after,
        oldRent: rentOf(before.id),
        newRent: rentOf(after.id),
      };
    }
    function plan() {
      const {
        upserts,
        openings = [],
        deletions,
      } = store().projection(fileId, 'USD');
      return { upserts, openings, deletions };
    }
    function rowOf(canonicalId: string) {
      return plan().upserts.find(u => u.canonicalId === canonicalId)
        ?.actualTransactionId;
    }

    it('records the adopted rows and opening in the same call, and undoes back exactly', async () => {
      const { before, after, newRent } = seedInBudget();
      // The old account also had a row the bank removed, and the budget
      // applied the removal: its link says so, and the undo must keep it.
      const [coffee] = store().ingest(old, [
        { ...observation(before.id, 'coffee', '-450'), version: 2 },
      ]);
      store().acknowledgeLedger(fileId, {
        transactions: [
          { canonicalId: coffee.id, actualTransactionId: 'row-coffee' },
        ],
        removals: [],
      });
      store().ingest(old, [
        {
          ...observation(before.id, 'coffee', '-450'),
          version: 3,
          status: 'removed',
        },
      ]);
      store().acknowledgeLedger(fileId, {
        transactions: [],
        removals: [coffee.id],
      });
      const planBefore = plan();
      expect(planBefore.deletions).toEqual([
        expect.objectContaining({
          actualTransactionId: 'row-coffee',
          removalAcknowledged: true,
        }),
      ]);
      expect(
        planBefore.openings.find(o => o.financialAccountId === before.id)
          ?.actualTransactionId,
      ).toBe('row-open');
      await send(`/accounts/${after.id}/map`, {
        ...body,
        replaces: before.id,
        adopt: [{ canonicalId: newRent, actualTransactionId: 'row-rent' }],
        adoptOpening: 'row-open',
      }).expect(200);
      expect(rowOf(newRent)).toBe('row-rent');
      expect(
        plan().openings.find(o => o.financialAccountId === after.id)
          ?.actualTransactionId,
      ).toBe('row-open');
      // The next sync acknowledges the adopted pairs again: undo stays.
      store().acknowledgeLedger(fileId, {
        transactions: [
          { canonicalId: newRent, actualTransactionId: 'row-rent' },
        ],
        removals: [],
        openings: [
          { financialAccountId: after.id, actualTransactionId: 'row-open' },
        ],
      });
      await send(`/accounts/${before.id}/map`, {
        actualAccountId: 'actual-checking',
        replaces: after.id,
      }).expect(200);
      expect(plan()).toEqual(planBefore);
      expect(mapped(before.id)).toEqual({
        actualAccountId: 'actual-checking',
        importStartDate: '2026-11-01',
      });
      expect(mapped(after.id)).toEqual({
        actualAccountId: null,
        importStartDate: null,
      });
    });

    it("previews a replacement with the old account's rows and opening in this budget, and stores nothing", async () => {
      const { before, after, oldRent } = seedInBudget();
      const planBefore = plan();
      const response = await send(`/accounts/${after.id}/preview`, {
        ...body,
        budgetCurrency: 'USD',
        replaces: before.id,
      }).expect(200);
      expect(response.body.data.replaced).toEqual({
        rows: [{ canonicalId: oldRent, actualTransactionId: 'row-rent' }],
        opening: 'row-open',
        undo: 'exact',
      });
      expect(plan()).toEqual(planBefore);
      expect(mapped(before.id).actualAccountId).toBe('actual-checking');
      // A plain preview has none.
      store().unmapAccount(before.id, fileId);
      const plain = await send(`/accounts/${after.id}/preview`, {
        ...body,
        budgetCurrency: 'USD',
      }).expect(200);
      expect(plain.body.data.replaced).toBeUndefined();
    });

    it('refuses an adoption that does not hold, and changes nothing', async () => {
      const { before, after, oldRent, newRent } = seedInBudget();
      // The old account held three rows; the new one reports two more.
      const [oldCoffee, oldFee] = store().ingest(old, [
        { ...observation(before.id, 'coffee', '-450'), version: 2 },
        { ...observation(before.id, 'fee', '-300'), version: 2 },
      ]);
      store().acknowledgeLedger(fileId, {
        transactions: [
          { canonicalId: oldCoffee.id, actualTransactionId: 'row-coffee' },
          { canonicalId: oldFee.id, actualTransactionId: 'row-fee' },
        ],
        removals: [],
      });
      const [newFee] = store()
        .ingest(relinked, [
          { ...observation(after.id, 'fee', '-300'), version: 2 },
        ])
        .map(t => t.id);
      const planBefore = plan();
      for (const [extra, status, reason] of [
        // Another account's transaction.
        [
          { adopt: [{ canonicalId: oldRent, actualTransactionId: 'row-x' }] },
          409,
          'financial-adoption-mismatch',
        ],
        // One canonical transaction to two budget rows.
        [
          {
            adopt: [
              { canonicalId: newRent, actualTransactionId: 'row-rent' },
              { canonicalId: newRent, actualTransactionId: 'row-coffee' },
            ],
          },
          409,
          'financial-transaction-already-mapped',
        ],
        // Two canonical transactions to one budget row.
        [
          {
            adopt: [
              { canonicalId: newRent, actualTransactionId: 'row-rent' },
              { canonicalId: newFee, actualTransactionId: 'row-rent' },
            ],
          },
          409,
          'financial-transaction-already-mapped',
        ],
        // One row as a transaction and as the opening: only the old
        // opening's row may be the opening, and it is never a transaction.
        [
          {
            adopt: [{ canonicalId: newFee, actualTransactionId: 'row-fee' }],
            adoptOpening: 'row-fee',
          },
          409,
          'financial-adoption-mismatch',
        ],
        // A budget row that is not the old account's: a free row of the
        // user's own, or the old opening named as a transaction.
        [
          {
            adopt: [{ canonicalId: newRent, actualTransactionId: 'row-free' }],
          },
          409,
          'financial-adoption-mismatch',
        ],
        [
          {
            adopt: [{ canonicalId: newRent, actualTransactionId: 'row-open' }],
          },
          409,
          'financial-adoption-mismatch',
        ],
        [{ adoptOpening: 'row-free' }, 409, 'financial-adoption-mismatch'],
        // Malformed.
        [{ adopt: 'row-rent' }, 400, 'invalid-financial-adoption'],
        [
          { adopt: [{ canonicalId: newRent }] },
          400,
          'invalid-financial-adoption',
        ],
        [{ adoptOpening: 7 }, 400, 'invalid-financial-adoption'],
      ] as const) {
        const response = await send(`/accounts/${after.id}/map`, {
          ...body,
          replaces: before.id,
          ...extra,
        }).expect(status);
        expect(response.body.reason).toBe(reason);
        expect(plan()).toEqual(planBefore);
        expect(mapped(before.id).actualAccountId).toBe('actual-checking');
        expect(mapped(after.id).actualAccountId).toBeNull();
      }
    });

    it('adopts only in a replacement, never in a plain mapping or an undo', async () => {
      const { before, after, newRent, oldRent } = seedInBudget();
      const plain = await send(`/accounts/${after.id}/map`, {
        ...body,
        actualAccountId: 'actual-elsewhere',
        confirmDistinct: before.id,
        adopt: [{ canonicalId: newRent, actualTransactionId: 'row-y' }],
      }).expect(400);
      expect(plain.body.reason).toBe('invalid-financial-adoption');
      await send(`/accounts/${after.id}/map`, {
        ...body,
        replaces: before.id,
      }).expect(200);
      const undo = await send(`/accounts/${before.id}/map`, {
        actualAccountId: 'actual-checking',
        replaces: after.id,
        adopt: [{ canonicalId: oldRent, actualTransactionId: 'row-z' }],
      }).expect(400);
      expect(undo.body.reason).toBe('invalid-financial-adoption');
      expect(mapped(after.id).actualAccountId).toBe('actual-checking');
    });

    it.each([
      ['while its removal waits to be applied', false],
      ['once its removal was applied', true],
    ])(
      'refuses to undo once the bank removed an adopted row, %s, and changes nothing',
      async (_, applied) => {
        const { before, after, newRent } = seedInBudget();
        await send(`/accounts/${after.id}/map`, {
          ...body,
          replaces: before.id,
          adopt: [{ canonicalId: newRent, actualTransactionId: 'row-rent' }],
          adoptOpening: 'row-open',
        }).expect(200);
        store().ingest(relinked, [
          {
            ...observation(after.id, 'rent', '-120000'),
            version: 2,
            status: 'removed',
          },
        ]);
        if (applied) {
          store().acknowledgeLedger(fileId, {
            transactions: [],
            removals: [newRent],
          });
        }
        const planBefore = plan();
        const undo = await send(`/accounts/${before.id}/map`, {
          actualAccountId: 'actual-checking',
          replaces: after.id,
        }).expect(409);
        expect(undo.body.reason).toBe('financial-undo-expired');
        expect(plan()).toEqual(planBefore);
        expect(mapped(after.id).actualAccountId).toBe('actual-checking');
        expect(mapped(before.id).actualAccountId).toBeNull();
      },
    );

    it('keeps a few thousand links in the sealed record within its bound, and undoes them all', async () => {
      const { before, after } = seedInBudget();
      const count = 3000;
      const rows = store().ingest(
        old,
        Array.from({ length: count }, (_, i) => ({
          ...observation(before.id, `row-${i}`, `-${100 + i}`),
          version: 2,
        })),
      );
      store().acknowledgeLedger(fileId, {
        transactions: rows.map((row, i) => ({
          canonicalId: row.id,
          actualTransactionId: `budget-row-${i}`,
        })),
        removals: [],
      });
      const planBefore = plan();
      const payload = (): number => {
        const row: unknown = getAccountDb()
          .db.prepare(
            'SELECT payload FROM financial_accounts WHERE profile_id=? AND id=?',
          )
          .get(ME, after.id);
        return typeof row === 'object' &&
          row !== null &&
          'payload' in row &&
          typeof row.payload === 'string'
          ? row.payload.length
          : 0;
      };
      const empty = payload();
      await send(`/accounts/${after.id}/map`, {
        ...body,
        replaces: before.id,
      }).expect(200);
      // The bound: under 200 bytes sealed per link (a link is two IDs and
      // two flags), so 3,000 links stay under 600 KB. The record lives only
      // until the new account's first sync write here.
      expect((payload() - empty) / (count + 1)).toBeLessThan(200);
      await send(`/accounts/${before.id}/map`, {
        actualAccountId: 'actual-checking',
        replaces: after.id,
      }).expect(200);
      expect(plan()).toEqual(planBefore);
      // 3,000 real rows are sealed, linked and planned: a slow CI runner
      // needs more than the default 5 s.
    }, 30_000);

    it('keeps only the start date for the undo of an account above the link limit, and says so in the preview', () => {
      const { before, after, newRent } = seedInBudget();
      const [coffee] = store().ingest(old, [
        { ...observation(before.id, 'coffee', '-450'), version: 2 },
      ]);
      store().acknowledgeLedger(fileId, {
        transactions: [
          { canonicalId: coffee.id, actualTransactionId: 'row-coffee' },
        ],
        removals: [],
      });
      // Two links: one at the limit keeps them, one below it does not.
      const limited = (limit: number) =>
        createFinancialStore(getAccountDb().db, vault, ME, {
          snapshotLinkLimit: limit,
        });
      const previewWith = (limit: number) =>
        limited(limit).previewMapping(
          after.id,
          fileId,
          'actual-checking',
          '2026-11-01',
          'USD',
          { replaces: before.id },
        ).replaced?.undo;
      expect(previewWith(2)).toBe('exact');
      expect(previewWith(1)).toBe('start-date');
      // Adoption still holds to the old mapping, though it is not kept.
      limited(1).mapAccount(after.id, fileId, 'actual-checking', '2026-11-01', {
        replaces: before.id,
        adopt: [{ canonicalId: newRent, actualTransactionId: 'row-rent' }],
      });
      expect(
        createFinancialRepository(getAccountDb().db, vault, ME).definition(
          after.id,
        ).replaced?.[fileId],
      ).toEqual({ account: before.id, importStartDate: '2026-11-01' });
      limited(1).mapAccount(before.id, fileId, 'actual-checking', undefined, {
        replaces: after.id,
      });
      expect(mapped(before.id)).toEqual({
        actualAccountId: 'actual-checking',
        importStartDate: '2026-11-01',
      });
      expect(
        plan().openings.find(o => o.financialAccountId === before.id)
          ?.actualTransactionId,
      ).toBeNull();
    });

    it('undoes a replacement recorded before the mapping was kept, putting back the start date', async () => {
      const { before, after } = seedInBudget();
      await send(`/accounts/${after.id}/map`, {
        ...body,
        importStartDate: '2026-11-15',
        replaces: before.id,
      }).expect(200);
      // As #96 wrote it: the account and its start date, no mapping.
      const repository = createFinancialRepository(
        getAccountDb().db,
        vault,
        ME,
      );
      const definition = repository.definition(after.id);
      const { mapping: _dropped, ...legacy } = definition.replaced?.[
        fileId
      ] ?? {
        account: '',
        importStartDate: null,
      };
      repository.updateDefinition(after.id, {
        ...definition,
        replaced: { [fileId]: legacy },
      });
      await send(`/accounts/${before.id}/map`, {
        actualAccountId: 'actual-checking',
        replaces: after.id,
      }).expect(200);
      expect(mapped(before.id)).toEqual({
        actualAccountId: 'actual-checking',
        importStartDate: '2026-11-01',
      });
      // Only the start date: the rows' links were not kept.
      expect(
        plan().openings.find(o => o.financialAccountId === before.id)
          ?.actualTransactionId,
      ).toBeNull();
    });
  });

  it('refuses a replacement sent with a move, or a malformed one', async () => {
    const { before, after } = seed();
    for (const extra of [
      { replaces: before.id, moveFrom: 'actual-checking' },
      { replaces: 42 },
      { confirmDistinct: true },
      { confirmDistinct: 42 },
    ]) {
      await send(`/accounts/${after.id}/map`, { ...body, ...extra }).expect(
        400,
      );
    }
    expect(mapped(after.id).actualAccountId).toBeNull();
  });
});

describe('financial accounts and how many payloads they open', () => {
  // The real vault, counting how many sealed payloads are opened.
  let opened = 0;
  const counting = {
    seal: vault.seal,
    open(value: string, context: string) {
      opened++;
      return vault.open(value, context);
    },
  };
  function counted() {
    return createFinancialStore(getAccountDb().db, counting, ME);
  }
  const bank = { provider: 'fixture', connectionId: 'connection-many' };
  function many(count: number) {
    return Array.from({ length: count }, (_, i) =>
      counted().registerAccount(bank, `account-${i}`, {
        ...definition,
        fingerprint: `fixture|ins-1|bank|${1000 + i}`,
      }),
    );
  }

  it('opens one account, not the whole profile, when a refresh re-sends it', () => {
    many(30);
    opened = 0;
    counted().registerAccount(bank, 'account-7', {
      ...definition,
      fingerprint: 'fixture|ins-1|bank|1007',
    });
    expect(opened).toBeLessThanOrEqual(3);
  });

  it('opens each account once to list them, and only the mapped ones to map one', () => {
    const accounts = many(30);
    counted().mapAccount(accounts[0].id, fileId, 'actual-checking', null);
    opened = 0;
    counted().accountList(fileId);
    expect(opened).toBeLessThanOrEqual(30);
    opened = 0;
    counted().mapAccount(accounts[1].id, fileId, 'actual-checking', null);
    expect(opened).toBeLessThanOrEqual(6);
  });
});

describe('financial API portfolio', () => {
  function taxable(profileId = ME) {
    return store(profileId).resolveAccount(FIXTURE_SOURCE, 'fx-taxable').id;
  }

  it("values this profile's investment accounts, with this budget's mapping", async () => {
    store().ingestBatch(fixtureBrokerageBatch());
    // The other profile has a brokerage of its own.
    store(THEM).ingestBatch(fixtureBrokerageBatch());
    // An investment account maps only to an off-budget account, which the
    // app says; without it, or with a malformed flag, nothing is mapped.
    const refused = await send(`/accounts/${taxable()}/map`, {
      actualAccountId: 'actual-brokerage',
      importStartDate: null,
    }).expect(409);
    expect(refused.body.reason).toBe('investment-needs-off-budget');
    await send(`/accounts/${taxable()}/map`, {
      actualAccountId: 'actual-brokerage',
      importStartDate: null,
      offBudget: 'yes',
    }).expect(400);
    await send(`/accounts/${taxable()}/map`, {
      actualAccountId: 'actual-brokerage',
      importStartDate: null,
      offBudget: false,
    }).expect(409);
    expect(
      store()
        .accounts()
        .find(a => a.id === taxable()),
    ).toMatchObject({
      actualAccountId: null,
    });
    await send(`/accounts/${taxable()}/map`, {
      actualAccountId: 'actual-brokerage',
      importStartDate: null,
      offBudget: true,
    }).expect(200);

    const overview = await send('/portfolio/overview').expect(200);
    expect(overview.headers['cache-control']).toBe('no-store');
    const accounts: Array<{
      accountId: string;
      actualAccountId: string | null;
      total: unknown;
    }> = overview.body.data.accounts;
    expect(accounts).toHaveLength(2);
    expect(accounts.find(a => a.accountId === taxable())).toMatchObject({
      actualAccountId: 'actual-brokerage',
      total: FIXTURE_TAXABLE_TOTAL,
      reconciliation: { status: 'reconciled' },
    });
    expect(accounts.map(a => a.accountId)).not.toContain(taxable(THEM));

    // Every position of this profile, with the same accounts and totals.
    const holdings = await send('/portfolio/holdings').expect(200);
    expect(holdings.body.data).toMatchObject({
      accounts,
      totals: overview.body.data.totals,
    });
    // The days behind the monthly row, for the mapped account only.
    expect(Object.keys(overview.body.data.dailyValues)).toEqual([taxable()]);
    const positions: Array<{ accountId: string }> =
      holdings.body.data.positions;
    expect(positions).toHaveLength(9);
    expect(new Set(positions.map(p => p.accountId))).toEqual(
      new Set(accounts.map(a => a.accountId)),
    );

    const detail = await send(`/portfolio/accounts/${taxable()}`).expect(200);
    expect(detail.body.data.account.total).toEqual(FIXTURE_TAXABLE_TOTAL);
    expect(detail.body.data.holdings).toHaveLength(6);
    expect(detail.body.data.history).toEqual([
      expect.objectContaining({ value: FIXTURE_TAXABLE_TOTAL }),
    ]);
  });

  it('changes nothing on the reads a read-only key may ask for', async () => {
    store().ingestBatch(fixtureBrokerageBatch());
    const { db } = getAccountDb();
    const changes = () => db.prepare('SELECT total_changes() AS n').get();
    const before = changes();
    for (const path of [
      '/accounts',
      '/portfolio/overview',
      '/portfolio/holdings',
    ]) {
      await send(path).expect(200);
    }
    expect(changes()).toEqual(before);
  });

  it("answers 404 for another profile's investment account or holding, and for a bank account", async () => {
    store().ingestBatch(fixtureBrokerageBatch());
    store(THEM).ingestBatch(fixtureBrokerageBatch());
    const theirs = await send(`/portfolio/accounts/${taxable(THEM)}`).expect(
      404,
    );
    expect(theirs.body.reason).toBe('financial-account-not-found');
    const [mine] = store().portfolioHoldings().positions;
    const detail = await send(`/portfolio/holdings/${mine.holdingId}`).expect(
      200,
    );
    expect(detail.body.data.positions).not.toHaveLength(0);
    const [other] = store(THEM).portfolioHoldings().positions;
    const holding = await send(`/portfolio/holdings/${other.holdingId}`).expect(
      404,
    );
    expect(holding.body.reason).toBe('financial-portfolio-holding-not-found');
    const checking = store().registerAccount(source, 'account-1', definition);
    const bank = await send(`/portfolio/accounts/${checking.id}`).expect(404);
    expect(bank.body.reason).toBe('financial-portfolio-account-not-investment');
  });
});

describe('financial API fixture data', () => {
  function seed(fixtureData: boolean, token = 'valid-token', budget = fileId) {
    const fixtureApp = express()
      .use(express.json())
      .use(
        createFinancialRouter(profileId => store(profileId), { fixtureData }),
      );
    return request(fixtureApp)
      .post('/dev/portfolio-fixture')
      .set('x-actual-token', token)
      .set('x-actual-file-id', budget)
      .send({});
  }

  it.each([
    { env: { NODE_ENV: 'development' }, allowed: true },
    { env: { NODE_ENV: 'test' }, allowed: true },
    { env: { NODE_ENV: 'production' }, allowed: false },
    { env: {}, allowed: false },
  ])('allows fixture data when NODE_ENV is $env.NODE_ENV: $allowed', c => {
    expect(allowsFixtureData(c.env)).toBe(c.allowed);
  });

  it('has no fixture route on a deployment, and loads nothing', async () => {
    await seed(false).expect(404);
    expect(store().portfolioOverview({ fileId }).accounts).toEqual([]);
  });

  it("loads the demo investor into the caller's profile only, once", async () => {
    await seed(true).expect(200);
    await seed(true).expect(200);

    const mine = store().portfolioOverview({ fileId }).accounts;
    expect(mine.map(a => a.name).sort()).toEqual([
      '401(k)',
      'Brokerage',
      'Roth IRA',
    ]);
    expect(
      store(THEM).portfolioOverview({ fileId: userFileId }).accounts,
    ).toEqual([]);
  });
});
