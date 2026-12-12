import * as db from '#server/db';
import type {
  LedgerAcknowledgement,
  LedgerPlan,
  LedgerPlanBalance,
  LedgerPlanOpening,
  PlannedTransaction,
} from '#types/models';

import { applyLedgerPlan } from './coordinator';

// Integration tests against a real test budget. Only the sync server is
// stood in for: `acknowledge` records what would be sent, and the plans are
// what the server would return.

type Row = {
  id: string;
  account: string;
  imported_id: string | null;
  amount: number;
  date: number;
  cleared: number;
  pending: number | null;
  tombstone: number;
  category: string | null;
  payee_name: string | null;
  parent_id: string | null;
};

function rows(): Promise<Row[]> {
  return db.all<Row>(
    `SELECT t.id, t.account, t.imported_id, t.amount, t.date, t.cleared,
            t.pending, t.tombstone, t.category, t.parent_id, p.name AS payee_name
       FROM v_transactions_internal t
       LEFT JOIN payees p ON p.id = t.payee
      ORDER BY t.imported_id, t.id`,
  );
}
function liveRows() {
  return rows().then(all => all.filter(r => r.tombstone === 0));
}

function planned(
  id: string,
  patch: Partial<PlannedTransaction> = {},
): PlannedTransaction {
  return {
    account: 'checking',
    date: '2026-11-10',
    amount: -1299,
    imported_id: `big-money:${id}`,
    imported_payee: 'Fixture Cafe',
    pending: false,
    ...patch,
  };
}

// A stand-in for the server: it applies acknowledgements to its own plan the
// way the real server does, so later plans carry the acknowledged IDs.
function server(initial: Array<[string, PlannedTransaction]>) {
  const state = new Map(
    initial.map(([id, transaction]) => [
      id,
      {
        transaction,
        actualTransactionId: null as string | null,
        removed: false,
        removalAcknowledged: false,
      },
    ]),
  );
  const sent: LedgerAcknowledgement[] = [];
  // Opening rows the server was told about, by financial account.
  const openingRows = new Map<string, string>();
  let failNext = false;
  return {
    sent,
    openingRows,
    failNextAcknowledgement() {
      failNext = true;
    },
    change(id: string, patch: Partial<PlannedTransaction>) {
      const entry = state.get(id)!;
      entry.transaction = { ...entry.transaction, ...patch };
    },
    remove(id: string) {
      state.get(id)!.removed = true;
    },
    // What unmapping and mapping again to `account` do to the plan: the
    // budget's links are gone and every row now targets the new account.
    remap(account: string) {
      openingRows.clear();
      for (const entry of state.values()) {
        entry.actualTransactionId = null;
        entry.removalAcknowledged = false;
        entry.transaction = { ...entry.transaction, account };
      }
    },
    add(id: string, transaction: PlannedTransaction) {
      state.set(id, {
        transaction,
        actualTransactionId: null,
        removed: false,
        removalAcknowledged: false,
      });
    },
    plan(): LedgerPlan {
      const entries = [...state.entries()];
      return {
        upserts: entries
          .filter(([, e]) => !e.removed)
          .map(([canonicalId, e]) => ({
            canonicalId,
            actualTransactionId: e.actualTransactionId,
            transaction: e.transaction,
          })),
        deletions: entries
          .filter(([, e]) => e.removed)
          .map(([canonicalId, e]) => ({
            canonicalId,
            actualTransactionId: e.actualTransactionId,
            importedId: e.transaction.imported_id,
            removalAcknowledged: e.removalAcknowledged,
          })),
        excluded: [],
      };
    },
    async acknowledge(ack: LedgerAcknowledgement) {
      if (failNext) {
        failNext = false;
        throw new Error('network-failure');
      }
      sent.push(ack);
      for (const { canonicalId, actualTransactionId } of ack.transactions) {
        state.get(canonicalId)!.actualTransactionId = actualTransactionId;
      }
      for (const canonicalId of ack.removals) {
        state.get(canonicalId)!.removalAcknowledged = true;
      }
      for (const { financialAccountId, actualTransactionId } of ack.openings ??
        []) {
        openingRows.set(financialAccountId, actualTransactionId);
      }
    },
  };
}
function sync(s: ReturnType<typeof server>) {
  return applyLedgerPlan(s.plan(), ack => s.acknowledge(ack));
}

