import * as db from '#server/db';
import type {
  LedgerAcknowledgement,
  LedgerPlan,
  PlannedTransaction,
} from '#types/models';

import { applyLedgerPlan } from './coordinator';
import { adoptRows, findOverlaps, summarize } from './history-preview';

// Against a real test budget. W2.3 slice 1, milestone 2
// (plans/w2-3-history.md): what a mapping finds already in the account, and
// adopting the rows the user keeps.

function planned(
  id: string,
  date: string,
  amount: number,
  patch: Partial<PlannedTransaction> = {},
): PlannedTransaction {
  return {
    account: 'checking',
    date,
    amount,
    imported_id: `big-money:${id}`,
    imported_payee: `Bank ${id}`,
    pending: false,
    ...patch,
  };
}

type Seed = {
  date: string;
  amount: number;
  imported_id?: string | null;
  reconciled?: boolean;
  cleared?: boolean;
  notes?: string;
};
async function row(seed: Seed) {
  return db.insertTransaction({
    account: 'checking',
    imported_id: null,
    ...seed,
    payee: 'payee-mine',
    category: 'dining',
  });
}
async function split(seed: Seed) {
  const parent = await row(seed);
  await db.updateTransaction({ id: parent, is_parent: true });
  for (const amount of [seed.amount / 2, seed.amount / 2]) {
    await db.insertTransaction({
      account: 'checking',
      date: seed.date,
      amount,
      parent_id: parent,
      is_child: true,
    });
  }
  return parent;
}
type Stored = {
  id: string;
  imported_id: string | null;
  amount: number;
  date: number;
  cleared: number;
  notes: string | null;
  payee: string | null;
  category: string | null;
  reconciled: number;
  tombstone: number;
};
function stored() {
  return db.all<Stored>(
    `SELECT id, imported_id, amount, date, cleared, notes, payee, category,
            reconciled, tombstone
       FROM v_transactions_internal ORDER BY id`,
  );
}

beforeEach(async () => {
  await global.emptyDatabase()();
  await db.insertAccount({ id: 'checking', name: 'Checking' });
  await db.insertCategoryGroup({ id: 'group', name: 'Group' });
  await db.insertCategory({ id: 'dining', name: 'Dining', cat_group: 'group' });
  await db.insertPayee({ id: 'payee-mine', name: 'My payee' });
});

describe('findOverlaps', () => {
  it('sorts the rows already in the account into merges, adopt, choose and held, and writes nothing', async () => {
    const handEntered = await row({ date: '2026-11-10', amount: -1299 });
    const fromFile = await row({
      date: '2026-11-05',
      amount: -4500,
      imported_id: 'ofx-1',
    });
    const twins = [
      await row({ date: '2026-11-12', amount: -800, imported_id: 'ofx-2' }),
      await row({ date: '2026-11-13', amount: -800, imported_id: 'ofx-3' }),
    ];
    const reconciledFile = await row({
      date: '2026-11-15',
      amount: -2000,
      imported_id: 'ofx-4',
      reconciled: true,
    });
    const splitFile = await split({
      date: '2026-11-18',
      amount: -3000,
      imported_id: 'ofx-5',
    });
    const reconciledByHand = await row({
      date: '2026-11-20',
      amount: -999,
      reconciled: true,
    });
    // A split entered by hand: Actual's import merges into it as it does
    // today (the sync then holds the bank's amount changes as 'split').
    const splitByHand = await split({ date: '2026-11-22', amount: -556 });
    // Another source's row too far away to be the same transaction.
    await row({ date: '2026-10-01', amount: -650, imported_id: 'ofx-6' });
    const before = await stored();

    const overlaps = await findOverlaps('checking', [
      planned('a', '2026-11-11', -1299),
      planned('b', '2026-11-06', -4500),
      planned('c', '2026-11-12', -800),
      planned('d', '2026-11-15', -2000),
      planned('e', '2026-11-18', -3000),
      planned('f', '2026-11-20', -999),
      planned('g', '2026-11-25', -650),
      planned('h', '2026-11-22', -556),
    ]);

    const byId = (a: string, b: string) => a.localeCompare(b);
    expect(
      overlaps
        .map(o => [
          o.transaction.imported_id,
          o.kind,
          o.reason ?? null,
          o.rows.map(r => r.id).sort(byId),
        ])
        .sort((a, b) => byId(String(a[0]), String(b[0]))),
    ).toEqual([
      ['big-money:a', 'merges', null, [handEntered]],
      ['big-money:b', 'adopt', null, [fromFile]],
      ['big-money:c', 'choose', null, [...twins].sort(byId)],
      ['big-money:d', 'held', 'reconciled', [reconciledFile]],
      ['big-money:e', 'held', 'split', [splitFile]],
      ['big-money:f', 'held', 'reconciled', [reconciledByHand]],
      ['big-money:h', 'merges', null, [splitByHand]],
    ]);
    expect(overlaps.find(o => o.kind === 'merges')?.rows[0]).toEqual({
      id: handEntered,
      date: '2026-11-10',
      amount: -1299,
      payee: 'My payee',
      importedId: null,
    });
    expect(overlaps.find(o => o.kind === 'adopt')?.rows[0]).toEqual({
      id: fromFile,
      date: '2026-11-05',
      amount: -4500,
      payee: 'My payee',
      importedId: 'ofx-1',
    });
    expect(await stored()).toEqual(before);
  });

  it('asks the user when two planned rows fit one row', async () => {
    const only = await row({
      date: '2026-11-10',
      amount: -800,
      imported_id: 'ofx-1',
    });
    const overlaps = await findOverlaps('checking', [
      planned('a', '2026-11-09', -800),
      planned('b', '2026-11-11', -800),
    ]);
    expect(overlaps.map(o => [o.kind, o.rows.map(r => r.id)])).toEqual([
      ['choose', [only]],
      ['choose', [only]],
    ]);
  });

  it('lists nothing for a new account or a row already in the budget under its own ID', async () => {
    await row({
      date: '2026-11-10',
      amount: -800,
      imported_id: 'big-money:a',
    });
    expect(
      await findOverlaps('checking', [planned('a', '2026-11-10', -800)]),
    ).toEqual([]);
    expect(
      await findOverlaps(null, [planned('a', '2026-11-10', -800)]),
    ).toEqual([]);
  });
});

