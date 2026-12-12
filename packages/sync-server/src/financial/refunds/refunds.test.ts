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

// Refund matching end to end: ingestion finds the match, the plan lists it
// for the budget, the budget's reports change it, and the user decides.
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
  fileId = `refunds-${randomUUID()}`;
  otherFileId = `refunds-${randomUUID()}`;
  userFileId = `refunds-${randomUUID()}`;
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

const bank = { provider: 'fixture', connectionId: 'connection-refunds' };
const usd = { code: 'USD', scale: 2 };
const shop = {
  name: 'Fixture Shop',
  kind: 'merchant',
  entityId: 'e-shop',
} as const;
const friend = { name: 'Test Person', kind: 'person' } as const;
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
    amount: { ...usd, minor: '-8000' },
    description: 'Fixture activity',
    status: 'posted',
    verification: 'verified',
    raw: { fixture: true },
    ...patch,
  };
}
// A card and a checking account mapped into the budget: a purchase at the
// shop on the card and its whole refund, and a dinner a friend pays back a
// quarter of into checking.
function seed() {
  const financial = store();
  const card = financial.registerAccount(bank, 'card', {
    name: 'Fixture card',
    type: 'credit_card',
    currency: usd,
  });
  const checking = financial.registerAccount(bank, 'checking', {
    name: 'Fixture checking',
    type: 'bank',
    currency: usd,
  });
  financial.mapAccount(card.id, fileId, 'actual-card', null);
  financial.mapAccount(checking.id, fileId, 'actual-checking', null);
  const onCard = { id: card.id, externalId: 'card' };
  const inChecking = { id: checking.id, externalId: 'checking' };
  const [bought, back, dinner, quarter] = financial.ingest(bank, [
    observation(onCard, 'bought', { counterparty: shop }),
    observation(onCard, 'back', {
      date: '2026-11-20',
      amount: { ...usd, minor: '8000' },
      counterparty: shop,
      refundHint: true,
    }),
    observation(onCard, 'dinner', {
      date: '2026-11-11',
      amount: { ...usd, minor: '-12000' },
      counterparty: { name: 'Fixture Cafe', kind: 'merchant' },
    }),
    observation(inChecking, 'quarter', {
      date: '2026-11-14',
      amount: { ...usd, minor: '3000' },
      counterparty: friend,
    }),
  ]);
  return {
    card,
    checking,
    onCard,
    inChecking,
    bought: bought.id,
    back: back.id,
    dinner: dinner.id,
    quarter: quarter.id,
  };
}
// The inflow's live match, else any it has had.
function matchOf(inflowId: string) {
  const matches = store()
    .refundMatches()
    .filter(m => m.inflowTransactionId === inflowId);
  const match =
    matches.find(m => m.status === 'linked' || m.status === 'proposed') ??
    matches[0];
  if (!match) throw new Error('no match');
  return match;
}
function report(
  matchId: string,
  revision: number,
  outcome: string,
  budget = fileId,
) {
  return send(
    '/acknowledge',
    {
      transactions: [],
      removals: [],
      refunds: [{ matchId, revision, outcome }],
    },
    budget,
  );
}
function decide(matchId: string, revision: number, decision: object) {
  return send('/refunds/decide', { matchId, revision, decision });
}