beforeEach(async () => {
  await global.emptyDatabase()();
  await db.insertAccount({ id: 'checking', name: 'Checking' });
  await db.insertAccount({ id: 'savings', name: 'Savings' });
  await db.insertCategoryGroup({ id: 'group', name: 'Group' });
  await db.insertCategory({ id: 'dining', name: 'Dining', cat_group: 'group' });
});

describe('applyLedgerPlan', () => {
  it('adds posted and pending rows, marks pending ones, and acknowledges every row', async () => {
    const s = server([
      ['posted', planned('posted')],
      ['pending', planned('pending', { pending: true, amount: -500 })],
    ]);

    const result = await sync(s);

    expect(result).toMatchObject({
      added: 2,
      updated: 0,
      removed: 0,
      held: [],
    });
    const written = await liveRows();
    expect(
      written.map(r => [r.imported_id, r.amount, r.cleared, r.pending]),
    ).toEqual([
      ['big-money:pending', -500, 0, 1],
      ['big-money:posted', -1299, 1, 0],
    ]);
    expect(written.every(r => r.payee_name === 'Fixture Cafe')).toBe(true);
    expect(s.sent).toHaveLength(1);
    const rowByCanonical = Object.fromEntries(
      written.map(r => [r.imported_id?.replace('big-money:', ''), r.id]),
    );
    expect(
      Object.fromEntries(
        s.sent[0].transactions.map(t => [t.canonicalId, t.actualTransactionId]),
      ),
    ).toEqual(rowByCanonical);
    expect(s.sent[0].transactions).toHaveLength(2);
  });

  it('changes nothing and sends nothing when run again', async () => {
    const s = server([['posted', planned('posted')]]);
    await sync(s);
    const before = await rows();
    const messages = await db.all('SELECT * FROM messages_crdt');

    const result = await sync(s);

    expect(result).toMatchObject({ added: 0, updated: 0, removed: 0 });
    expect(await rows()).toEqual(before);
    expect(await db.all('SELECT * FROM messages_crdt')).toEqual(messages);
    expect(s.sent).toHaveLength(1);
  });

  it('recovers from a failed acknowledgement without duplicating rows', async () => {
    const s = server([['posted', planned('posted')]]);
    s.failNextAcknowledgement();

    await expect(sync(s)).rejects.toThrow('network-failure');
    expect(await liveRows()).toHaveLength(1);

    const result = await sync(s);

    expect(result).toMatchObject({ added: 0 });
    const written = await liveRows();
    expect(written).toHaveLength(1);
    expect(s.sent).toEqual([
      {
        transactions: [
          { canonicalId: 'posted', actualTransactionId: written[0].id },
        ],
        removals: [],
      },
    ]);
  });

  it('posts a pending row in place and keeps the category the user chose', async () => {
    const s = server([['tx', planned('tx', { pending: true })]]);
    await sync(s);
    const [pendingRow] = await liveRows();
    await db.updateTransaction({ id: pendingRow.id, category: 'dining' });

    s.change('tx', { pending: false, amount: -1550, date: '2026-11-12' });
    const result = await sync(s);

    expect(result).toMatchObject({ added: 0, updated: 1 });
    const [posted] = await liveRows();
    expect(posted).toMatchObject({
      id: pendingRow.id,
      amount: -1550,
      date: db.toDateRepr('2026-11-12'),
      cleared: 1,
      pending: 0,
      category: 'dining',
    });
  });

  it('deletes a removed row and acknowledges the removal', async () => {
    const s = server([['tx', planned('tx', { pending: true })]]);
    await sync(s);

    s.remove('tx');
    const result = await sync(s);

    expect(result).toMatchObject({ removed: 1 });
    expect(await liveRows()).toEqual([]);
    expect(s.sent.at(-1)).toEqual({ transactions: [], removals: ['tx'] });
    expect(s.plan().deletions).toEqual([
      expect.objectContaining({ canonicalId: 'tx', removalAcknowledged: true }),
    ]);

    // Later syncs neither send it again nor report anything.
    const again = await sync(s);
    expect(again).toMatchObject({ removed: 0, held: [] });
    expect(s.sent).toHaveLength(2);
  });

  it('deletes a row that reaches this budget after its removal was acknowledged', async () => {
    const s = server([['tx', planned('tx', { pending: true })]]);
    s.remove('tx');
    await sync(s);
    expect(s.sent).toEqual([{ transactions: [], removals: ['tx'] }]);

    // Another device wrote the row before the removal and syncs it here late.
    await db.insertTransaction({
      account: 'checking',
      date: '2026-11-10',
      amount: -1299,
      imported_id: 'big-money:tx',
    });
    const result = await sync(s);

    expect(result).toMatchObject({ removed: 1, held: [] });
    expect(await liveRows()).toEqual([]);
    expect(s.sent).toHaveLength(1);
  });

  it.each([
    ['closed', { id: 'closed', name: 'Closed', closed: 1 }],
    ['deleted', { id: 'deleted', name: 'Deleted', tombstone: 1 }],
    ['missing', null],
  ])('holds a new row whose account is %s', async (state, account) => {
    if (account) await db.insertAccount(account);
    const s = server([['tx', planned('tx', { account: state })]]);

    const result = await sync(s);

    expect(result).toMatchObject({
      added: 0,
      held: [{ canonicalId: 'tx', id: null, reason: 'account-unavailable' }],
    });
    expect(await liveRows()).toEqual([]);
    expect(s.sent).toEqual([]);
  });

  it('deletes a removed row that was written but never acknowledged', async () => {
    const s = server([['tx', planned('tx', { pending: true })]]);
    s.failNextAcknowledgement();
    await expect(sync(s)).rejects.toThrow('network-failure');

    s.remove('tx');
    await sync(s);

    expect(await liveRows()).toEqual([]);
    expect(s.sent).toEqual([{ transactions: [], removals: ['tx'] }]);
  });

  it('does not bring back a row the user deleted', async () => {
    const s = server([['tx', planned('tx')]]);
    await sync(s);
    const [written] = await liveRows();
    await db.deleteTransaction({ id: written.id });

    s.change('tx', { amount: -1550 });
    const result = await sync(s);

    expect(result.held).toEqual([
      { canonicalId: 'tx', id: written.id, reason: 'deleted-by-user' },
    ]);
    expect(await liveRows()).toEqual([]);
  });

  it('merges a pending charge into a matching hand-entered row and marks it pending in the same sync, keeping its cleared flag', async () => {
    const handEntered = await db.insertTransaction({
      account: 'checking',
      date: '2026-11-09',
      amount: -1299,
      category: 'dining',
      cleared: true,
    });
    const s = server([['tx', planned('tx', { pending: true })]]);

    const result = await sync(s);

    expect(result).toMatchObject({ added: 0, merged: 1 });
    const written = await liveRows();
    expect(written).toHaveLength(1);
    expect(written[0]).toMatchObject({
      id: handEntered,
      imported_id: 'big-money:tx',
      pending: 1,
      cleared: 1,
      category: 'dining',
    });
    expect(s.sent[0].transactions).toEqual([
      { canonicalId: 'tx', actualTransactionId: handEntered },
    ]);
  });

  // Several bank accounts may feed one budget account: their rows carry
  // different import IDs and never merge into each other.
  it('keeps same-day, same-amount rows from two bank accounts apart in one budget account, in one sync or two', async () => {
    const s = server([['card-a', planned('card-a')]]);
    await sync(s);
    s.add('card-b', planned('card-b'));
    s.add('move-out', planned('move-out', { amount: -5000 }));
    s.add('move-in', planned('move-in', { amount: 5000 }));
    s.add('card-c', planned('card-c'));

    const result = await sync(s);

    expect(result).toMatchObject({ added: 4, merged: 0 });
    const written = await liveRows();
    expect(written.map(r => [r.imported_id, r.account, r.amount])).toEqual([
      ['big-money:card-a', 'checking', -1299],
      ['big-money:card-b', 'checking', -1299],
      ['big-money:card-c', 'checking', -1299],
      ['big-money:move-in', 'checking', 5000],
      ['big-money:move-out', 'checking', -5000],
    ]);
  });

  it('merges a hand-entered row into only one of two matching bank rows', async () => {
    const handEntered = await db.insertTransaction({
      account: 'checking',
      date: '2026-11-10',
      amount: -1299,
    });
    const s = server([
      ['card-a', planned('card-a')],
      ['card-b', planned('card-b')],
    ]);

    const result = await sync(s);

    expect(result).toMatchObject({ added: 1, merged: 1 });
    const written = await liveRows();
    expect(written).toHaveLength(2);
    expect(written.filter(r => r.id === handEntered)).toHaveLength(1);
  });

  it('carries date and status to the children of a split row, never the amount', async () => {
    const s = server([['tx', planned('tx', { pending: true })]]);
    await sync(s);
    const [parent] = await liveRows();
    await db.updateTransaction({ id: parent.id, is_parent: true });
    const children = await Promise.all(
      [-1000, -299].map(amount =>
        db.insertTransaction({
          account: 'checking',
          date: '2026-11-10',
          amount,
          parent_id: parent.id,
          is_child: true,
          cleared: false,
          pending: true,
        }),
      ),
    );

    s.change('tx', { pending: false, date: '2026-11-11' });
    await sync(s);

    const after = await db.all<Row>(
      'SELECT id, amount, date, cleared, pending FROM v_transactions_internal WHERE parent_id = ? ORDER BY amount',
      [parent.id],
    );
    expect(after.map(r => [r.id, r.amount, r.cleared, r.pending])).toEqual([
      [children[0], -1000, 1, 0],
      [children[1], -299, 1, 0],
    ]);
    expect(after.every(r => r.date === db.toDateRepr('2026-11-11'))).toBe(true);
  });

  it('counts a bank row merged into a hand-entered split once', async () => {
    const parent = await db.insertTransaction({
      account: 'checking',
      date: '2026-11-10',
      amount: -2000,
      is_parent: true,
      cleared: false,
    });
    for (const amount of [-1500, -500]) {
      await db.insertTransaction({
        account: 'checking',
        date: '2026-11-10',
        amount,
        parent_id: parent,
        is_child: true,
        cleared: false,
      });
    }
    const s = server([['tx', planned('tx', { amount: -2000 })]]);

    const result = await sync(s);

    expect(result).toMatchObject({ added: 0, merged: 1 });
    expect(s.sent[0].transactions).toEqual([
      { canonicalId: 'tx', actualTransactionId: parent },
    ]);
  });

  it('adds a bank row beside a split instead of merging it into one of the split lines', async () => {
    const parent = await db.insertTransaction({
      account: 'checking',
      date: '2026-11-10',
      amount: -2000,
      is_parent: true,
    });
    const child = await db.insertTransaction({
      account: 'checking',
      date: '2026-11-10',
      amount: -1299,
      parent_id: parent,
      is_child: true,
    });
    const s = server([['tx', planned('tx')]]);

    const result = await sync(s);

    expect(result).toMatchObject({ added: 1, merged: 0, held: [] });
    const [childAfter] = await db.all<Row>(
      'SELECT imported_id FROM v_transactions_internal WHERE id = ?',
      [child],
    );
    expect(childAfter.imported_id).toBeNull();
    const added = (await liveRows()).find(
      r => r.imported_id === 'big-money:tx',
    );
    expect(s.sent[0].transactions).toEqual([
      { canonicalId: 'tx', actualTransactionId: added?.id },
    ]);
  });

  it('sends acknowledgements in batches the server accepts', async () => {
    const s = server(
      ['a', 'b', 'c', 'd'].map((id, i) => [
        id,
        planned(id, { amount: -100 - i }),
      ]),
    );
    s.remove('d');

    await applyLedgerPlan(s.plan(), ack => s.acknowledge(ack), {
      acknowledgementBatch: 2,
    });

    expect(
      s.sent.map(ack => [
        ack.transactions.map(t => t.canonicalId),
        ack.removals,
      ]),
    ).toEqual([
      [['a', 'b'], []],
      [['c'], ['d']],
    ]);
    expect(s.plan().upserts.every(u => u.actualTransactionId)).toBe(true);
  });

  describe('after its bank account is unmapped and mapped to another budget account', () => {
    it('takes the rows already imported back under the bank where they sit, without copies', async () => {
      const s = server([['tx', planned('tx')]]);
      await sync(s);
      const [written] = await liveRows();

      s.remap('savings');
      const result = await sync(s);

      expect(result).toMatchObject({ added: 0 });
      expect(await liveRows()).toEqual([
        expect.objectContaining({ id: written.id, account: 'checking' }),
      ]);
      expect(s.sent.at(-1)).toEqual({
        transactions: [{ canonicalId: 'tx', actualTransactionId: written.id }],
        removals: [],
      });
      // From then on the bank's changes reach that row again.
      s.change('tx', { amount: -1550 });
      await sync(s);
      expect(await liveRows()).toEqual([
        expect.objectContaining({ id: written.id, amount: -1550 }),
      ]);
    });

    it('adds only the transactions not already in the budget to the new account', async () => {
      const s = server([['old', planned('old')]]);
      await sync(s);
      s.remap('savings');
      s.add('new', planned('new', { account: 'savings', amount: -500 }));
      await sync(s);
      expect(
        (await liveRows()).map(row => [row.imported_id, row.account]),
      ).toEqual([
        ['big-money:new', 'savings'],
        ['big-money:old', 'checking'],
      ]);
    });

    it('does not bring back a row the user deleted before mapping again', async () => {
      const s = server([['tx', planned('tx')]]);
      await sync(s);
      const [written] = await liveRows();
      await db.deleteTransaction({ id: written.id });

      s.remap('savings');
      const result = await sync(s);

      expect(result).toMatchObject({ added: 0 });
      expect(result.held).toEqual([
        { canonicalId: 'tx', id: written.id, reason: 'deleted-by-user' },
      ]);
      expect(await liveRows()).toEqual([]);
    });
  });
});

