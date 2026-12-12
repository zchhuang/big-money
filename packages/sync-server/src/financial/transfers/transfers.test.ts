import { randomBytes, randomUUID } from 'node:crypto';

import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { getAccountDb } from '#account-db';
import type { Observation } from '#financial/models';
import { createFinancialRouter } from '#financial/router';
import { createFinancialStore } from '#financial/store';
import { createVault } from '#plaid/vault';
import { createProfileService } from '#profiles/service';

// Transfer matching end to end: ingestion finds the match, the plan lists it
// for the budget, and the budget's reports change it.
const vault = createVault(randomBytes(32));
const profiles = createProfileService(getAccountDb().db);
// valid-token signs in as genericAdmin, owner of fileId and otherFileId;
// valid-token-user as genericUser, owner of userFileId.
const ME = profiles.ensurePersonalProfile('genericAdmin');
const THEM = profiles.ensurePersonalProfile('genericUser');
let fileId: string;
let otherFileId: string;
let userFileId: string;

function store(profileId = ME) {
  return createFinancialStore(getAccountDb().db, vault, profileId);
}
function send(
  path: string,
  body: object,
  budget = fileId,
  token = 'valid-token',
) {
  return request(
    express()
      .use(express.json())
      .use(createFinancialRouter(profileId => store(profileId))),
  )
    .post(path)
    .set('x-actual-token', token)
    .set('x-actual-file-id', budget)
    .send(body);
}
async function plan(budget = fileId) {
  const response = await send(
    '/plan',
    { budgetCurrency: 'USD' },
    budget,
  ).expect(200);
  return response.body.data;
}

beforeEach(() => {
  fileId = `transfers-${randomUUID()}`;
  otherFileId = `transfers-${randomUUID()}`;
  userFileId = `transfers-${randomUUID()}`;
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
    getAccountDb().mutate('DELETE FROM files WHERE id = ?', [id]);
  }
});

const bank = { provider: 'fixture', connectionId: 'connection-transfers' };
function observation(
  account: { id: string; externalId: string },
  externalId: string,
  patch: Partial<Observation>,
): Observation {
  return {
    externalId,
    accountId: account.id,
    sourceAccountId: account.externalId,
    version: 1,
    observedAt: '2026-11-12T12:00:00Z',
    date: '2026-11-10',
    amount: { code: 'USD', scale: 2, minor: '-50000' },
    description: 'Fixture activity',
    status: 'posted',
    verification: 'verified',
    raw: { fixture: true },
    ...patch,
  };
}
// Checking and savings mapped into the budget, a transfer of 500.00 between
// them, and an unrelated purchase.
function seed({ oneBudgetAccount = false, proposed = false } = {}) {
  const financial = store();
  const checking = financial.registerAccount(bank, 'checking', {
    name: 'Fixture checking',
    type: 'bank',
    currency: { code: 'USD', scale: 2 },
  });
  const savings = financial.registerAccount(bank, 'savings', {
    name: 'Fixture savings',
    type: 'bank',
    currency: { code: 'USD', scale: 2 },
  });
  financial.mapAccount(checking.id, fileId, 'actual-checking', null);
  financial.mapAccount(
    savings.id,
    fileId,
    oneBudgetAccount ? 'actual-checking' : 'actual-savings',
    null,
  );
  const [out, inflow] = financial.ingest(bank, [
    observation({ id: checking.id, externalId: 'checking' }, 'out', {
      description: 'Online transfer',
    }),
    observation({ id: savings.id, externalId: 'savings' }, 'in', {
      date: '2026-11-12',
      amount: { code: 'USD', scale: 2, minor: '50000' },
      // Without a signal on this side the pair is only proposed.
      description: proposed ? 'Fixture deposit' : 'Transfer from checking',
    }),
    observation({ id: checking.id, externalId: 'checking' }, 'coffee', {
      amount: { code: 'USD', scale: 2, minor: '-450' },
    }),
  ]);
  return { checking, savings, out: out.id, in: inflow.id };
}
function report(
  matchId: string,
  revision: number,
  outcome: string,
  budget = fileId,
  token = 'valid-token',
) {
  return send(
    '/acknowledge',
    {
      transactions: [],
      removals: [],
      transfers: [{ matchId, revision, outcome }],
    },
    budget,
    token,
  );
}

