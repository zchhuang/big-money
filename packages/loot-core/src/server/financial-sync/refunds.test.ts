import { v4 as uuidv4 } from 'uuid';

import * as db from '#server/db';
import type {
  LedgerAcknowledgement,
  LedgerPlan,
  LedgerPlanRefund,
  LedgerPlanRefundUndo,
} from '#types/models';

import { applyLedgerPlan } from './coordinator';
import { readHeld } from './held';
import { APPLY_WAIT_MS, mirrorLines } from './refunds';

// Refunds and repayments against a real test budget
// (docs/big-money/FINANCIAL_DATA.md, Refunds and repayments). Only the server
// is stood in for: it serves the plan below and records reports.

type Row = {
  id: string;
  category: string | null;
  amount: number;
  is_parent: number;
  tombstone: number;
};
async function row(id: 'bought' | 'back'): Promise<Row> {
  const found = await db.first<Row>(
    `SELECT id, category, amount, is_parent, tombstone
       FROM v_transactions_internal WHERE imported_id = ?`,
    [`big-money:${id}`],
  );
  if (!found) throw new Error(`no row for ${id}`);
  return found;
}
async function lines(parentId: string) {
  return db.all<{ category: string | null; amount: number }>(
    `SELECT category, amount FROM v_transactions_internal
      WHERE parent_id = ? AND tombstone = 0
      ORDER BY sort_order DESC, id`,
    [parentId],
  );
}

