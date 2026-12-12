import * as db from '#server/db';
import type {
  LedgerAcknowledgement,
  LedgerPlan,
  LedgerPlanTransfer,
  LedgerPlanWalletRow,
} from '#types/models';

import { applyLedgerPlan } from './coordinator';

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
    transfer(): LedgerPlanTransfer {
      return {
        matchId: 'match-1',
        revision: state.revision,
        out: out(),
        in: leg(),
        decidedBy: 'user',
        linkedHere: s.reports().some(r => r.revision === state.revision),
        linkedAt: null,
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
    expect(result.walletRows).toEqual({ added: 2, updated: 0, removed: 0 });
    expect(s.reports()).toEqual([
      { matchId: 'match-1', revision: 2, outcome: 'linked' },
    ]);

    // Read again, nothing changes and nothing is written twice.
    const before = await allRows();
    const again = await s.sync();
    expect(await allRows()).toEqual(before);
    expect(again.walletRows).toEqual({ added: 0, updated: 0, removed: 0 });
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
    expect(result.walletRows).toEqual({ added: 0, updated: 2, removed: 0 });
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
    expect(result.walletRows).toEqual({ added: 0, updated: 0, removed: 2 });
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
    expect(result.walletRows).toEqual({ added: 0, updated: 0, removed: 0 });
    // The link is untouched.
    const charge = await row('big-money:charge');
    expect((await row('big-money:funding:match-1')).transfer_id).toBe(
      charge.id,
    );
  });
});