describe('opening rows and the balance check', () => {
  function withOpening(
    s: ReturnType<typeof server>,
    openings: LedgerPlanOpening[],
    balances: LedgerPlanBalance[] = [],
  ): LedgerPlan {
    // Each opening carries the row the server was told about.
    return {
      ...s.plan(),
      openings: openings.map(o => ({
        ...o,
        actualTransactionId:
          o.actualTransactionId ??
          s.openingRows.get(o.financialAccountId) ??
          null,
      })),
      balances,
    };
  }
  function opening(
    amount: number,
    patch: Partial<PlannedTransaction> = {},
  ): LedgerPlanOpening {
    return {
      financialAccountId: 'bank-1',
      actualTransactionId: null,
      transaction: {
        account: 'checking',
        date: '2026-11-01',
        amount,
        imported_id: 'big-money:opening:bank-1',
        imported_payee: 'Starting Balance',
        pending: false,
        ...patch,
      },
    };
  }
  async function openingRow() {
    return db.first<Row & { starting_balance_flag: number }>(
      `SELECT t.*, p.name AS payee_name FROM v_transactions_internal t
         LEFT JOIN payees p ON p.id = t.payee
        WHERE t.imported_id = 'big-money:opening:bank-1'`,
    );
  }

  beforeEach(async () => {
    await db.insertCategoryGroup({
      id: 'income',
      name: 'Income',
      is_income: 1,
    });
    await db.insertCategory({
      id: 'starting',
      name: 'Starting Balances',
      cat_group: 'income',
      is_income: 1,
    });
  });

  it('writes the opening as a Starting Balance row, acknowledges its row, and follows the bank', async () => {
    const s = server([['posted', planned('posted')]]);

    const first = await applyLedgerPlan(withOpening(s, [opening(51299)]), ack =>
      s.acknowledge(ack),
    );

    expect(first.openings).toEqual({ added: 1, updated: 0, held: [] });
    expect(await openingRow()).toMatchObject({
      account: 'checking',
      amount: 51299,
      date: 20261101,
      cleared: 1,
      payee_name: 'Starting Balance',
      category: 'starting',
      starting_balance_flag: 1,
    });
    expect(s.sent.flatMap(a => a.transactions.map(t => t.canonicalId))).toEqual(
      ['posted'],
    );
    // The opening's row is acknowledged on its own list.
    const written = await openingRow();
    expect(s.sent.flatMap(a => a.openings ?? [])).toEqual([
      { financialAccountId: 'bank-1', actualTransactionId: written!.id },
    ]);

    // Older history arrives: the bank's balance is the same, so the opening
    // shrinks by what was imported.
    const second = await applyLedgerPlan(
      withOpening(s, [opening(41299, { date: '2026-10-01' })]),
      ack => s.acknowledge(ack),
    );
    expect(second.openings).toEqual({ added: 0, updated: 1, held: [] });
    expect(await openingRow()).toMatchObject({
      amount: 41299,
      date: 20261001,
    });
    expect(
      (await liveRows()).filter(r => r.imported_id?.includes('opening')),
    ).toHaveLength(1);
  });

  it('leaves the category empty off budget', async () => {
    await db.insertAccount({
      id: 'brokerage-cash',
      name: 'Cash',
      offbudget: 1,
    });
    const s = server([]);
    await applyLedgerPlan(
      withOpening(s, [opening(100, { account: 'brokerage-cash' })]),
      ack => s.acknowledge(ack),
    );
    expect(await openingRow()).toMatchObject({
      account: 'brokerage-cash',
      category: null,
    });
  });

  it('writes no opening into an account with rows of its own, and keeps a deleted one deleted', async () => {
    await db.insertTransaction({
      id: 'mine',
      account: 'checking',
      amount: 2500,
      date: '2026-10-20',
    });
    const s = server([]);
    const own = await applyLedgerPlan(withOpening(s, [opening(100)]), ack =>
      s.acknowledge(ack),
    );
    expect(own.openings).toEqual({
      added: 0,
      updated: 0,
      held: [{ financialAccountId: 'bank-1', id: null, reason: 'own-history' }],
    });
    expect(own.held).toEqual([]);
    expect(await openingRow()).toBeNull();

    await db.deleteTransaction({ id: 'mine' });
    await applyLedgerPlan(withOpening(s, [opening(100)]), ack =>
      s.acknowledge(ack),
    );
    const written = await openingRow();
    await db.deleteTransaction({ id: written!.id });
    const after = await applyLedgerPlan(withOpening(s, [opening(900)]), ack =>
      s.acknowledge(ack),
    );
    expect(after.openings.held).toEqual([
      {
        financialAccountId: 'bank-1',
        id: written!.id,
        reason: 'deleted-by-user',
      },
    ]);
    expect(await liveRows()).toEqual([]);
  });

  it('writes no opening while another device has written rows this budget lacks', async () => {
    const s = server([['posted', planned('posted')]]);
    // The server knows a row another device wrote and this budget has not
    // received; that device may have written the opening as well.
    const plan = withOpening(s, [opening(51299)]);
    plan.upserts[0].actualTransactionId = 'row-on-other-device';

    const result = await applyLedgerPlan(plan, ack => s.acknowledge(ack));

    expect(result.openings).toEqual({
      added: 0,
      updated: 0,
      held: [{ financialAccountId: 'bank-1', id: null, reason: 'missing-row' }],
    });
    expect(await openingRow()).toBeNull();
  });

  it('writes no second opening on a device that has not received the first, for an account with no bank rows', async () => {
    // Another device wrote and acknowledged the opening of a loan with no
    // transactions; this budget has not received it.
    const s = server([]);
    s.openingRows.set('bank-1', 'row-on-other-device');

    const result = await applyLedgerPlan(
      withOpening(s, [opening(-2500000)]),
      ack => s.acknowledge(ack),
    );

    expect(result.openings.held).toEqual([
      {
        financialAccountId: 'bank-1',
        id: 'row-on-other-device',
        reason: 'missing-row',
      },
    ]);
    expect(await openingRow()).toBeNull();
    expect(s.sent).toEqual([]);
  });

  it('keeps the opening where it is after the bank account moves to another budget account, as bank rows do', async () => {
    const s = server([['posted', planned('posted')]]);
    await applyLedgerPlan(withOpening(s, [opening(51299)]), ack =>
      s.acknowledge(ack),
    );
    const before = await openingRow();

    // Unmapped from Checking and mapped to Savings. Like the real server,
    // which deletes the link (and the opening's row ID) on unmap, the stand-in
    // forgets the row, so the plan's opening has none and targets Savings.
    s.remap('savings');
    const plan = withOpening(s, [opening(61299, { account: 'savings' })]);
    expect(plan.openings?.[0].actualTransactionId).toBeNull();
    const sentBefore = s.sent.length;
    const result = await applyLedgerPlan(plan, ack => s.acknowledge(ack));

    expect(result.openings).toEqual({ added: 0, updated: 1, held: [] });
    expect(await openingRow()).toMatchObject({
      id: before!.id,
      account: 'checking',
      amount: 61299,
    });
    expect((await liveRows()).filter(r => r.account === 'savings')).toEqual([]);
    // Found by import ID and acknowledged again for the new mapping.
    expect(s.sent.slice(sentBefore).flatMap(a => a.openings ?? [])).toEqual([
      { financialAccountId: 'bank-1', actualTransactionId: before!.id },
    ]);
  });

  it('reports the bank balance next to the budget balance, pending rows apart', async () => {
    const s = server([
      ['posted', planned('posted')],
      ['pending', planned('pending', { pending: true, amount: -500 })],
    ]);
    const result = await applyLedgerPlan(
      withOpening(
        s,
        [opening(51299)],
        [
          {
            account: 'checking',
            bankBalance: 50000,
            asOf: '2026-11-20T08:00:00Z',
            unavailable: [],
          },
        ],
      ),
      ack => s.acknowledge(ack),
    );
    expect(result.balances).toEqual([
      {
        account: 'checking',
        bankBalance: 50000,
        budgetBalance: 50000,
        pending: -500,
        difference: 0,
        asOf: '2026-11-20T08:00:00Z',
        unavailable: [],
      },
    ]);

    // A row the user deletes shows as a difference.
    const posted = (await liveRows()).find(
      r => r.imported_id === 'big-money:posted',
    );
    await db.deleteTransaction({ id: posted!.id });
    const after = await applyLedgerPlan(
      withOpening(
        s,
        [opening(51299)],
        [
          {
            account: 'checking',
            bankBalance: 50000,
            asOf: '2026-11-20T08:00:00Z',
            unavailable: [],
          },
        ],
      ),
      ack => s.acknowledge(ack),
    );
    expect(after.balances[0]).toMatchObject({
      budgetBalance: 51299,
      difference: 1299,
    });
  });

  it('works with a plan from a server that sends no openings or balances', async () => {
    const s = server([['posted', planned('posted')]]);
    const result = await sync(s);
    expect(result).toMatchObject({
      added: 1,
      openings: { added: 0, updated: 0, held: [] },
      balances: [],
    });
  });
});
