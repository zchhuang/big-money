import * as db from '#server/db';
import { batchUpdateTransactions } from '#server/transactions';
import type {
  LedgerAcknowledgement,
  LedgerPlan,
  LedgerPlanTransfer,
} from '#types/models';

import { applyLedgerPlan } from './coordinator';
import { writeLinkRecord } from './link-record';
import { LINK_WAIT_MS } from './transfers';

// Linking and unlinking transfers against a real test budget. Only the server
// is stood in for: it serves the plan below and records reports. Syncing is
// off, as in a budget whose change history was reset: nothing here relies on
// that history.

type Row = {
  id: string;
  account: string;
  imported_id: string;
  transfer_id: string | null;
  category: string | null;
  payee_name: string | null;
  tombstone: number;
};
async function rows(): Promise<Record<'out' | 'in', Row>> {
  const all = await db.all<Row>(
    `SELECT t.id, t.account, t.imported_id, t.transfer_id, t.category,
            t.tombstone, COALESCE(a.name, p.name) AS payee_name
       FROM v_transactions_internal t
       LEFT JOIN payees p ON p.id = t.payee
       LEFT JOIN accounts a ON a.id = p.transfer_acct
      WHERE t.imported_id IN ('big-money:out', 'big-money:in')`,
  );
  const byId = (id: string) => {
    const row = all.find(r => r.imported_id === `big-money:${id}`);
    if (!row) throw new Error(`no row for ${id}`);
    return row;
  };
  return { out: byId('out'), in: byId('in') };
}

// Actual's import writes the bank description in title case; an unlinked row
// gets the same payee back.
// The server's side: two bank rows, a transfer between them, and what the
// budget reported.
function server() {
  const rowIds = new Map<string, string>();
  const sent: LedgerAcknowledgement[] = [];
  const state = {
    transfers: [] as LedgerPlanTransfer[],
    unlinks: [] as NonNullable<LedgerPlan['unlinks']>,
    removed: new Set<string>(),
    // What the bank changed about a row since.
    changed: {} as Record<string, { date?: string }>,
  };
  function side(id: 'out' | 'in') {
    return {
      canonicalId: id,
      actualTransactionId: rowIds.get(id) ?? null,
      importedId: `big-money:${id}`,
      account: id === 'out' ? 'checking' : 'savings',
    };
  }
  return {
    sent,
    state,
    reports() {
      return sent.flatMap(a => a.transfers ?? []);
    },
    transfer(patch: Partial<LedgerPlanTransfer> = {}): LedgerPlanTransfer {
      return {
        matchId: 'match-1',
        revision: 1,
        out: side('out'),
        in: side('in'),
        decidedBy: 'automatic',
        linkedHere: false,
        // A report that just reached the server, when there is one.
        linkedAt: patch.linkedHere ? new Date().toISOString() : null,
        ...patch,
      };
    },
    unlink(
      revision: number,
      linkedHere = true,
      linkedAt = linkedHere ? new Date().toISOString() : null,
    ) {
      return {
        matchId: 'match-1',
        revision,
        out: side('out'),
        in: side('in'),
        linkedHere,
        linkedAt,
      };
    },
    plan(): LedgerPlan {
      const upserts = (['out', 'in'] as const)
        .filter(id => !state.removed.has(id))
        .map(id => ({
          canonicalId: id,
          actualTransactionId: rowIds.get(id) ?? null,
          transaction: {
            account: id === 'out' ? 'checking' : 'savings',
            date: '2026-11-10',
            amount: id === 'out' ? -50000 : 50000,
            imported_id: `big-money:${id}`,
            imported_payee: 'Fixture transfer',
            pending: false,
            ...state.changed[id],
          },
        }));
      return {
        upserts,
        deletions: [...state.removed].map(id => ({
          canonicalId: id,
          actualTransactionId: rowIds.get(id) ?? null,
          importedId: `big-money:${id}`,
          removalAcknowledged: false,
        })),
        excluded: [],
        transfers: state.transfers,
        unlinks: state.unlinks,
      };
    },
    async sync() {
      return applyLedgerPlan(this.plan(), async ack => {
        sent.push(ack);
        for (const { canonicalId, actualTransactionId } of ack.transactions) {
          rowIds.set(canonicalId, actualTransactionId);
        }
      });
    },
  };
}

