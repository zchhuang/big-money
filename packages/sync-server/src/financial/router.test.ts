import { randomBytes, randomUUID } from 'node:crypto';

import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { getAccountDb } from '#account-db';
import { createVault } from '#plaid/vault';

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
let fileId: string;
let otherFileId: string;
let opened: string[];

function store(budget: string) {
  return createFinancialStore(getAccountDb().db, vault, budget);
}
function app(open: OpenFinancialStore = budget => store(budget)) {
  return express()
    .use(express.json())
    .use(
      createFinancialRouter(budget => {
        opened.push(budget);
        return open(budget);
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
  opened = [];
  for (const id of [fileId, otherFileId]) {
    getAccountDb().mutate(
      'INSERT INTO files (id, owner, deleted) VALUES (?, ?, 0)',
      [id, 'genericAdmin'],
    );
  }
});
afterEach(() => {
  for (const id of [fileId, otherFileId]) {
    getAccountDb().mutate('DELETE FROM financial_accounts WHERE file_id = ?', [
      id,
    ]);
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

  it("cannot read or map another budget's account", async () => {
    const theirs = store(otherFileId).registerAccount(
      source,
      'account-1',
      definition,
    );
    const listed = await send('/accounts').expect(200);
    expect(listed.body.data).toEqual([]);
    const mapped = await send(`/accounts/${theirs.id}/map`, {
      actualAccountId: 'actual-checking',
      importStartDate: null,
    }).expect(404);
    expect(mapped.body.reason).toBe('financial-account-not-found');
    expect(store(otherFileId).account(theirs.id).actualAccountId).toBeNull();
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
    const account = store(fileId).registerAccount(
      source,
      'account-1',
      definition,
    );
    const listed = await send('/accounts').expect(200);
    expect(listed.body.data).toEqual([
      {
        ...definition,
        id: account.id,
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
      actualAccountId: 'actual-checking',
      importStartDate: '2026-11-01',
    });
    expect(store(fileId).account(account.id)).toMatchObject({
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
    const account = store(fileId).registerAccount(
      source,
      'account-1',
      definition,
    );
    store(fileId).mapAccount(account.id, 'actual-checking', '2026-11-01');
    const response = await send(`/accounts/${account.id}/map`, body).expect(
      code,
    );
    expect(response.body.reason).toBe(reason);
    expect(store(fileId).account(account.id)).toMatchObject({
      actualAccountId: 'actual-checking',
      importStartDate: '2026-11-01',
    });
  });

  it('refuses an Actual account another financial account already uses', async () => {
    const first = store(fileId).registerAccount(
      source,
      'account-1',
      definition,
    );
    const second = store(fileId).registerAccount(
      source,
      'account-2',
      definition,
    );
    store(fileId).mapAccount(first.id, 'actual-checking', null);
    const response = await send(`/accounts/${second.id}/map`, {
      actualAccountId: 'actual-checking',
      importStartDate: null,
    }).expect(409);
    expect(response.body.reason).toBe(
      'financial-actual-account-already-mapped',
    );
    expect(store(fileId).account(first.id).actualAccountId).toBe(
      'actual-checking',
    );
    expect(store(fileId).account(second.id).actualAccountId).toBeNull();
  });
});