describe('summarize', () => {
  it('totals the planned rows by month, with the pending ones and the opening', () => {
    const transaction = (date: string, amount: number, pending = false) => ({
      canonicalId: date,
      actualTransactionId: null,
      transaction: planned(date, date, amount, { pending }),
    });
    expect(
      summarize({
        upserts: [
          transaction('2026-11-03', -120000),
          transaction('2026-10-20', 200000),
          transaction('2026-11-20', -450, true),
          transaction('2026-10-02', -500),
        ],
        openings: [
          {
            financialAccountId: 'fa',
            actualTransactionId: null,
            transaction: planned('opening', '2026-10-02', 70950),
          },
        ],
        deletions: [],
        transfers: [],
        walletRows: [],
        revision: 'r',
      }),
    ).toEqual({
      rows: 4,
      pending: 1,
      months: [
        { month: '2026-10', rows: 2, inflow: 200000, outflow: -500 },
        { month: '2026-11', rows: 2, inflow: 0, outflow: -120450 },
      ],
      opening: 70950,
    });
  });
});

describe('adoptRows', () => {
  // A plan holding one bank row, as the server returns it after mapping.
  function planWith(transaction: PlannedTransaction): LedgerPlan {
    return {
      upserts: [{ canonicalId: 'b', actualTransactionId: null, transaction }],
      deletions: [],
      excluded: [],
    };
  }
  const acknowledged: LedgerAcknowledgement[] = [];
  async function sync(transaction: PlannedTransaction) {
    return applyLedgerPlan(planWith(transaction), async ack => {
      acknowledged.push(ack);
    });
  }

  it("keeps the user's payee, category, notes and cleared flag, and the sync follows only the bank's amount and date until reconciled", async () => {
    const id = await row({
      date: '2026-11-05',
      amount: -4500,
      imported_id: 'ofx-1',
      cleared: false,
      notes: 'my note',
    });
    const result = await adoptRows('checking', [
      { importedId: 'big-money:b', rowId: id, amount: -4500 },
    ]);
    expect(result).toEqual({ adopted: ['big-money:b'], skipped: [] });

    const mine = {
      payee: 'payee-mine',
      category: 'dining',
      notes: 'my note',
      cleared: 0,
    };
    // The first sync finds the row by its new import ID: no second row.
    const first = await sync(planned('b', '2026-11-06', -4550));
    expect(first).toMatchObject({ added: 0 });
    let rows = (await stored()).filter(r => !r.tombstone);
    expect(rows).toEqual([
      expect.objectContaining({
        id,
        imported_id: 'big-money:b',
        amount: -4550,
        date: 20261106,
        ...mine,
      }),
    ]);

    // Reconciled: the bank's next change is held, the row untouched.
    await db.updateTransaction({ id, reconciled: true });
    await sync(planned('b', '2026-11-07', -4600));
    rows = (await stored()).filter(r => !r.tombstone);
    expect(rows).toEqual([
      expect.objectContaining({
        id,
        amount: -4550,
        date: 20261106,
        reconciled: 1,
        ...mine,
      }),
    ]);
  });

  it('skips a row that changed since the preview, a split or reconciled row, and an ID already in the budget', async () => {
    const edited = await row({
      date: '2026-11-05',
      amount: -4700,
      imported_id: 'ofx-1',
    });
    const reconciled = await row({
      date: '2026-11-05',
      amount: -2000,
      reconciled: true,
    });
    const splitRow = await split({ date: '2026-11-05', amount: -3000 });
    const deleted = await row({ date: '2026-11-05', amount: -100 });
    await db.deleteTransaction({ id: deleted });
    const elsewhere = await row({ date: '2026-11-05', amount: -200 });
    await db.insertAccount({ id: 'savings', name: 'Savings' });
    await db.updateTransaction({ id: elsewhere, account: 'savings' });
    const bigMoney = await row({
      date: '2026-11-05',
      amount: -300,
      imported_id: 'big-money:other',
    });
    await row({ date: '2026-11-05', amount: -400, imported_id: 'big-money:z' });
    const free = await row({ date: '2026-11-05', amount: -400 });
    const before = await stored();

    const result = await adoptRows('checking', [
      { importedId: 'big-money:a', rowId: edited, amount: -4500 },
      { importedId: 'big-money:b', rowId: reconciled, amount: -2000 },
      { importedId: 'big-money:c', rowId: splitRow, amount: -3000 },
      { importedId: 'big-money:d', rowId: deleted, amount: -100 },
      { importedId: 'big-money:e', rowId: elsewhere, amount: -200 },
      { importedId: 'big-money:f', rowId: bigMoney, amount: -300 },
      { importedId: 'big-money:z', rowId: free, amount: -400 },
      { importedId: 'ofx-9', rowId: free, amount: -400 },
    ]);

    expect(result).toEqual({
      adopted: [],
      skipped: [
        'big-money:a',
        'big-money:b',
        'big-money:c',
        'big-money:d',
        'big-money:e',
        'big-money:f',
        'big-money:z',
        'ofx-9',
      ],
    });
    expect(await stored()).toEqual(before);
  });
});