beforeEach(async () => {
  await global.emptyDatabase()();
  await db.insertAccount({ id: 'checking', name: 'Checking' });
  await db.insertAccount({ id: 'savings', name: 'Savings' });
  await db.insertPayee({
    id: 'to-checking',
    name: '',
    transfer_acct: 'checking',
  });
  await db.insertPayee({
    id: 'to-savings',
    name: '',
    transfer_acct: 'savings',
  });
  await db.insertCategoryGroup({ id: 'group', name: 'Group' });
  await db.insertCategory({ id: 'dining', name: 'Dining', cat_group: 'group' });
});

describe('transfers in applyLedgerPlan', () => {
  it('links the two bank rows the way "Make transfer" does, and reports it once', async () => {
    const s = server();
    s.state.transfers = [s.transfer()];

    const result = await s.sync();

    const { out, in: inflow } = await rows();
    expect(out).toMatchObject({
      account: 'checking',
      transfer_id: inflow.id,
      payee_name: 'Savings',
      category: null,
    });
    expect(inflow).toMatchObject({
      account: 'savings',
      transfer_id: out.id,
      payee_name: 'Checking',
      category: null,
    });
    expect(result.transfers).toEqual({
      linked: 1,
      unlinked: 0,
      undoneByUser: 0,
      held: [],
    });
    expect(s.reports()).toEqual([
      { matchId: 'match-1', revision: 1, outcome: 'linked' },
    ]);

    s.state.transfers = [s.transfer({ linkedHere: true })];
    const again = await s.sync();
    expect(again.transfers.linked).toBe(0);
    expect(s.reports()).toHaveLength(1);
  });

  it('reports a link it finds already in place, when the server was not told', async () => {
    const s = server();
    s.state.transfers = [s.transfer()];
    await s.sync();
    s.sent.length = 0;

    await s.sync();

    expect(s.reports()).toEqual([
      { matchId: 'match-1', revision: 1, outcome: 'linked' },
    ]);
  });

  it('leaves an automatic match for review when the user categorized a row, but links one the user chose', async () => {
    const s = server();
    await s.sync();
    const before = await rows();
    await db.updateTransaction({ id: before.out.id, category: 'dining' });
    s.state.transfers = [s.transfer()];

    const result = await s.sync();

    expect(result.transfers).toMatchObject({
      linked: 0,
      held: [{ matchId: 'match-1', reason: 'categorized' }],
    });
    expect((await rows()).out).toMatchObject({
      transfer_id: null,
      category: 'dining',
    });
    expect(s.reports()).toEqual([]);

    s.state.transfers = [s.transfer({ decidedBy: 'user' })];
    await s.sync();
    expect((await rows()).out).toMatchObject({
      transfer_id: before.in.id,
      category: null,
    });
  });

  it('holds a transfer whose row is reconciled', async () => {
    const s = server();
    await s.sync();
    await db.updateTransaction({ id: (await rows()).in.id, reconciled: true });
    s.state.transfers = [s.transfer()];

    const result = await s.sync();

    expect(result.transfers.held).toEqual([
      { matchId: 'match-1', reason: 'reconciled' },
    ]);
    expect((await rows()).in.transfer_id).toBeNull();
  });

  it('undoes a link that no longer stands, giving back the payee and category from before', async () => {
    const s = server();
    await s.sync();
    const fresh = await rows();
    const landlord = await db.insertPayee({ name: 'Fixture Landlord' });
    await db.updateTransaction({
      id: fresh.out.id,
      payee: landlord,
      category: 'dining',
    });
    s.state.transfers = [s.transfer({ decidedBy: 'user' })];
    await s.sync();
    expect((await rows()).out).toMatchObject({ category: null });
    s.state.transfers = [];
    s.state.unlinks = [s.unlink(2)];

    const result = await s.sync();

    const { out, in: inflow } = await rows();
    expect(out).toMatchObject({
      transfer_id: null,
      payee_name: 'Fixture Landlord',
      category: 'dining',
      tombstone: 0,
    });
    expect(inflow).toMatchObject({
      transfer_id: null,
      payee_name: 'Fixture Transfer',
      category: null,
      tombstone: 0,
    });
    expect(result.transfers.unlinked).toBe(1);
    expect(s.reports().at(-1)).toEqual({
      matchId: 'match-1',
      revision: 2,
      outcome: 'unlinked',
    });
  });

  it('keeps the other bank row when the user undoes the link, with its payee and category from before, and reports it', async () => {
    const s = server();
    await s.sync();
    const fresh = await rows();
    await db.updateTransaction({ id: fresh.in.id, category: 'dining' });
    s.state.transfers = [s.transfer({ decidedBy: 'user' })];
    await s.sync();
    s.state.transfers = [s.transfer({ decidedBy: 'user', linkedHere: true })];
    // The user gives the checking row a payee of their own, which undoes
    // the transfer; Actual would delete the savings row with it.
    const before = await rows();
    const cafe = await db.insertPayee({ name: 'Fixture Cafe' });
    await batchUpdateTransactions({
      updated: [{ id: before.out.id, payee: cafe }],
    });
    expect((await rows()).in).toMatchObject({
      id: before.in.id,
      tombstone: 0,
      transfer_id: null,
      payee_name: 'Fixture Transfer',
      category: 'dining',
    });

    const result = await s.sync();

    const { out, in: inflow } = await rows();
    expect(out).toMatchObject({
      transfer_id: null,
      payee_name: 'Fixture Cafe',
    });
    expect(inflow).toMatchObject({ tombstone: 0, category: 'dining' });
    expect(result.transfers.undoneByUser).toBe(1);
    expect(s.reports().at(-1)).toEqual({
      matchId: 'match-1',
      revision: 1,
      outcome: 'unlinked-by-user',
    });
  });

  it('keeps the other bank row when the user deletes one side, and reports the link undone', async () => {
    const s = server();
    s.state.transfers = [s.transfer()];
    await s.sync();
    s.state.transfers = [s.transfer({ linkedHere: true })];
    const before = await rows();
    await batchUpdateTransactions({ deleted: [{ id: before.out.id }] });
    expect((await rows()).in).toMatchObject({
      tombstone: 0,
      transfer_id: null,
    });

    const result = await s.sync();

    expect(result.transfers.held).toEqual([]);
    expect(s.reports().at(-1)?.outcome).toBe('unlinked-by-user');
    // Reported once: the server rejects the match and lists it no more.
    s.state.transfers = [];
    s.state.unlinks = [];
    expect((await s.sync()).transfers.held).toEqual([]);
  });

  it('keeps the other bank row in its account when the user makes one side a transfer to a third account', async () => {
    const s = server();
    s.state.transfers = [s.transfer()];
    await s.sync();
    const before = await rows();
    await db.insertAccount({ id: 'cash', name: 'Cash' });
    await db.insertPayee({ id: 'to-cash', name: '', transfer_acct: 'cash' });
    await batchUpdateTransactions({
      updated: [{ id: before.out.id, payee: 'to-cash' }],
    });

    const after = await rows();
    expect(after.in).toMatchObject({
      account: 'savings',
      tombstone: 0,
      transfer_id: null,
    });
    const cash = await db.first<{ id: string }>(
      "SELECT id FROM v_transactions_internal WHERE account = 'cash' AND tombstone = 0",
    );
    expect(after.out.transfer_id).toBe(cash?.id);
  });

  it('waits for a link another device made rather than making it again', async () => {
    const s = server();
    s.state.transfers = [s.transfer({ linkedHere: true })];

    const result = await s.sync();

    expect(result.transfers.held).toEqual([
      { matchId: 'match-1', reason: 'link-on-its-way' },
    ]);
    expect((await rows()).out.transfer_id).toBeNull();
    expect(s.reports()).toEqual([]);
  });

  it('waits to undo a link this copy has not received', async () => {
    const s = server();
    await s.sync();
    s.state.unlinks = [s.unlink(2)];

    const result = await s.sync();

    expect(result.transfers.held).toEqual([
      { matchId: 'match-1', reason: 'link-on-its-way' },
    ]);
    expect(s.reports()).toEqual([]);
  });

  it('keeps the other bank row when the bank removes one side of a linked transfer', async () => {
    const s = server();
    s.state.transfers = [s.transfer()];
    await s.sync();
    const before = await rows();
    // A removal with no unlink listed (a link the user made by hand, say).
    s.state.transfers = [];
    s.state.removed.add('in');

    await s.sync();

    const after = await rows();
    expect(after.in.tombstone).toBe(1);
    expect(after.out).toMatchObject({
      id: before.out.id,
      tombstone: 0,
      transfer_id: null,
      payee_name: 'Fixture Transfer',
    });
  });

  it('keeps a transfer the user made with another row after undoing the link', async () => {
    const s = server();
    s.state.transfers = [s.transfer()];
    await s.sync();
    s.state.transfers = [s.transfer({ linkedHere: true })];
    const before = await rows();
    // The user undoes the link, then makes a transfer of their own between
    // the checking row and a row in a third account.
    const cafe = await db.insertPayee({ name: 'Fixture Cafe' });
    await batchUpdateTransactions({
      updated: [{ id: before.out.id, payee: cafe }],
    });
    await db.insertAccount({ id: 'cash', name: 'Cash' });
    const other = await db.insertTransaction({
      account: 'cash',
      date: '2026-11-10',
      amount: 50000,
    });
    await db.updateTransaction({ id: before.out.id, transfer_id: other });
    await db.updateTransaction({ id: other, transfer_id: before.out.id });

    await s.sync();

    const after = await rows();
    expect(after.out.transfer_id).toBe(other);
    expect(after.in).toMatchObject({ tombstone: 0, transfer_id: null });
    expect(s.reports().at(-1)?.outcome).toBe('unlinked-by-user');
  });

  it('links a transfer another device reported but never synced, once the wait is over', async () => {
    const s = server();
    const longAgo = new Date(Date.now() - LINK_WAIT_MS - 1000).toISOString();
    s.state.transfers = [s.transfer({ linkedHere: true, linkedAt: longAgo })];

    const result = await s.sync();

    expect(result.transfers.held).toEqual([]);
    const { out, in: inflow } = await rows();
    expect(out.transfer_id).toBe(inflow.id);
    expect(s.reports()).toEqual([
      { matchId: 'match-1', revision: 1, outcome: 'linked' },
    ]);
  });

  it('holds an unlink another device linked, however long ago, and undoes the link once it arrives', async () => {
    const s = server();
    await s.sync();
    const longAgo = new Date(Date.now() - LINK_WAIT_MS - 1000).toISOString();
    s.state.unlinks = [s.unlink(2, true, longAgo)];

    const held = await s.sync();

    expect(held.transfers.held).toEqual([
      { matchId: 'match-1', reason: 'link-on-its-way' },
    ]);
    expect(s.reports()).toEqual([]);

    // The other device's link and its record arrive.
    const { out, in: inflow } = await rows();
    await db.updateTransaction({
      id: out.id,
      transfer_id: inflow.id,
      payee: 'to-savings',
    });
    await db.updateTransaction({
      id: inflow.id,
      transfer_id: out.id,
      payee: 'to-checking',
    });
    await writeLinkRecord('match-1', { revision: 1, rows: {} });

    await s.sync();

    const after = await rows();
    expect(after.out.transfer_id).toBeNull();
    expect(after.in.transfer_id).toBeNull();
    expect(s.reports()).toEqual([
      { matchId: 'match-1', revision: 2, outcome: 'unlinked' },
    ]);
  });

  it('undoes its own link when the report of it was lost', async () => {
    const s = server();
    s.state.transfers = [s.transfer()];
    await s.sync();
    // The server never heard of the link, and the match ended.
    s.state.transfers = [];
    s.state.unlinks = [s.unlink(2, false)];

    await s.sync();

    const { out, in: inflow } = await rows();
    expect(out.transfer_id).toBeNull();
    expect(inflow.transfer_id).toBeNull();
    expect(s.reports().at(-1)?.outcome).toBe('unlinked');
  });

  it('leaves a transfer the user made by hand between the same rows', async () => {
    const s = server();
    await s.sync();
    const { out, in: inflow } = await rows();
    await db.updateTransaction({ id: out.id, transfer_id: inflow.id });
    await db.updateTransaction({ id: inflow.id, transfer_id: out.id });
    s.state.unlinks = [s.unlink(1, false)];

    await s.sync();

    expect((await rows()).out.transfer_id).toBe(inflow.id);
    expect(s.reports()).toEqual([
      { matchId: 'match-1', revision: 1, outcome: 'unlinked' },
    ]);
  });

  it('waits for a link made again on another device after this one undid it', async () => {
    const s = server();
    s.state.transfers = [s.transfer()];
    await s.sync();
    s.state.transfers = [];
    s.state.unlinks = [s.unlink(2)];
    await s.sync();
    // Matched again; another device linked revision 3 and reported it.
    s.state.unlinks = [];
    s.state.transfers = [s.transfer({ revision: 3, linkedHere: true })];
    s.sent.length = 0;

    const result = await s.sync();

    expect(result.transfers.held).toEqual([
      { matchId: 'match-1', reason: 'link-on-its-way' },
    ]);
    expect(s.reports()).toEqual([]);
  });

  it('follows each bank row on its own without copying it onto the other', async () => {
    const s = server();
    s.state.transfers = [s.transfer()];
    await s.sync();
    s.state.transfers = [s.transfer({ linkedHere: true })];
    const before = await rows();
    await db.updateTransaction({ id: before.in.id, notes: 'Mine' });
    s.state.changed.out = { date: '2026-11-11' };

    await s.sync();

    const after = await db.first<{ notes: string | null; amount: number }>(
      'SELECT notes, amount FROM v_transactions_internal WHERE id = ?',
      [before.in.id],
    );
    expect(after).toEqual({ notes: 'Mine', amount: 50000 });
    expect((await rows()).out.transfer_id).toBe(before.in.id);
  });

  describe("Actual's transfer hooks", () => {
    // A transfer the user makes by hand from the checking bank row to a
    // third account: Actual adds a row of its own there.
    async function manualTransfer() {
      const s = server();
      await s.sync();
      await db.insertAccount({ id: 'cash', name: 'Cash' });
      await db.insertPayee({ id: 'to-cash', name: '', transfer_acct: 'cash' });
      const { out } = await rows();
      await batchUpdateTransactions({
        updated: [{ id: out.id, payee: 'to-cash' }],
      });
      const manual = await db.first<{ id: string; transfer_id: string }>(
        "SELECT id, transfer_id FROM v_transactions_internal WHERE account = 'cash' AND tombstone = 0",
      );
      if (!manual) throw new Error('no row in cash');
      expect(manual.transfer_id).toBe(out.id);
      return { bank: out.id, manual: manual.id };
    }
    async function row(id: string) {
      return db.first<{
        transfer_id: string | null;
        category: string | null;
        amount: number;
        payee: string | null;
        notes: string | null;
        account: string;
      }>(
        'SELECT transfer_id, category, amount, payee, notes, account FROM v_transactions_internal WHERE id = ?',
        [id],
      );
    }

    it('clears a category set on a row linked to a bank row, as for any transfer', async () => {
      const { manual } = await manualTransfer();

      await batchUpdateTransactions({
        updated: [{ id: manual, category: 'dining' }],
      });

      expect(await row(manual)).toMatchObject({ category: null });
    });

    it('undoes the transfer when a row linked to a bank row gets another amount', async () => {
      const { bank, manual } = await manualTransfer();

      await batchUpdateTransactions({
        updated: [{ id: manual, amount: 40000 }],
      });

      expect(await row(manual)).toMatchObject({
        transfer_id: null,
        payee: null,
        amount: 40000,
      });
      expect(await row(bank)).toMatchObject({
        transfer_id: null,
        amount: -50000,
      });
      expect((await rows()).out.payee_name).toBe('Fixture Transfer');
    });

    it('still mirrors amount, notes and account for a transfer between rows of the user', async () => {
      await db.insertAccount({ id: 'cash', name: 'Cash' });
      await db.insertPayee({ id: 'to-cash', name: '', transfer_acct: 'cash' });
      await batchUpdateTransactions({
        added: [
          {
            id: 'mine',
            account: 'checking',
            date: '2026-11-10',
            amount: -1000,
            payee: 'to-savings',
          },
        ],
      });
      const other = (await row('mine'))?.transfer_id ?? '';

      await batchUpdateTransactions({
        updated: [{ id: 'mine', amount: -2000, notes: 'Rent' }],
      });
      expect(await row(other)).toMatchObject({
        amount: 2000,
        notes: 'Rent',
        account: 'savings',
      });

      await batchUpdateTransactions({
        updated: [{ id: 'mine', payee: 'to-cash' }],
      });
      expect(await row(other)).toMatchObject({ account: 'cash' });
    });
  });
});