describe('transfer matching', () => {
  it('lists a transfer between two budget accounts, and records that the budget linked it', async () => {
    const ids = seed();
    const [match] = store().transferMatches();
    expect(match).toMatchObject({
      outTransactionId: ids.out,
      inTransactionId: ids.in,
      status: 'linked',
      decidedBy: 'automatic',
      revision: 1,
    });

    expect(await plan()).toMatchObject({
      transfers: [
        {
          matchId: match.id,
          revision: 1,
          out: {
            canonicalId: ids.out,
            actualTransactionId: null,
            importedId: `big-money:${ids.out}`,
            account: 'actual-checking',
          },
          in: {
            canonicalId: ids.in,
            actualTransactionId: null,
            importedId: `big-money:${ids.in}`,
            account: 'actual-savings',
          },
          decidedBy: 'automatic',
          linkedHere: false,
          linkedAt: null,
        },
      ],
      unlinks: [],
    });

    const before = Date.now();
    await report(match.id, 1, 'linked').expect(200);
    const [listed] = (await plan()).transfers;
    expect(listed).toMatchObject({ matchId: match.id, linkedHere: true });
    expect(Date.parse(listed.linkedAt ?? '')).toBeGreaterThanOrEqual(
      before - 1000,
    );
    // Another budget of the profile, where the accounts are not mapped,
    // gets nothing.
    expect(await plan(otherFileId)).toMatchObject({
      transfers: [],
      unlinks: [],
    });
  });

  it('rejects a match the user unlinked in the budget, for good', async () => {
    seed();
    const [match] = store().transferMatches();
    await report(match.id, 1, 'linked').expect(200);

    await report(match.id, 1, 'unlinked-by-user').expect(200);

    expect(store().transferMatches()).toEqual([
      expect.objectContaining({
        id: match.id,
        status: 'rejected',
        decidedBy: 'user',
        revision: 2,
      }),
    ]);
    // Already undone in the budget: neither linked nor unlinked again.
    expect(await plan()).toMatchObject({ transfers: [], unlinks: [] });
    // A later sync of the bank does not match the pair again.
    store().ingest(bank, []);
    expect(store().transferMatches()).toHaveLength(1);
    expect(store().transferMatches()[0].status).toBe('rejected');
  });

  it('lists an unlink where the budget linked a transfer the bank since removed, until the budget reports it done', async () => {
    const ids = seed();
    const [match] = store().transferMatches();
    await report(match.id, 1, 'linked').expect(200);

    store().ingest(bank, [
      observation({ id: ids.savings.id, externalId: 'savings' }, 'in', {
        version: 2,
        date: '2026-11-12',
        amount: { code: 'USD', scale: 2, minor: '50000' },
        status: 'removed',
      }),
    ]);

    expect(await plan()).toMatchObject({
      transfers: [],
      unlinks: [
        {
          matchId: match.id,
          revision: 2,
          out: { canonicalId: ids.out, account: 'actual-checking' },
          in: { canonicalId: ids.in, account: 'actual-savings' },
          linkedHere: true,
        },
      ],
    });
    await report(match.id, 2, 'unlinked').expect(200);
    expect((await plan()).unlinks).toEqual([]);
  });

  it('lists an unlink a budget never reported linked, so a device whose report was lost can undo its link', async () => {
    const ids = seed();
    const [match] = store().transferMatches();
    store().ingest(bank, [
      observation({ id: ids.savings.id, externalId: 'savings' }, 'in', {
        version: 2,
        date: '2026-11-12',
        amount: { code: 'USD', scale: 2, minor: '50000' },
        status: 'removed',
      }),
    ]);
    expect(store().transferMatches()[0].status).toBe('dissolved');
    expect((await plan()).unlinks).toEqual([
      expect.objectContaining({
        matchId: match.id,
        revision: 2,
        linkedHere: false,
      }),
    ]);
    await report(match.id, 2, 'unlinked').expect(200);
    expect(await plan()).toMatchObject({ transfers: [], unlinks: [] });
  });

  it('records but does not list a transfer between two bank accounts of one budget account', async () => {
    seed({ oneBudgetAccount: true });
    expect(store().transferMatches()).toEqual([
      expect.objectContaining({ status: 'linked' }),
    ]);
    expect((await plan()).transfers).toEqual([]);
  });

  it('ignores a report for an older revision', async () => {
    seed();
    const [match] = store().transferMatches();
    await report(match.id, 0, 'unlinked-by-user').expect(200);
    expect(store().transferMatches()[0]).toMatchObject({
      status: 'linked',
      revision: 1,
    });
    expect((await plan()).transfers[0].linkedHere).toBe(false);
  });

  it.each([
    [
      'a budget the accounts are not mapped in',
      () => otherFileId,
      'valid-token',
      404,
      'financial-transaction-not-in-budget',
    ],
    [
      "another profile's budget, where the match does not exist",
      () => userFileId,
      'valid-token-user',
      200,
      undefined,
    ],
  ])(
    'refuses a report from %s and changes nothing',
    async (_case, budget, token, status, reason) => {
      seed();
      // genericUser has a match of their own, so the refusal comes from
      // scoping, not from an empty profile.
      const theirs = store(THEM);
      const a = theirs.registerAccount(bank, 'a', {
        name: 'Their checking',
        type: 'bank',
        currency: { code: 'USD', scale: 2 },
      });
      const b = theirs.registerAccount(bank, 'b', {
        name: 'Their savings',
        type: 'bank',
        currency: { code: 'USD', scale: 2 },
      });
      theirs.ingest(bank, [
        observation({ id: a.id, externalId: 'a' }, 'x', {
          description: 'Transfer',
        }),
        observation({ id: b.id, externalId: 'b' }, 'y', {
          amount: { code: 'USD', scale: 2, minor: '50000' },
          description: 'Transfer',
        }),
      ]);
      expect(theirs.transferMatches()).toHaveLength(1);
      const [match] = store().transferMatches();

      const response = await report(
        match.id,
        1,
        'unlinked-by-user',
        budget(),
        token,
      ).expect(status);

      expect(response.body.reason).toBe(reason);
      expect(store().transferMatches()[0]).toMatchObject({
        status: 'linked',
        revision: 1,
      });
    },
  );

  it.each([
    ['an unknown outcome', { revision: 1, outcome: 'deleted' }],
    [
      'a revision that is not a whole number',
      { revision: '1', outcome: 'linked' },
    ],
    ['no match', { revision: 1, outcome: 'linked', matchId: 7 }],
  ])('refuses a report with %s and records nothing', async (_case, entry) => {
    seed();
    const [match] = store().transferMatches();
    const response = await send('/acknowledge', {
      transactions: [],
      removals: [],
      transfers: [{ matchId: match.id, ...entry }],
    }).expect(400);
    expect(response.body.reason).toBe('invalid-acknowledgement');
    expect((await plan()).transfers[0].linkedHere).toBe(false);
  });

  it('skips a report for a match that is gone and records the rest', async () => {
    const ids = seed();
    const [match] = store().transferMatches();
    await send('/acknowledge', {
      transactions: [{ canonicalId: ids.out, actualTransactionId: 'row-1' }],
      removals: [],
      transfers: [
        { matchId: 'gone-match', revision: 1, outcome: 'linked' },
        { matchId: match.id, revision: 1, outcome: 'linked' },
      ],
    }).expect(200);
    expect((await plan()).transfers[0]).toMatchObject({
      linkedHere: true,
      out: { actualTransactionId: 'row-1' },
    });
  });

  it('records nothing of a report whose other entries are refused', async () => {
    const ids = seed();
    const [match] = store().transferMatches();
    await send('/acknowledge', {
      transactions: [{ canonicalId: ids.out, actualTransactionId: 'row-1' }],
      removals: [],
      transfers: [
        { matchId: match.id, revision: 1, outcome: 'linked' },
        { matchId: match.id, revision: 1, outcome: 'deleted' },
      ],
    }).expect(400);
    const current = await plan();
    expect(current.transfers[0]).toMatchObject({
      linkedHere: false,
      out: { actualTransactionId: null },
    });
  });
});

