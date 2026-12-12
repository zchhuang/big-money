import * as db from '#server/db';
import type {
  LedgerAcknowledgement,
  LedgerPlan,
  LedgerPlanTransfer,
  LedgerPlanWalletRow,
} from '#types/models';

import { applyLedgerPlan } from './coordinator';
import { LINK_WAIT_MS, reviewTransfers } from './transfers';

// The rows a linked funding match adds to a wallet (W2.2 slice 3, milestone
// 3), against a real test budget. Only the server is stood in for: it serves
// the plan below and records what the budget reported.

type Row = {
  id: string;
  account: string;
  imported_id: string;
  amount: number;
  date: number;
  transfer_id: string | null;
  category: string | null;
  payee_name: string | null;
  tombstone: number;
};
async function allRows(): Promise<Row[]> {
  return db.all<Row>(
    `SELECT t.id, t.account, t.imported_id, t.amount, t.date, t.transfer_id,
            t.category, t.tombstone, COALESCE(a.name, p.name) AS payee_name
       FROM v_transactions_internal t
       LEFT JOIN payees p ON p.id = t.payee
       LEFT JOIN accounts a ON a.id = p.transfer_acct
      WHERE t.is_child = 0
      ORDER BY t.imported_id`,
  );
}
async function live() {
  return (await allRows()).filter(r => r.tombstone === 0);
}
async function row(importedId: string) {
  const found = (await live()).filter(r => r.imported_id === importedId);
  expect(found).toHaveLength(1);
  return found[0];
}
async function walletTotal() {
  return (await live())
    .filter(r => r.account === 'venmo')
    .reduce((sum, r) => sum + r.amount, 0);
}
const derived = (r: Row) =>
  /^big-money:(funding|fee|payment):/.test(r.imported_id);

// A card charge of 41.20 for a Venmo payment of 40.00, and its match.
function server() {
  const rowIds = new Map<string, string>();
  const sent: LedgerAcknowledgement[] = [];
  const state = {
    charge: -4120,
    chargeDate: '2026-11-16',
    // Unstated funding: a bank debit, and a payment that did not say how it
    // was paid (unverified, so not an upsert).
    unstated: false,
    linked: true,
    revision: 2,
    unlinks: [] as NonNullable<LedgerPlan['unlinks']>,
    walletRows: undefined as LedgerPlanWalletRow[] | undefined,
    // What the server says about a link report from this budget; by
    // default, whether this fixture sent one at the revision.
    linkedHere: undefined as boolean | undefined,
    // When the server got that report; by default, just now.
    linkedAt: undefined as string | undefined,
  };
  function side(canonicalId: string, account: string, importedId: string) {
    return {
      canonicalId,
      actualTransactionId: rowIds.get(canonicalId) ?? null,
      importedId,
      account,
    };
  }
  const out = () =>
    side('charge', state.unstated ? 'checking' : 'card', 'big-money:charge');
  const leg = () => side('leg', 'venmo', 'big-money:funding:match-1');
  function walletRow(
    kind: LedgerPlanWalletRow['kind'],
    amount: number,
    payee: string,
  ): LedgerPlanWalletRow {
    const importedId = `big-money:${kind}:match-1`;
    return {
      matchId: 'match-1',
      revision: state.revision,
      kind,
      importedId,
      transaction: {
        account: 'venmo',
        date: '2026-11-16',
        amount,
        imported_id: importedId,
        imported_payee: payee,
        pending: false,
      },
    };
  }
  const s = {
    sent,
    state,
    reports() {
      return sent.flatMap(a => a.transfers ?? []);
    },
    linkedHere() {
      // The server's applied state: the budget's last report at this
      // revision says linked.
      const last = s
        .reports()
        .filter(r => r.revision === state.revision)
        .at(-1);
      return state.linkedHere ?? last?.outcome === 'linked';
    },
    transfer(): LedgerPlanTransfer {
      return {
        matchId: 'match-1',
        revision: state.revision,
        out: out(),
        in: leg(),
        decidedBy: 'user',
        linkedHere: s.linkedHere(),
        linkedAt: s.linkedHere()
          ? (state.linkedAt ?? new Date().toISOString())
          : null,
        funding: {
          kind: state.unstated ? 'unstated' : 'card',
          fee: {
            code: 'USD',
            scale: 2,
            minor: state.unstated ? '0' : String(-state.charge - 4000),
          },
        },
      };
    },
    unlink() {
      return {
        matchId: 'match-1',
        revision: state.revision,
        out: out(),
        in: leg(),
        linkedHere: true,
        linkedAt: new Date().toISOString(),
        funding: s.transfer().funding,
      };
    },
    plan(): LedgerPlan {
      const upserts = [
        {
          canonicalId: 'charge',
          actualTransactionId: rowIds.get('charge') ?? null,
          transaction: {
            account: out().account,
            date: state.chargeDate,
            amount: state.charge,
            imported_id: 'big-money:charge',
            imported_payee: 'Venmo',
            pending: false,
          },
        },
      ];
      if (!state.unstated) {
        upserts.push({
          canonicalId: 'payment',
          actualTransactionId: rowIds.get('payment') ?? null,
          transaction: {
            account: 'venmo',
            date: '2026-11-16',
            amount: -4000,
            imported_id: 'big-money:payment',
            imported_payee: 'Test Shop',
            pending: false,
          },
        });
      }
      const rows = state.unstated
        ? [
            walletRow('funding', -state.charge, 'From Venmo'),
            walletRow('payment', state.charge, 'Test Shop'),
          ]
        : [
            walletRow('funding', -state.charge, 'Test Shop'),
            walletRow('fee', state.charge + 4000, 'Card fee'),
          ];
      return {
        upserts,
        deletions: [],
        excluded: [],
        transfers: state.linked ? [s.transfer()] : [],
        unlinks: state.unlinks,
        walletRows: state.walletRows ?? (state.linked ? rows : []),
      };
    },
    async sync(fail = false) {
      return applyLedgerPlan(s.plan(), async ack => {
        if (fail) throw new Error('network-failure');
        sent.push(ack);
        for (const { canonicalId, actualTransactionId } of ack.transactions) {
          rowIds.set(canonicalId, actualTransactionId);
        }
      });
    },
  };
  return s;
}