describe('refund matching', () => {
  it('links a whole refund at the same shop, lists it for the budget, and records that the budget applied it', async () => {
    const ids = seed();
    const match = matchOf(ids.back);
    expect(match).toMatchObject({
      kind: 'refund',
      purchaseTransactionId: ids.bought,
      status: 'linked',
      decidedBy: 'automatic',
      revision: 1,
    });
    const { refunds, refundUndos } = await plan();
    expect(refunds).toEqual([
      {
        matchId: match.id,
        revision: 1,
        kind: 'refund',
        purchase: {
          canonicalId: ids.bought,
          actualTransactionId: null,
          importedId: `big-money:${ids.bought}`,
          account: 'actual-card',
        },
        inflow: {
          canonicalId: ids.back,
          actualTransactionId: null,
          importedId: `big-money:${ids.back}`,
          account: 'actual-card',
        },
        decidedBy: 'automatic',
        appliedHere: false,
        appliedAt: null,
      },
    ]);
    // The repayment is only proposed: listed for undoing until the budget
    // says it never applied it.
    expect(refundUndos).toEqual([
      expect.objectContaining({
        matchId: matchOf(ids.quarter).id,
        appliedHere: false,
      }),
    ]);

    await report(match.id, 1, 'applied').expect(200);
    expect((await plan()).refunds[0]).toMatchObject({ appliedHere: true });
    // A report for an older revision changes nothing.
    await report(match.id, 0, 'unapplied').expect(200);
    expect((await plan()).refunds[0]).toMatchObject({ appliedHere: true });
  });

  it('proposes a repayment of a quarter, and links it when the user says so', async () => {
    const ids = seed();
    const match = matchOf(ids.quarter);
    expect(match).toMatchObject({
      kind: 'reimbursement',
      purchaseTransactionId: ids.dinner,
      status: 'proposed',
    });
    expect(match.evidence).toMatchObject({ share: 4, unique: true });
    const review = (await send('/refunds', {}).expect(200)).body.data;
    expect(
      review.map((e: { matchId: string; status: string }) => [
        e.matchId,
        e.status,
      ]),
    ).toEqual(
      expect.arrayContaining([
        [match.id, 'proposed'],
        [matchOf(ids.back).id, 'linked'],
      ]),
    );
    // Not applied in the budget while only proposed.
    expect(
      (await plan()).refunds.map((r: { matchId: string }) => r.matchId),
    ).toEqual([matchOf(ids.back).id]);

    const decided = (await decide(match.id, 1, { kind: 'link' }).expect(200))
      .body.data;
    expect(decided).toMatchObject({
      status: 'linked',
      decidedBy: 'user',
      revision: 2,
    });
    expect(
      (await plan()).refunds.find(
        (r: { matchId: string }) => r.matchId === match.id,
      ),
    ).toMatchObject({ decidedBy: 'user', kind: 'reimbursement' });
    // A device still showing revision 1 cannot decide again.
    await decide(match.id, 1, { kind: 'reject' }).expect(409);
  });

  it('rejects a match for good, lists it for undoing until the budget reports it, and Undo puts it back', async () => {
    const ids = seed();
    const match = matchOf(ids.back);
    await report(match.id, 1, 'applied').expect(200);
    await decide(match.id, 1, { kind: 'reject' }).expect(200);
    expect(
      store()
        .refundMatches()
        .find(m => m.id === match.id),
    ).toMatchObject({
      status: 'rejected',
      decidedBy: 'user',
      revision: 2,
    });
    // The budget applied it, so the plan asks to take the category back.
    expect(
      (await plan()).refundUndos.find(
        (u: { matchId: string }) => u.matchId === match.id,
      ),
    ).toMatchObject({ revision: 2, appliedHere: true });
    await report(match.id, 2, 'unapplied').expect(200);
    expect(
      (await plan()).refundUndos.map((u: { matchId: string }) => u.matchId),
    ).not.toContain(match.id);

    // A later ingestion does not match the pair again.
    store().ingest(bank, [
      observation(ids.onCard, 'other', {
        date: '2026-11-21',
        amount: { ...usd, minor: '-100' },
      }),
    ]);
    expect(
      store()
        .refundMatches()
        .filter(m => m.status !== 'rejected'),
    ).toEqual([expect.objectContaining({ kind: 'reimbursement' })]);

    await decide(match.id, 2, {
      kind: 'restore',
      status: 'linked',
      decidedBy: 'automatic',
    }).expect(200);
    expect(matchOf(ids.back)).toMatchObject({
      status: 'linked',
      decidedBy: 'automatic',
      revision: 3,
    });
  });

  it('matches an inflow to a purchase the user picks, and refuses picks that do not hold', async () => {
    const ids = seed();
    const financial = store();
    // A friend paying back an odd amount, which is not proposed.
    const [odd] = financial.ingest(bank, [
      observation(ids.inChecking, 'odd', {
        date: '2026-11-15',
        amount: { ...usd, minor: '2500' },
        counterparty: { name: 'Test Person B', kind: 'person' },
      }),
    ]);
    expect(
      store()
        .refundMatches()
        .find(m => m.inflowTransactionId === odd.id),
    ).toBeUndefined();

    const picked = (
      await send('/refunds/pick', {
        purchaseId: ids.dinner,
        inflowId: odd.id,
      }).expect(200)
    ).body.data;
    expect(picked).toMatchObject({
      kind: 'reimbursement',
      purchaseTransactionId: ids.dinner,
      inflowTransactionId: odd.id,
      status: 'linked',
      decidedBy: 'user',
    });
    expect(picked.evidence).toMatchObject({ share: 0 });

    // The quarter's proposal is still there; picking it for the shop
    // purchase instead rejects that proposal.
    await send('/refunds/pick', {
      purchaseId: ids.bought,
      inflowId: ids.quarter,
    }).expect(409); // the shop purchase is already refunded in full
    await send('/refunds/pick', {
      purchaseId: ids.quarter,
      inflowId: ids.dinner,
    }).expect(409); // backwards: an outflow cannot pay back an inflow
    await send('/refunds/pick', { purchaseId: ids.dinner }).expect(400);
    await send('/refunds/pick', {
      purchaseId: ids.dinner,
      inflowId: 'nope',
    }).expect(404);
  });

  it('moves an inflow to the purchase the user picks, rejecting its proposal', async () => {
    const ids = seed();
    const [lunch] = store().ingest(bank, [
      observation(ids.onCard, 'lunch', {
        date: '2026-11-12',
        // Not an even share of the repayment, so not proposed.
        amount: { ...usd, minor: '-5000' },
      }),
    ]);
    const proposal = matchOf(ids.quarter);
    expect(proposal.purchaseTransactionId).toBe(ids.dinner);
    await send('/refunds/pick', {
      purchaseId: lunch.id,
      inflowId: ids.quarter,
    }).expect(200);
    expect(
      store()
        .refundMatches()
        .find(m => m.id === proposal.id),
    ).toMatchObject({ status: 'rejected', decidedBy: 'user', revision: 2 });
    expect(matchOf(ids.quarter)).toMatchObject({
      purchaseTransactionId: lunch.id,
      status: 'linked',
      decidedBy: 'user',
    });
  });

  it('returns the steps that take a pick back, and they put the replaced proposal back', async () => {
    const ids = seed();
    const [lunch] = store().ingest(bank, [
      observation(ids.onCard, 'lunch', {
        date: '2026-11-12',
        amount: { ...usd, minor: '-5000' },
      }),
    ]);
    const proposal = matchOf(ids.quarter);
    expect(proposal).toMatchObject({
      status: 'proposed',
      decidedBy: 'automatic',
    });

    const picked = (
      await send('/refunds/pick', {
        purchaseId: lunch.id,
        inflowId: ids.quarter,
      }).expect(200)
    ).body.data;

    // The new match is taken back first, so the inflow is free for the
    // proposal it replaced.
    expect(picked.undo).toEqual([
      {
        matchId: picked.id,
        revision: picked.revision,
        decision: { kind: 'reject' },
      },
      {
        matchId: proposal.id,
        revision: 2,
        decision: {
          kind: 'restore',
          status: 'proposed',
          decidedBy: 'automatic',
        },
      },
    ]);
    for (const step of picked.undo) {
      await send('/refunds/decide', step).expect(200);
    }
    expect(matchOf(ids.quarter)).toMatchObject({
      id: proposal.id,
      purchaseTransactionId: ids.dinner,
      status: 'proposed',
      decidedBy: 'automatic',
    });
    expect(
      store()
        .refundMatches()
        .find(m => m.id === picked.id),
    ).toMatchObject({ status: 'rejected', decidedBy: 'user' });

    // Picking a pair the user already matched changes nothing, so there is
    // nothing to undo.
    await send('/refunds/decide', {
      matchId: proposal.id,
      revision: matchOf(ids.quarter).revision,
      decision: { kind: 'link' },
    }).expect(200);
    const again = (
      await send('/refunds/pick', {
        purchaseId: ids.dinner,
        inflowId: ids.quarter,
      }).expect(200)
    ).body.data;
    expect(again).toMatchObject({ id: proposal.id, status: 'linked' });
    expect(again.undo).toEqual([]);
  });

  it('leaves a row in a live transfer to the transfer (decision 7)', async () => {
    const ids = seed();
    // A payment from checking to the card that the card names after the shop.
    store().ingest(bank, [
      observation(ids.inChecking, 'pay', {
        date: '2026-11-15',
        amount: { ...usd, minor: '-12000' },
        description: 'Card payment',
        transferHint: true,
      }),
      observation(ids.onCard, 'paid', {
        date: '2026-11-16',
        amount: { ...usd, minor: '12000' },
        description: 'Payment thank you',
        transferHint: true,
        counterparty: { name: 'Fixture Cafe', kind: 'merchant' },
      }),
    ]);
    const transfer = store().transferMatches()[0];
    expect(transfer).toMatchObject({ status: 'linked' });
    expect(
      store()
        .refundMatches()
        .some(m => m.inflowTransactionId === transfer.inTransactionId),
    ).toBe(false);
    await send('/refunds/pick', {
      purchaseId: ids.dinner,
      inflowId: transfer.inTransactionId,
    }).expect(409);
  });

  it('never lets user decisions pay back more than the purchase', async () => {
    const ids = seed();
    const store2 = { name: 'Fixture Store', kind: 'merchant' } as const;
    const [bought, r1, r2, r3] = store().ingest(bank, [
      observation(ids.onCard, 'store', {
        date: '2026-11-01',
        amount: { ...usd, minor: '-10000' },
        counterparty: store2,
      }),
      observation(ids.onCard, 'r1', {
        date: '2026-11-05',
        amount: { ...usd, minor: '6000' },
        counterparty: store2,
      }),
      observation(ids.onCard, 'r2', {
        date: '2026-11-06',
        amount: { ...usd, minor: '4000' },
        counterparty: store2,
      }),
      observation(ids.inChecking, 'r3', {
        date: '2026-11-07',
        amount: { ...usd, minor: '10000' },
        counterparty: { name: 'Test Person C', kind: 'person' },
      }),
    ]);
    const [p1, p2] = [matchOf(r1.id), matchOf(r2.id)];
    expect([p1.status, p2.status]).toEqual(['proposed', 'proposed']);
    await send('/refunds/pick', {
      purchaseId: bought.id,
      inflowId: r3.id,
    }).expect(200);
    // The proposals no longer fit what is left of the purchase.
    expect([matchOf(r1.id).status, matchOf(r2.id).status]).toEqual([
      'dissolved',
      'dissolved',
    ]);
    await decide(p1.id, matchOf(r1.id).revision, { kind: 'link' }).expect(409);
    const linked = store()
      .refundMatches()
      .filter(
        m => m.purchaseTransactionId === bought.id && m.status === 'linked',
      );
    expect(linked.map(m => m.inflowTransactionId)).toEqual([r3.id]);

    // Restoring a link the purchase no longer has room for is refused.
    const back = matchOf(ids.back);
    await decide(back.id, 1, { kind: 'reject' }).expect(200);
    await send('/refunds/pick', {
      purchaseId: ids.bought,
      inflowId: ids.quarter,
    }).expect(200);
    const response = await decide(back.id, 2, {
      kind: 'restore',
      status: 'linked',
      decidedBy: 'automatic',
    });
    expect(response.status).toBe(409);
    expect(response.body.reason).toBe('financial-refund-over-purchase');
    expect(matchOf(ids.back)).toMatchObject({ status: 'rejected' });
  });

  it('refuses an acknowledgement with an unknown refund outcome', async () => {
    const ids = seed();
    const response = await report(matchOf(ids.back).id, 1, 'linked');
    expect(response.status).toBe(400);
    expect(response.body.reason).toBe('invalid-acknowledgement');
  });

  it("refuses another budget's refunds", async () => {
    const ids = seed();
    const match = matchOf(ids.back);
    await report(match.id, 1, 'applied', otherFileId).expect(404);
    await send(
      '/refunds/decide',
      { matchId: match.id, revision: 1, decision: { kind: 'reject' } },
      otherFileId,
    ).expect(404);
    await send(
      '/refunds/pick',
      { purchaseId: ids.dinner, inflowId: ids.quarter },
      otherFileId,
    ).expect(404);
    expect(matchOf(ids.back)).toMatchObject({ status: 'linked', revision: 1 });
    expect(matchOf(ids.quarter)).toMatchObject({ status: 'proposed' });
    expect(
      (await send('/refunds', {}, otherFileId).expect(200)).body.data,
    ).toEqual([]);
  });
});