// The server's side: a purchase of 80.00 on the card and an inflow back.
function server({ inflow = 8000 } = {}) {
  const rowIds = new Map<string, string>();
  const sent: LedgerAcknowledgement[] = [];
  const state = {
    // What the bank says the inflow is now.
    inflow,
    refunds: [] as LedgerPlanRefund[],
    refundUndos: [] as LedgerPlanRefundUndo[],
  };
  function side(id: 'bought' | 'back') {
    return {
      canonicalId: id,
      actualTransactionId: rowIds.get(id) ?? null,
      importedId: `big-money:${id}`,
      account: 'card',
    };
  }
  return {
    sent,
    state,
    reports() {
      return sent.flatMap(a => a.refunds ?? []);
    },
    refund(patch: Partial<LedgerPlanRefund> = {}): LedgerPlanRefund {
      return {
        matchId: 'match-1',
        revision: 1,
        kind: 'refund',
        purchase: side('bought'),
        inflow: side('back'),
        decidedBy: 'automatic',
        appliedHere: false,
        appliedAt: null,
        ...patch,
      };
    },
    undo(patch: Partial<LedgerPlanRefundUndo> = {}): LedgerPlanRefundUndo {
      return {
        matchId: 'match-1',
        revision: 2,
        kind: 'refund',
        purchase: side('bought'),
        inflow: side('back'),
        appliedHere: true,
        appliedAt: new Date().toISOString(),
        ...patch,
      };
    },
    plan(): LedgerPlan {
      return {
        upserts: (['bought', 'back'] as const).map(id => ({
          canonicalId: id,
          actualTransactionId: rowIds.get(id) ?? null,
          transaction: {
            account: 'card',
            date: id === 'bought' ? '2026-11-01' : '2026-11-05',
            amount: id === 'bought' ? -8000 : state.inflow,
            imported_id: `big-money:${id}`,
            imported_payee: 'Fixture Shop',
            pending: false,
          },
        })),
        deletions: [],
        excluded: [],
        refunds: state.refunds,
        refundUndos: state.refundUndos,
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
  await db.insertAccount({ id: 'card', name: 'Card' });
  await db.insertCategoryGroup({ id: 'group', name: 'Group' });
  for (const id of ['dining', 'clothing', 'gifts', 'household']) {
    await db.insertCategory({ id, name: id, cat_group: 'group' });
  }
});

// The rows in the budget, the purchase categorized, then the match listed.
async function seeded(options?: { inflow?: number }) {
  const s = server(options);
  await s.sync();
  await db.updateTransaction({
    id: (await row('bought')).id,
    category: 'clothing',
  });
  s.sent.length = 0;
  return s;
}

// The purchase split 50.00 clothing, 20.00 gifts, 10.00 household.
async function splitPurchase() {
  const bought = await row('bought');
  await db.updateTransaction({
    id: bought.id,
    is_parent: true,
    category: null,
  });
  for (const [n, category, amount] of [
    [3, 'clothing', -5000],
    [2, 'gifts', -2000],
    [1, 'household', -1000],
  ] as const) {
    await db.insertTransaction({
      id: `bought-${n}`,
      account: 'card',
      date: '2026-11-01',
      amount,
      category,
      is_child: true,
      parent_id: bought.id,
      sort_order: n,
    });
  }
}
async function lineIds(parentId: string) {
  return (
    await db.all<{ id: string }>(
      `SELECT id FROM v_transactions_internal
        WHERE parent_id = ? AND tombstone = 0 ORDER BY id`,
      [parentId],
    )
  ).map(r => r.id);
}

describe('refunds in applyLedgerPlan', () => {
  it("gives the inflow the purchase's category and reports it once", async () => {
    const s = await seeded();
    s.state.refunds = [s.refund()];

    const result = await s.sync();

    expect(await row('back')).toMatchObject({ category: 'clothing' });
    expect(result.refunds).toEqual({
      applied: 1,
      followed: 0,
      unapplied: 0,
      held: [],
    });
    expect(s.reports()).toEqual([
      { matchId: 'match-1', revision: 1, outcome: 'applied' },
    ]);

    s.state.refunds = [s.refund({ appliedHere: true })];
    const again = await s.sync();
    expect(again.refunds.applied).toBe(0);
    expect(s.reports()).toHaveLength(1);
  });

  it('follows the purchase when the user recategorizes it', async () => {
    const s = await seeded();
    s.state.refunds = [s.refund()];
    await s.sync();
    await db.updateTransaction({
      id: (await row('bought')).id,
      category: 'gifts',
    });
    s.state.refunds = [s.refund({ appliedHere: true })];

    const result = await s.sync();

    expect(await row('back')).toMatchObject({ category: 'gifts' });
    expect(result.refunds).toMatchObject({ applied: 0, followed: 1 });
  });

  it('leaves an inflow the user recategorized by hand, and stops following', async () => {
    const s = await seeded();
    s.state.refunds = [s.refund()];
    await s.sync();
    await db.updateTransaction({
      id: (await row('back')).id,
      category: 'household',
    });
    await db.updateTransaction({
      id: (await row('bought')).id,
      category: 'gifts',
    });
    s.state.refunds = [s.refund({ appliedHere: true })];

    const result = await s.sync();

    expect(await row('back')).toMatchObject({ category: 'household' });
    expect(result.refunds.held).toEqual([
      { matchId: 'match-1', reason: 'categorized-by-you' },
    ]);
  });

  it('holds a reconciled inflow', async () => {
    const s = await seeded();
    await db.updateTransaction({
      id: (await row('back')).id,
      reconciled: true,
    });
    s.state.refunds = [s.refund()];

    const result = await s.sync();

    expect(await row('back')).toMatchObject({ category: null });
    expect(result.refunds.held).toEqual([
      { matchId: 'match-1', reason: 'reconciled' },
    ]);
    expect(s.reports()).toEqual([]);
  });

  it('holds while the purchase has no category', async () => {
    const s = server();
    s.state.refunds = [s.refund()];

    const result = await s.sync();

    expect(await row('back')).toMatchObject({ category: null });
    expect(result.refunds.held).toEqual([
      { matchId: 'match-1', reason: 'purchase-uncategorized' },
    ]);
  });

  it('holds an automatic match over a category the inflow has, but applies one the user chose, and Undo gives it back', async () => {
    const s = await seeded();
    await db.updateTransaction({
      id: (await row('back')).id,
      category: 'dining',
    });
    s.state.refunds = [s.refund()];

    const held = await s.sync();
    expect(held.refunds.held).toEqual([
      { matchId: 'match-1', reason: 'categorized' },
    ]);
    expect(await row('back')).toMatchObject({ category: 'dining' });

    s.state.refunds = [s.refund({ revision: 2, decidedBy: 'user' })];
    await s.sync();
    expect(await row('back')).toMatchObject({ category: 'clothing' });

    s.state.refunds = [];
    s.state.refundUndos = [s.undo({ revision: 3 })];
    const undone = await s.sync();
    expect(await row('back')).toMatchObject({ category: 'dining' });
    expect(undone.refunds.unapplied).toBe(1);
    expect(s.reports().at(-1)).toEqual({
      matchId: 'match-1',
      revision: 3,
      outcome: 'unapplied',
    });
  });

  it('reports an undo it has nothing to do for, but keeps a category the user set since', async () => {
    const s = await seeded();
    s.state.refundUndos = [s.undo({ appliedHere: false, appliedAt: null })];
    await s.sync();
    expect(s.reports()).toEqual([
      { matchId: 'match-1', revision: 2, outcome: 'unapplied' },
    ]);

    s.sent.length = 0;
    s.state.refundUndos = [];
    s.state.refunds = [s.refund({ revision: 3 })];
    await s.sync();
    await db.updateTransaction({
      id: (await row('back')).id,
      category: 'household',
    });
    s.state.refunds = [];
    s.state.refundUndos = [s.undo({ revision: 4 })];
    await s.sync();
    expect(await row('back')).toMatchObject({ category: 'household' });
    expect(s.reports().at(-1)).toMatchObject({ outcome: 'unapplied' });
  });

  it('mirrors a split purchase onto a full refund, and Undo takes the split away', async () => {
    const s = server();
    await s.sync();
    const bought = await row('bought');
    await db.updateTransaction({
      id: bought.id,
      is_parent: true,
      category: null,
    });
    for (const [n, category, amount] of [
      [3, 'clothing', -5000],
      [2, 'gifts', -2000],
      [1, 'household', -1000],
    ] as const) {
      await db.insertTransaction({
        id: `bought-${n}`,
        account: 'card',
        date: '2026-11-01',
        amount,
        category,
        is_child: true,
        parent_id: bought.id,
        sort_order: n,
      });
    }
    s.state.refunds = [s.refund()];

    await s.sync();

    const back = await row('back');
    expect(back).toMatchObject({ is_parent: 1, category: null });
    expect(await lines(back.id)).toEqual([
      { category: 'clothing', amount: 5000 },
      { category: 'gifts', amount: 2000 },
      { category: 'household', amount: 1000 },
    ]);
    expect(s.reports()).toEqual([
      { matchId: 'match-1', revision: 1, outcome: 'applied' },
    ]);

    s.state.refunds = [];
    s.state.refundUndos = [s.undo()];
    await s.sync();
    expect(await row('back')).toMatchObject({ is_parent: 0, category: null });
    expect(await lines(back.id)).toEqual([]);
  });

  it('holds a partial refund of a split purchase for the user', async () => {
    const s = server({ inflow: 3000 });
    await s.sync();
    const bought = await row('bought');
    await db.updateTransaction({
      id: bought.id,
      is_parent: true,
      category: null,
    });
    await db.insertTransaction({
      id: 'bought-1',
      account: 'card',
      date: '2026-11-01',
      amount: -8000,
      category: 'clothing',
      is_child: true,
      parent_id: bought.id,
    });
    s.state.refunds = [s.refund()];

    const result = await s.sync();

    expect(result.refunds.held).toEqual([
      { matchId: 'match-1', reason: 'split-partial' },
    ]);
    expect(await row('back')).toMatchObject({ is_parent: 0, category: null });
  });

  it('writes the same split lines on every device, so two devices applying it at once converge', async () => {
    async function apply(otherRows: number) {
      await global.emptyDatabase()();
      // The device's own rows took other ids before.
      for (let i = 0; i < otherRows; i++) uuidv4();
      await db.insertAccount({ id: 'card', name: 'Card' });
      await db.insertCategoryGroup({ id: 'group', name: 'Group' });
      for (const id of ['clothing', 'gifts', 'household']) {
        await db.insertCategory({ id, name: id, cat_group: 'group' });
      }
      const s = server();
      await s.sync();
      await splitPurchase();
      s.state.refunds = [s.refund()];
      await s.sync();
      return lineIds((await row('back')).id);
    }
    const first = await apply(0);
    const second = await apply(5);
    expect(first).toHaveLength(3);
    expect(second).toEqual(first);
  });

  it('follows a changed split, and can change it back', async () => {
    const s = server();
    await s.sync();
    await splitPurchase();
    s.state.refunds = [s.refund()];
    await s.sync();
    s.state.refunds = [s.refund({ appliedHere: true })];
    const notes = async () =>
      (
        await db.all<{ notes: string | null }>(
          `SELECT notes FROM v_transactions_internal
            WHERE parent_id = ? AND tombstone = 0 ORDER BY sort_order DESC`,
          [(await row('back')).id],
        )
      ).map(l => l.notes);
    await db.updateTransaction({ id: 'refund-match-1-0', notes: 'kept' });
    await db.updateTransaction({ id: 'bought-2', category: 'household' });
    await s.sync();
    // The user's note on a line the mirror keeps stays.
    expect(await notes()).toEqual(['kept', null, null]);
    const back = await row('back');
    expect((await lines(back.id)).map(l => l.category)).toEqual([
      'clothing',
      'household',
      'household',
    ]);
    await db.updateTransaction({ id: 'bought-2', category: 'gifts' });
    const result = await s.sync();
    expect(result.refunds.followed).toBe(1);
    expect(await lines(back.id)).toEqual([
      { category: 'clothing', amount: 5000 },
      { category: 'gifts', amount: 2000 },
      { category: 'household', amount: 1000 },
    ]);
  });

  it('brings back a mirrored line as the mirror wrote it', async () => {
    const s = server();
    await s.sync();
    await splitPurchase();
    s.state.refunds = [s.refund()];
    await s.sync();
    s.state.refunds = [s.refund({ appliedHere: true })];
    await db.updateTransaction({ id: 'refund-match-1-2', notes: 'mine' });
    // The purchase loses its last line, then gets it back.
    await db.deleteTransaction({ id: 'bought-1' });
    await db.updateTransaction({ id: 'bought-3', amount: -6000 });
    await s.sync();
    await db.updateTransaction({ id: 'bought-3', amount: -5000 });
    await db.updateTransaction({ id: 'bought-1', tombstone: false });
    await s.sync();

    const back = await row('back');
    expect(
      await db.all(
        `SELECT id, notes, amount FROM v_transactions_internal
          WHERE parent_id = ? AND tombstone = 0 ORDER BY sort_order DESC`,
        [back.id],
      ),
    ).toEqual([
      { id: 'refund-match-1-0', notes: null, amount: 5000 },
      { id: 'refund-match-1-1', notes: null, amount: 2000 },
      { id: 'refund-match-1-2', notes: null, amount: 1000 },
    ]);
  });

  it('applies a match another device reported once the wait is over, and holds it until then', async () => {
    const s = await seeded();
    s.state.refunds = [
      s.refund({ appliedHere: true, appliedAt: new Date().toISOString() }),
    ];
    const waiting = await s.sync();
    expect(waiting.refunds.held).toEqual([
      { matchId: 'match-1', reason: 'applied-on-its-way' },
    ]);
    expect(await row('back')).toMatchObject({ category: null });

    s.state.refunds = [
      s.refund({
        appliedHere: true,
        appliedAt: new Date(Date.now() - APPLY_WAIT_MS - 1000).toISOString(),
      }),
    ];
    const late = await s.sync();
    expect(late.refunds.applied).toBe(1);
    expect(await row('back')).toMatchObject({ category: 'clothing' });
  });

  it('applies a new match on an inflow whose old match it undid in the same sync', async () => {
    const s = await seeded();
    s.state.refunds = [s.refund()];
    await s.sync();
    await db.updateTransaction({
      id: (await row('bought')).id,
      category: 'gifts',
    });
    s.state.refunds = [s.refund({ matchId: 'match-2' })];
    s.state.refundUndos = [s.undo()];

    const result = await s.sync();

    expect(result.refunds).toMatchObject({
      applied: 1,
      unapplied: 1,
      held: [],
    });
    expect(await row('back')).toMatchObject({ category: 'gifts' });
    // Undoing the new one gives back the inflow's own (no) category.
    s.state.refunds = [];
    s.state.refundUndos = [s.undo({ matchId: 'match-2' })];
    await s.sync();
    expect(await row('back')).toMatchObject({ category: null });
  });

  it('holds an inflow in an off-budget account', async () => {
    await db.update('accounts', { id: 'card', offbudget: 1 });
    const s = await seeded();
    s.state.refunds = [s.refund()];

    const result = await s.sync();

    expect(result.refunds.held).toEqual([
      { matchId: 'match-1', reason: 'off-budget' },
    ]);
    expect(await row('back')).toMatchObject({ category: null, is_parent: 0 });
  });

  it('stops following an inflow the user then put in a transfer', async () => {
    const s = await seeded();
    s.state.refunds = [s.refund()];
    await s.sync();
    await db.updateTransaction({
      id: (await row('back')).id,
      transfer_id: (await row('bought')).id,
    });
    await db.updateTransaction({
      id: (await row('bought')).id,
      category: 'gifts',
    });
    s.state.refunds = [s.refund({ appliedHere: true })];

    const result = await s.sync();

    expect(result.refunds.held).toEqual([
      { matchId: 'match-1', reason: 'linked-elsewhere' },
    ]);
    expect(await row('back')).toMatchObject({ category: 'clothing' });
  });

  it('takes the mirror away when the bank changes the inflow to a partial refund, and mirrors it again when it is full', async () => {
    const s = server();
    await s.sync();
    await splitPurchase();
    s.state.refunds = [s.refund()];
    await s.sync();
    s.state.refunds = [s.refund({ appliedHere: true })];
    s.state.inflow = 3000;

    const partial = await s.sync();

    const back = await row('back');
    expect(back).toMatchObject({ amount: 3000, is_parent: 0, category: null });
    expect(await lines(back.id)).toEqual([]);
    expect(partial.refunds.held).toEqual([
      { matchId: 'match-1', reason: 'split-partial' },
    ]);
    expect(s.reports().at(-1)).toEqual({
      matchId: 'match-1',
      revision: 1,
      outcome: 'unapplied',
    });

    s.state.inflow = 8000;
    s.state.refunds = [s.refund({ appliedHere: false })];
    await s.sync();
    expect((await lines(back.id)).map(l => l.amount)).toEqual([
      5000, 2000, 1000,
    ]);
  });

  it('leaves a mirrored split the sync takes away first off the held list, as the sync does', async () => {
    const s = server();
    await s.sync();
    await splitPurchase();
    s.state.refunds = [s.refund()];
    await s.sync();
    expect((await row('back')).is_parent).toBe(1);
    // The bank changes the inflow: the sync takes the mirror away before it
    // writes, so the new amount lands and nothing is held as \`split\`.
    s.state.refunds = [s.refund({ appliedHere: true })];
    s.state.inflow = 3000;

    expect(await readHeld(s.plan())).toEqual([]);
    const result = await s.sync();
    expect(result.held).toEqual([]);
    expect(await row('back')).toMatchObject({ amount: 3000, is_parent: 0 });
  });

  it('takes a mirror away once when two records hold the same lines on one inflow', async () => {
    const s = server();
    await s.sync();
    await splitPurchase();
    s.state.refunds = [s.refund()];
    await s.sync();
    // An earlier match the server rejected left a record with the same
    // lines on the same inflow, and a category of its own from before.
    const record = await db.first<{ value: string }>(
      'SELECT value FROM preferences WHERE id = ?',
      ['refund-link-match-1'],
    );
    await db.update('preferences', {
      id: 'refund-link-match-0',
      value: JSON.stringify({ ...JSON.parse(record!.value), before: 'gifts' }),
    });
    s.state.refundUndos = [s.undo({ matchId: 'match-0' })];
    s.state.refunds = [s.refund({ appliedHere: true })];
    s.state.inflow = 3000;
    s.sent.length = 0;

    await s.sync();

    // Restored once, by the first record: the second finds no mirror.
    expect(await row('back')).toMatchObject({
      amount: 3000,
      is_parent: 0,
      category: 'gifts',
    });
    expect(s.reports().filter(r => r.outcome === 'unapplied')).toEqual([
      { matchId: 'match-0', revision: 2, outcome: 'unapplied' },
    ]);
  });

  it('holds an undo while the inflow is reconciled', async () => {
    const s = await seeded();
    s.state.refunds = [s.refund()];
    await s.sync();
    await db.updateTransaction({
      id: (await row('back')).id,
      reconciled: true,
    });
    s.state.refunds = [];
    s.state.refundUndos = [s.undo()];
    s.sent.length = 0;

    const result = await s.sync();

    expect(result.refunds.held).toEqual([
      { matchId: 'match-1', reason: 'reconciled' },
    ]);
    expect(await row('back')).toMatchObject({ category: 'clothing' });
    expect(s.reports()).toEqual([]);
  });

  it('undoes a match the user made over a category once it becomes automatic, and holds it for review', async () => {
    const s = await seeded();
    await db.updateTransaction({
      id: (await row('back')).id,
      category: 'dining',
    });
    s.state.refunds = [s.refund({ decidedBy: 'user' })];
    await s.sync();
    expect(await row('back')).toMatchObject({ category: 'clothing' });
    s.sent.length = 0;
    s.state.refunds = [s.refund({ revision: 2, appliedHere: true })];

    const result = await s.sync();

    expect(await row('back')).toMatchObject({ category: 'dining' });
    expect(result.refunds.held).toEqual([
      { matchId: 'match-1', reason: 'categorized' },
    ]);
    expect(s.reports()).toEqual([
      { matchId: 'match-1', revision: 2, outcome: 'unapplied' },
    ]);
  });

  it('leaves the mirror in place while the bank cannot change the inflow, with no reports back and forth', async () => {
    const s = server();
    await s.sync();
    await splitPurchase();
    s.state.refunds = [s.refund()];
    await s.sync();
    s.state.refunds = [s.refund({ appliedHere: true })];
    // The account is closed: the bank's revised amount is held.
    await db.update('accounts', { id: 'card', closed: 1 });
    s.state.inflow = 3000;
    s.sent.length = 0;

    await s.sync();
    const result = await s.sync();

    const back = await row('back');
    expect(back).toMatchObject({ amount: 8000, is_parent: 1 });
    expect((await lines(back.id)).map(l => l.amount)).toEqual([
      5000, 2000, 1000,
    ]);
    expect(result.refunds).toMatchObject({ applied: 0, unapplied: 0 });
    expect(s.reports()).toEqual([]);
  });

  it('ends with one split when two devices applied it from different versions of the purchase', async () => {
    type Line = {
      id: string;
      amount: number;
      category: string | null;
      sort_order: number;
    };
    async function fresh() {
      await global.emptyDatabase()();
      await db.insertAccount({ id: 'card', name: 'Card' });
      await db.insertCategoryGroup({ id: 'group', name: 'Group' });
      for (const id of ['clothing', 'gifts', 'household', 'dining']) {
        await db.insertCategory({ id, name: id, cat_group: 'group' });
      }
    }
    // The purchase as the other device saw it: 40.00 of the clothing moved
    // to a fourth line.
    async function fourLines() {
      await db.updateTransaction({ id: 'bought-3', amount: -4000 });
      await db.insertTransaction({
        id: 'bought-0',
        account: 'card',
        date: '2026-11-01',
        amount: -1000,
        category: 'dining',
        is_child: true,
        parent_id: (await row('bought')).id,
        sort_order: 0,
      });
    }
    async function written() {
      const back = await row('back');
      const rows = await db.all<Line>(
        `SELECT id, amount, category, sort_order FROM v_transactions_internal
          WHERE parent_id = ? AND tombstone = 0`,
        [back.id],
      );
      const record = await db.first<{ value: string }>(
        "SELECT value FROM preferences WHERE id = 'refund-link-match-1'",
      );
      return { rows, record: record?.value ?? null };
    }

    // Another device's rows and record arriving, each field taking the
    // later write, as the sync merges them.
    async function receive(sent: Awaited<ReturnType<typeof written>>) {
      const back = await row('back');
      for (const line of sent.rows) {
        const fields = { ...line, parent_id: back.id, tombstone: false };
        const known = await db.first<{ id: string }>(
          'SELECT id FROM transactions WHERE id = ?',
          [line.id],
        );
        if (known) {
          await db.updateTransaction(fields);
        } else {
          await db.insertTransaction({
            ...fields,
            account: 'card',
            date: '2026-11-05',
            is_child: true,
          });
        }
      }
      await db.update('preferences', {
        id: 'refund-link-match-1',
        value: sent.record,
      });
    }
    // One device mirrors the purchase as it saw it.
    async function device(lines: 3 | 4) {
      await fresh();
      const s = server();
      await s.sync();
      await splitPurchase();
      if (lines === 4) await fourLines();
      s.state.refunds = [s.refund()];
      await s.sync();
      return s;
    }
    const fourMirrored = [
      { category: 'clothing', amount: 4000 },
      { category: 'gifts', amount: 2000 },
      { category: 'household', amount: 1000 },
      { category: 'dining', amount: 1000 },
    ];

    await device(4);
    const four = await written();
    await device(3);
    const three = await written();

    // The three-line device receives the later four-line write, its
    // purchase now four lines too.
    let s = await device(3);
    await fourLines();
    await receive(four);
    s.state.refunds = [s.refund({ appliedHere: true })];
    let result = await s.sync();
    expect(await lines((await row('back')).id)).toEqual(fourMirrored);
    expect(result.refunds.held).toEqual([]);

    // The four-line device receives the later three-line write: the
    // fourth line is left over, then the mirror follows the purchase.
    s = await device(4);
    await receive(three);
    s.state.refunds = [s.refund({ appliedHere: true })];
    result = await s.sync();
    expect(await lines((await row('back')).id)).toEqual(fourMirrored);
    expect(result.refunds.held).toEqual([]);
  });
});

// Actual's split Distribute (`onDistributeRemainder` in TransactionsTable):
// the amount over n lines, each floored, the leftover cents one at a time to
// the lines in order.
function distribute(amount: number, n: number) {
  const each = Math.floor(amount / n);
  let left = amount - each * n;
  return Array.from({ length: n }, () => {
    const cents = left > 0 ? 1 : 0;
    left -= cents;
    return each + cents;
  });
}

describe('mirrorLines', () => {
  it.each([
    [100, 3],
    [1000, 3],
    [1, 4],
    [9999, 7],
    [8000, 6],
  ])(
    'rounds %i over %i equal lines exactly as split Distribute does',
    (amount, n) => {
      const purchase = Array.from({ length: n }, () => ({
        category: 'c',
        amount: -1000,
      }));
      expect(mirrorLines(purchase, amount).map(l => l.amount)).toEqual(
        distribute(amount, n),
      );
    },
  );

  it('shares in proportion, flooring each, leftover cents to the lines in order', () => {
    const purchase = [
      { category: 'a', amount: -5000 },
      { category: 'b', amount: -2000 },
      { category: 'c', amount: -1000 },
    ];
    // 30.01 of 80.00: 18.75625, 7.5025, 3.75125 → 18.75, 7.50, 3.75 and
    // one leftover cent to the first line.
    expect(mirrorLines(purchase, 3001)).toEqual([
      { category: 'a', amount: 1876 },
      { category: 'b', amount: 750 },
      { category: 'c', amount: 375 },
    ]);
    expect(mirrorLines(purchase, 8000).map(l => l.amount)).toEqual([
      5000, 2000, 1000,
    ]);
  });
});