beforeEach(async () => {
  await global.emptyDatabase()();
  for (const [id, name] of [
    ['checking', 'Checking'],
    ['card', 'Card'],
    ['venmo', 'Venmo'],
  ]) {
    await db.insertAccount({ id, name });
    await db.insertPayee({ id: `to-${id}`, name: '', transfer_acct: id });
  }
});

describe('wallet rows in applyLedgerPlan', () => {
  it('writes the funding leg and the fee, and links the card charge to the leg', async () => {
    const s = server();
    const result = await s.sync();

    const charge = await row('big-money:charge');
    const leg = await row('big-money:funding:match-1');
    expect(leg).toMatchObject({
      account: 'venmo',
      amount: 4120,
      transfer_id: charge.id,
      payee_name: 'Card',
    });
    expect(charge).toMatchObject({
      amount: -4120,
      transfer_id: leg.id,
      payee_name: 'Venmo',
    });
    expect(await row('big-money:fee:match-1')).toMatchObject({
      account: 'venmo',
      amount: -120,
      transfer_id: null,
      payee_name: 'Card fee',
    });
    // The payment, the leg and the fee: the wallet is back where it was.
    expect(await walletTotal()).toBe(0);
    expect(result.walletRows).toEqual({
      added: 2,
      updated: 0,
      removed: 0,
      held: [],
    });
    expect(s.reports()).toEqual([
      { matchId: 'match-1', revision: 2, outcome: 'linked' },
    ]);

    // Read again, nothing changes and nothing is written twice.
    const before = await allRows();
    const again = await s.sync();
    expect(await allRows()).toEqual(before);
    expect(again.walletRows).toEqual({
      added: 0,
      updated: 0,
      removed: 0,
      held: [],
    });
  });

  it('follows an amended charge: the leg and the fee get their new amounts, and the link stays', async () => {
    const s = server();
    await s.sync();
    s.state.charge = -4110;

    const result = await s.sync();

    const charge = await row('big-money:charge');
    const leg = await row('big-money:funding:match-1');
    expect(charge).toMatchObject({ amount: -4110, transfer_id: leg.id });
    expect(leg).toMatchObject({ amount: 4110, transfer_id: charge.id });
    expect((await row('big-money:fee:match-1')).amount).toBe(-110);
    expect(await walletTotal()).toBe(0);
    expect(result.walletRows).toEqual({
      added: 0,
      updated: 2,
      removed: 0,
      held: [],
    });
  });

  it('on Undo, takes the link and the derived rows away before the bank rows are written', async () => {
    const s = server();
    await s.sync();
    // Undo: the server holds the match proposed and lists it to unlink. The
    // bank moved the charge's date in the same sync.
    s.state.revision = 3;
    s.state.linked = false;
    s.state.unlinks = [s.unlink()];
    s.state.chargeDate = '2026-11-17';

    const result = await s.sync();

    expect((await live()).filter(derived)).toEqual([]);
    const charge = await row('big-money:charge');
    expect(charge).toMatchObject({
      amount: -4120,
      transfer_id: null,
      payee_name: 'Venmo',
    });
    expect(db.fromDateRepr(charge.date)).toBe('2026-11-17');
    // Only the payment is left in the wallet.
    expect(await walletTotal()).toBe(-4000);
    expect(result.walletRows).toEqual({
      added: 0,
      updated: 0,
      removed: 2,
      held: [],
    });
    expect(result.transfers.unlinked).toBe(1);
    expect(s.reports().at(-1)).toEqual({
      matchId: 'match-1',
      revision: 3,
      outcome: 'unlinked',
    });
  });

  it('deletes the derived rows of a match the server no longer lists, even without an unlink', async () => {
    const s = server();
    await s.sync();
    expect((await live()).filter(derived)).toHaveLength(2);
    // A side was removed for good: the match is gone, with nothing to undo
    // on the server's side.
    s.state.linked = false;

    await s.sync();

    expect((await live()).filter(derived)).toEqual([]);
    // The charge stays, a bank row of its own again.
    expect(await row('big-money:charge')).toMatchObject({
      transfer_id: null,
      payee_name: 'Venmo',
    });
  });

  it('writes the payment of an unstated match while it is linked, and takes it away when it is not', async () => {
    const s = server();
    s.state.unstated = true;
    s.state.charge = -500;

    await s.sync();

    const debit = await row('big-money:charge');
    const leg = await row('big-money:funding:match-1');
    expect(debit).toMatchObject({ account: 'checking', transfer_id: leg.id });
    expect(leg).toMatchObject({ amount: 500, transfer_id: debit.id });
    expect(await row('big-money:payment:match-1')).toMatchObject({
      amount: -500,
      payee_name: 'Test Shop',
    });
    expect(await walletTotal()).toBe(0);

    s.state.revision = 3;
    s.state.linked = false;
    s.state.unlinks = [s.unlink()];
    await s.sync();
    expect((await live()).filter(derived)).toEqual([]);
    expect(await walletTotal()).toBe(0);
  });

  it('ends the same when a sync stops before its report and runs again', async () => {
    const s = server();
    await expect(s.sync(true)).rejects.toThrow('network-failure');
    const afterFailure = (await live()).filter(derived);
    expect(afterFailure).toHaveLength(2);

    await s.sync();

    expect((await live()).filter(derived)).toEqual(afterFailure);
    const charge = await row('big-money:charge');
    expect(await row('big-money:funding:match-1')).toMatchObject({
      transfer_id: charge.id,
    });
    expect(s.reports()).toEqual([
      { matchId: 'match-1', revision: 2, outcome: 'linked' },
    ]);
  });

  it('leaves a fee row the user deleted deleted', async () => {
    const s = server();
    await s.sync();
    const fee = await row('big-money:fee:match-1');
    await db.deleteTransaction({ id: fee.id });

    const result = await s.sync();

    expect(
      (await live()).filter(r => r.imported_id === 'big-money:fee:match-1'),
    ).toEqual([]);
    expect(result.walletRows).toEqual({
      added: 0,
      updated: 0,
      removed: 0,
      held: [
        {
          matchId: 'match-1',
          importedId: 'big-money:fee:match-1',
          reason: 'deleted-by-user',
        },
      ],
    });
    // The link is untouched, and still reported as standing.
    expect(result.transfers.held).toEqual([]);
    const charge = await row('big-money:charge');
    expect((await row('big-money:funding:match-1')).transfer_id).toBe(
      charge.id,
    );
  });

  it('writes the rows again when the user links a match once more after Undo', async () => {
    const s = server();
    await s.sync();
    s.state.revision = 3;
    s.state.linked = false;
    s.state.unlinks = [s.unlink()];
    await s.sync();
    // Linked again from the review queue: the same match, a new revision.
    s.state.revision = 4;
    s.state.linked = true;
    s.state.unlinks = [];

    const result = await s.sync();

    const charge = await row('big-money:charge');
    expect(await row('big-money:funding:match-1')).toMatchObject({
      amount: 4120,
      transfer_id: charge.id,
    });
    expect((await row('big-money:fee:match-1')).amount).toBe(-120);
    expect(await walletTotal()).toBe(0);
    expect(result.transfers.held).toEqual([]);
    expect(s.reports().at(-1)).toEqual({
      matchId: 'match-1',
      revision: 4,
      outcome: 'linked',
    });
  });

  it('links a match again that dropped out of the plan for a sync and came back, without saying the user undid it', async () => {
    const s = server();
    await s.sync();
    s.state.linked = false;
    await s.sync();
    s.state.linked = true;

    const result = await s.sync();

    const charge = await row('big-money:charge');
    expect((await row('big-money:funding:match-1')).transfer_id).toBe(
      charge.id,
    );
    expect(await walletTotal()).toBe(0);
    expect(result.transfers.held).toEqual([]);
    expect(s.reports().map(r => r.outcome)).not.toContain('unlinked-by-user');
  });

  it('writes no rows while another device has linked the match and this budget has not received its rows', async () => {
    const s = server();
    s.state.linkedHere = true;

    const result = await s.sync();

    expect((await live()).filter(derived)).toEqual([]);
    expect(await walletTotal()).toBe(-4000);
    expect(result.transfers.held).toEqual([
      { matchId: 'match-1', reason: 'link-on-its-way' },
    ]);
  });

  it('holds a match whose funding leg has a second copy under another row ID, and writes nothing', async () => {
    const s = server();
    s.state.linked = false;
    await s.sync();
    // A copy no sync of this budget wrote: its own row ID.
    await db.insertTransaction({
      account: 'venmo',
      amount: 4120,
      date: '2026-11-16',
      imported_id: 'big-money:funding:match-1',
    });
    s.state.linked = true;

    const result = await s.sync();

    expect(
      (await live()).filter(derived).map(r => [r.imported_id, r.transfer_id]),
    ).toEqual([['big-money:funding:match-1', null]]);
    expect(result.transfers.held).toEqual([
      { matchId: 'match-1', reason: 'duplicate-rows' },
    ]);
  });

  it('reports, without holding, a second copy of a fee while the link stands', async () => {
    const s = server();
    await s.sync();
    await db.insertTransaction({
      account: 'venmo',
      amount: -120,
      date: '2026-11-16',
      imported_id: 'big-money:fee:match-1',
    });
    s.state.charge = -4110;

    const result = await s.sync();

    // The match's own fee row follows the charge; the copy is left alone.
    expect(
      (await live())
        .filter(r => r.imported_id === 'big-money:fee:match-1')
        .map(r => r.amount)
        .sort((a, b) => a - b),
    ).toEqual([-120, -110]);
    expect(result.transfers.held).toEqual([]);
    expect(result.walletRows.held).toEqual([
      {
        matchId: 'match-1',
        importedId: 'big-money:fee:match-1',
        reason: 'duplicate-rows',
      },
    ]);
  });

  it('writes no rows into a closed wallet account', async () => {
    const s = server();
    await db.updateAccount({ id: 'venmo', closed: 1 });

    const result = await s.sync();

    expect((await live()).filter(derived)).toEqual([]);
    expect(result.transfers.held).toEqual([
      { matchId: 'match-1', reason: 'account-unavailable' },
    ]);
  });

  it.each([
    ['reconciled', { reconciled: true }, 'locked'],
    ['split', { is_parent: true }, 'split'],
  ] as const)(
    'never changes the amount of a %s derived row, and reports it',
    async (_name, patch, reason) => {
      const s = server();
      await s.sync();
      const fee = await row('big-money:fee:match-1');
      await db.updateTransaction({ id: fee.id, ...patch });
      s.state.charge = -4110;

      const result = await s.sync();

      expect((await row('big-money:fee:match-1')).amount).toBe(-120);
      expect((await row('big-money:funding:match-1')).amount).toBe(4110);
      expect(result.walletRows.held).toEqual([
        { matchId: 'match-1', importedId: 'big-money:fee:match-1', reason },
      ]);
    },
  );

  it('keeps a reconciled derived row when its match is undone, and reports it', async () => {
    const s = server();
    await s.sync();
    const fee = await row('big-money:fee:match-1');
    await db.updateTransaction({ id: fee.id, reconciled: true });
    s.state.revision = 3;
    s.state.linked = false;
    s.state.unlinks = [s.unlink()];

    const result = await s.sync();

    expect((await row('big-money:fee:match-1')).amount).toBe(-120);
    expect(
      (await live()).filter(r => r.imported_id === 'big-money:funding:match-1'),
    ).toEqual([]);
    expect(result.walletRows.held).toEqual([
      {
        matchId: 'match-1',
        importedId: 'big-money:fee:match-1',
        reason: 'locked',
      },
    ]);
  });

  it.each([
    ['reconciled', { reconciled: true }, 'reconciled'],
    ['split', { is_parent: true }, 'split'],
    ['in another transfer', { transfer_id: 'elsewhere' }, 'linked-elsewhere'],
  ] as const)(
    'writes no rows while the charge is %s, so the link would be held',
    async (_name, patch, reason) => {
      const s = server();
      s.state.linked = false;
      await s.sync();
      const charge = await row('big-money:charge');
      await db.updateTransaction({ id: charge.id, ...patch });
      s.state.linked = true;

      const result = await s.sync();

      expect((await live()).filter(derived)).toEqual([]);
      expect(await walletTotal()).toBe(-4000);
      expect(result.transfers.held).toEqual([{ matchId: 'match-1', reason }]);
    },
  );

  it('writes each derived row under an ID taken from its match, so two devices write the same row', async () => {
    const s = server();
    // Another device reported the link long enough ago that this one stops
    // waiting for its rows and writes them itself.
    s.state.linkedHere = true;
    s.state.linkedAt = new Date(Date.now() - LINK_WAIT_MS - 1000).toISOString();

    await s.sync();

    expect(
      (await live()).filter(derived).map(r => [r.imported_id, r.id]),
    ).toEqual([
      ['big-money:fee:match-1', 'wallet-match-1-fee'],
      ['big-money:funding:match-1', 'wallet-match-1-funding'],
    ]);
  });

  it('brings back a funding leg the user deleted once the user links the match again', async () => {
    const s = server();
    await s.sync();
    // The user deletes the leg: Actual keeps the charge, and the budget
    // reports the link undone by the user.
    await db.deleteTransaction({
      id: (await row('big-money:funding:match-1')).id,
    });
    const undone = await s.sync();
    expect(s.reports().at(-1)?.outcome).toBe('unlinked-by-user');
    // Settled as the user's: the leg is not written back under this link.
    expect(undone.walletRows.added).toBe(0);
    expect(
      (await live()).filter(r => r.imported_id === 'big-money:funding:match-1'),
    ).toEqual([]);
    // The server rejects the match; nothing more is listed.
    s.state.linked = false;
    await s.sync();
    expect(
      (await live()).filter(r => r.imported_id === 'big-money:funding:match-1'),
    ).toEqual([]);
    // Restored from the review queue: linked again, at a new revision.
    s.state.revision = 4;
    s.state.linked = true;

    const result = await s.sync();

    const charge = await row('big-money:charge');
    expect(await row('big-money:funding:match-1')).toMatchObject({
      id: 'wallet-match-1-funding',
      amount: 4120,
      transfer_id: charge.id,
    });
    expect(await walletTotal()).toBe(0);
    expect(result.transfers.held).toEqual([]);
  });

  it('brings back a fee the user deleted after Undo and a new link', async () => {
    const s = server();
    await s.sync();
    await db.deleteTransaction({ id: (await row('big-money:fee:match-1')).id });
    await s.sync();
    s.state.revision = 3;
    s.state.linked = false;
    s.state.unlinks = [s.unlink()];
    await s.sync();
    s.state.revision = 4;
    s.state.linked = true;
    s.state.unlinks = [];

    const result = await s.sync();

    expect(await row('big-money:fee:match-1')).toMatchObject({
      id: 'wallet-match-1-fee',
      amount: -120,
    });
    expect(await walletTotal()).toBe(0);
    expect(result.walletRows.held).toEqual([]);
  });

  it('still reports a standing link in a wallet account closed since', async () => {
    const s = server();
    s.state.linkedHere = false;
    await s.sync();
    s.sent.length = 0;
    await db.updateAccount({ id: 'venmo', closed: 1 });

    const result = await s.sync();

    expect(result.transfers.held).toEqual([]);
    expect(s.reports()).toEqual([
      { matchId: 'match-1', revision: 2, outcome: 'linked' },
    ]);
  });

  it('keeps a fee the user deleted deleted when the match leaves the plan for a sync and comes back under the same link', async () => {
    const s = server();
    await s.sync();
    await db.deleteTransaction({ id: (await row('big-money:fee:match-1')).id });
    await s.sync();
    // The match drops out of the plan for one sync, then returns unchanged.
    s.state.linked = false;
    await s.sync();
    s.state.linked = true;

    const result = await s.sync();

    expect(
      (await live()).filter(r => r.imported_id === 'big-money:fee:match-1'),
    ).toEqual([]);
    const charge = await row('big-money:charge');
    expect((await row('big-money:funding:match-1')).transfer_id).toBe(
      charge.id,
    );
    expect(result.walletRows.held).toEqual([
      {
        matchId: 'match-1',
        importedId: 'big-money:fee:match-1',
        reason: 'deleted-by-user',
      },
    ]);
  });

  it('brings back a fee the user split and then deleted as a plain row under a new link', async () => {
    const s = server();
    await s.sync();
    const fee = await row('big-money:fee:match-1');
    await db.updateTransaction({ id: fee.id, is_parent: true });
    await db.deleteTransaction({ id: fee.id });
    s.state.revision = 3;
    s.state.linked = false;
    s.state.unlinks = [s.unlink()];
    await s.sync();
    s.state.revision = 4;
    s.state.linked = true;
    s.state.unlinks = [];
    s.state.charge = -4110;

    const result = await s.sync();

    const back = await db.first<{ amount: number; is_parent: number }>(
      'SELECT amount, is_parent FROM v_transactions_internal WHERE id = ?',
      ['wallet-match-1-fee'],
    );
    expect(back).toEqual({ amount: -110, is_parent: 0 });
    expect(result.walletRows.held).toEqual([]);
  });

  describe('in the review queue', () => {
    function proposal(s: ReturnType<typeof server>) {
      const { funding, ...transfer } = s.transfer();
      return {
        ...transfer,
        status: 'proposed' as const,
        decidedBy: 'automatic' as const,
        signals: ['account-name' as const],
        unique: true,
        linkedHere: false,
        linkedAt: null,
        funding: funding && {
          ...funding,
          wallet: {
            date: '2026-11-15',
            amount: 4000,
            description: 'Test Shop',
          },
        },
      };
    }

    it('shows a proposed card match: the charge, the wallet payment and the fee', async () => {
      const s = server();
      s.state.linked = false;
      await s.sync();
      const charge = await row('big-money:charge');

      expect(await reviewTransfers([proposal(s)])).toEqual([
        {
          entry: proposal(s),
          state: { kind: 'proposed' },
          out: {
            id: charge.id,
            account: 'card',
            date: '2026-11-16',
            amount: -4120,
            description: 'Venmo',
            category: null,
          },
          in: {
            id: 'big-money:funding:match-1',
            account: 'venmo',
            date: '2026-11-15',
            amount: 4000,
            description: 'Test Shop',
            category: null,
          },
          funding: { kind: 'card', fee: 120 },
        },
      ]);
    });

    // The bank amended the charge, and the server has not detected again:
    // the fee is the charge as the budget has it less the payment, as the
    // link would write it, and past the card bound there is no match to show.
    it.each([
      // 3% of 40.00 plus a cent is 1.21.
      { charge: -4121, shown: [{ kind: 'card', fee: 121 }] },
      { charge: -4300, shown: [] },
    ])(
      'shows the fee from the budget charge after an amendment ($charge)',
      async ({ charge: amount, shown }) => {
        const s = server();
        s.state.linked = false;
        await s.sync();
        const charge = await row('big-money:charge');
        await db.updateTransaction({ id: charge.id, amount });

        const items = await reviewTransfers([proposal(s)]);
        expect(items.map(item => item.funding)).toEqual(shown);
      },
    );

    it('leaves out a funding match whose charge is not in the budget yet', async () => {
      const s = server();
      expect(await reviewTransfers([proposal(s)])).toEqual([]);
    });
  });
});