function decide(
  matchId: string,
  revision: number,
  decision: object,
  budget = fileId,
  token = 'valid-token',
) {
  return send(
    '/transfers/decide',
    { matchId, revision, decision },
    budget,
    token,
  );
}
async function review(budget = fileId) {
  return (await send('/transfers', {}, budget).expect(200)).body.data;
}

describe('the transfer review', () => {
  it('lists proposals and undecided links mapped in the budget, and nothing elsewhere', async () => {
    const ids = seed({ proposed: true });
    const [match] = store().transferMatches();
    expect(match.status).toBe('proposed');

    expect(await review()).toEqual([
      {
        matchId: match.id,
        revision: 1,
        status: 'proposed',
        decidedBy: 'automatic',
        signals: ['description'],
        unique: true,
        out: {
          canonicalId: ids.out,
          actualTransactionId: null,
          importedId: `big-money:${ids.out}`,
          account: 'actual-checking',
        },
        in: {
          canonicalId: ids.in,
          actualTransactionId: null,
          importedId: `big-money:${ids.in}`,
          account: 'actual-savings',
        },
        linkedHere: false,
        linkedAt: null,
      },
    ]);
    expect(await review(otherFileId)).toEqual([]);
  });

  it('links a proposal for the user, and the plan lists it', async () => {
    seed({ proposed: true });
    const [match] = store().transferMatches();

    const response = await decide(match.id, 1, { kind: 'link' }).expect(200);

    expect(response.body.data).toMatchObject({
      status: 'linked',
      decidedBy: 'user',
      revision: 2,
    });
    expect(store().transferMatches()[0]).toMatchObject({
      status: 'linked',
      decidedBy: 'user',
      revision: 2,
    });
    expect((await plan()).transfers).toEqual([
      expect.objectContaining({ matchId: match.id, decidedBy: 'user' }),
    ]);
    // Decided: it leaves the review.
    expect(await review()).toEqual([]);
  });

  it('gives an automatic link the user confirms a new revision, so a second device cannot decide it again', async () => {
    seed();
    const [match] = store().transferMatches();

    // "Link anyway": the status stays linked, the decider changes.
    const response = await decide(match.id, 1, { kind: 'link' }).expect(200);
    expect(response.body.data).toMatchObject({
      status: 'linked',
      decidedBy: 'user',
      revision: 2,
    });
    // Another device, still showing revision 1, is told the list is old.
    const stale = await decide(match.id, 1, { kind: 'reject' }).expect(409);
    expect(stale.body.reason).toBe('financial-transfer-changed');
    expect(store().transferMatches()[0]).toMatchObject({
      status: 'linked',
      decidedBy: 'user',
      revision: 2,
    });
  });

  it('says when the budget reported an automatic link, for its 30 days in the list', async () => {
    seed();
    const [match] = store().transferMatches();
    const before = Date.now();
    await report(match.id, 1, 'linked').expect(200);

    const [entry] = await review();
    expect(entry).toMatchObject({ matchId: match.id, linkedHere: true });
    expect(Date.parse(entry.linkedAt ?? '')).toBeGreaterThanOrEqual(
      before - 1000,
    );
  });

  it('records that the budget undid the link after Undo of "Link anyway", so a later "Not a transfer" is not held', async () => {
    seed();
    const [match] = store().transferMatches();
    // "Link anyway", which the budget links and reports.
    await decide(match.id, 1, { kind: 'link' }).expect(200);
    await report(match.id, 2, 'linked').expect(200);
    // Undo: back to the automatic link; the budget unlinks its rows.
    await decide(match.id, 2, {
      kind: 'restore',
      status: 'linked',
      decidedBy: 'automatic',
    }).expect(200);
    await report(match.id, 3, 'unlinked').expect(200);
    expect((await plan()).transfers).toEqual([
      expect.objectContaining({ matchId: match.id, linkedHere: false }),
    ]);

    // "Not a transfer" on the held row: nothing of the budget's is linked.
    await decide(match.id, 3, { kind: 'reject' }).expect(200);
    expect((await plan()).unlinks).toEqual([
      expect.objectContaining({ matchId: match.id, linkedHere: false }),
    ]);
  });

  it('rejects a link for good, and Undo puts it back as it was', async () => {
    seed();
    const [match] = store().transferMatches();

    await decide(match.id, 1, { kind: 'reject' }).expect(200);
    expect(store().transferMatches()[0]).toMatchObject({
      status: 'rejected',
      decidedBy: 'user',
      revision: 2,
    });
    expect((await plan()).unlinks).toEqual([
      expect.objectContaining({ matchId: match.id, revision: 2 }),
    ]);

    await decide(match.id, 2, {
      kind: 'restore',
      status: 'linked',
      decidedBy: 'automatic',
    }).expect(200);
    expect(store().transferMatches()[0]).toMatchObject({
      status: 'linked',
      decidedBy: 'automatic',
      revision: 3,
    });
    expect((await plan()).transfers).toEqual([
      expect.objectContaining({ matchId: match.id, revision: 3 }),
    ]);
  });

  it.each([
    [
      'a revision the user did not see',
      2,
      { kind: 'link' },
      409,
      'financial-transfer-changed',
    ],
    [
      'an Undo of a decision the user did not make',
      1,
      { kind: 'restore', status: 'proposed', decidedBy: 'automatic' },
      409,
      'financial-transfer-decision-not-allowed',
    ],
    [
      'an unknown decision',
      1,
      { kind: 'merge' },
      400,
      'invalid-financial-transfer-decision',
    ],
  ])(
    'refuses %s and changes nothing',
    async (_case, revision, decision, status, reason) => {
      seed();
      const [match] = store().transferMatches();
      const response = await decide(match.id, revision, decision).expect(
        status,
      );
      expect(response.body.reason).toBe(reason);
      expect(store().transferMatches()[0]).toMatchObject({
        status: 'linked',
        decidedBy: 'automatic',
        revision: 1,
      });
    },
  );

  it('refuses an Undo whose row has since joined another live match', async () => {
    seed();
    const [match] = store().transferMatches();
    await decide(match.id, 1, { kind: 'reject' }).expect(200);
    // An inflow in a third account then pairs with the freed outflow.
    const financial = store();
    const card = financial.registerAccount(bank, 'card', {
      name: 'Fixture card',
      type: 'credit_card',
      currency: { code: 'USD', scale: 2 },
    });
    financial.ingest(bank, [
      observation({ id: card.id, externalId: 'card' }, 'card-in', {
        amount: { code: 'USD', scale: 2, minor: '50000' },
        description: 'Payment thank you',
      }),
    ]);
    expect(
      store()
        .transferMatches()
        .filter(m => m.status !== 'rejected'),
    ).toHaveLength(1);

    const response = await decide(match.id, 2, {
      kind: 'restore',
      status: 'linked',
      decidedBy: 'automatic',
    }).expect(409);

    expect(response.body.reason).toBe('financial-transfer-conflict');
    expect(
      store()
        .transferMatches()
        .find(m => m.id === match.id),
    ).toMatchObject({ status: 'rejected', revision: 2 });
  });

  it.each([
    [
      'a budget the accounts are not mapped in',
      () => otherFileId,
      'valid-token',
      'financial-transaction-not-in-budget',
    ],
    [
      "another profile's budget",
      () => userFileId,
      'valid-token-user',
      'financial-transfer-not-found',
    ],
  ])(
    'refuses a decision from %s and changes nothing',
    async (_case, budget, token, reason) => {
      seed();
      // genericUser has a match of their own, so the refusal comes from
      // scoping, not from an empty profile.
      const theirs = store(THEM);
      const a = theirs.registerAccount(bank, 'a', {
        name: 'Their checking',
        type: 'bank',
        currency: { code: 'USD', scale: 2 },
      });
      const b = theirs.registerAccount(bank, 'b', {
        name: 'Their savings',
        type: 'bank',
        currency: { code: 'USD', scale: 2 },
      });
      theirs.ingest(bank, [
        observation({ id: a.id, externalId: 'a' }, 'x', {
          description: 'Transfer',
        }),
        observation({ id: b.id, externalId: 'b' }, 'y', {
          amount: { code: 'USD', scale: 2, minor: '50000' },
          description: 'Transfer',
        }),
      ]);
      const [match] = store().transferMatches();

      const response = await decide(
        match.id,
        1,
        { kind: 'reject' },
        budget(),
        token,
      ).expect(404);

      expect(response.body.reason).toBe(reason);
      expect(store().transferMatches()[0]).toMatchObject({
        status: 'linked',
        revision: 1,
      });
    },
  );
});
