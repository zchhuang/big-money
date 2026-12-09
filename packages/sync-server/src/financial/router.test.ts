import { randomBytes, randomUUID } from 'node:crypto';

import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { getAccountDb } from '#account-db';
import { createVault } from '#plaid/vault';
import { createProfileService } from '#profiles/service';

import type { Observation } from './models';
import { createFinancialRouter } from './router';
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

  it('refuses an Actual account another financial account already uses', async () => {
    const first = store().registerAccount(source, 'account-1', definition);
    const second = store().registerAccount(source, 'account-2', definition);
    store().mapAccount(first.id, fileId, 'actual-checking', null);
    const response = await send(`/accounts/${second.id}/map`, {
      actualAccountId: 'actual-checking',
      importStartDate: null,
    }).expect(409);
    expect(response.body.reason).toBe(
      'financial-actual-account-already-mapped',
    );
    expect(store().account(first.id, fileId).actualAccountId).toBe(
      'actual-checking',
    );
    expect(store().account(second.id, fileId).actualAccountId).toBeNull();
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
    return { posted: posted.id, pending: pending.id, removed: removed.id };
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
  ])('refuses %s and records nothing', async (_case, body, code, reason) => {
    const ids = seed(fileId);

    const response = await send('/acknowledge', body(ids)).expect(code);

    expect(response.body.reason).toBe(reason);
    expect(acknowledgedRows(fileId)).toEqual([]);
    expect(store().projection(fileId, 'USD').deletions).toHaveLength(1);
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
