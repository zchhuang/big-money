import * as db from '#server/db';
import type {
  LedgerAcknowledgement,
  LedgerPlan,
  PlannedTransaction,
} from '#types/models';

import { applyLedgerPlan } from './coordinator';
import {
  adoptRows,
  findOverlaps,
  plannedAdds,
  summarize,
} from './history-preview';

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
          o.reasons ?? null,
          o.rows.map(r => r.id).sort(byId),
        ])
        .sort((a, b) => byId(String(a[0]), String(b[0]))),
    ).toEqual([
      ['big-money:a', 'merges', null, [handEntered]],
      ['big-money:b', 'adopt', null, [fromFile]],
      ['big-money:c', 'choose', null, [...twins].sort(byId)],
      ['big-money:d', 'held', ['reconciled'], [reconciledFile]],
      ['big-money:e', 'held', ['split'], [splitFile]],
      ['big-money:f', 'held', ['reconciled'], [reconciledByHand]],
      ['big-money:h', 'merges', null, [splitByHand]],
    ]);
    expect(overlaps.find(o => o.kind === 'merges')?.rows[0]).toEqual({
      id: handEntered,
      date: '2026-11-10',
      amount: -1299,
      payee: 'My payee',
      importedId: null,
      split: false,
    });
    // A split entered by hand merges too; the screen says so.
    expect(
      overlaps.find(o => o.transaction.imported_id === 'big-money:h')?.rows[0]
        .split,
    ).toBe(true);
    expect(overlaps.find(o => o.kind === 'adopt')?.rows[0]).toEqual({
      id: fromFile,
      date: '2026-11-05',
      amount: -4500,
      payee: 'My payee',
      importedId: 'ofx-1',
      split: false,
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

  it.each([
    ['a sync source', 'account_sync_source', 'simpleFin'],
    ['only a linked bank account', 'account_id', 'bank-account-1'],
  ])(
    "holds every overlap in an account on Actual's own bank sync (%s), which would add copies",
    async (_case, column, value) => {
      db.runQuery(`UPDATE accounts SET ${column} = ? WHERE id = ?`, [
        value,
        'checking',
      ]);
      const reconciled = await row({
        date: '2026-11-20',
        amount: -999,
        imported_id: 'simplefin-2',
        reconciled: true,
      });
      const fromBank = await row({
        date: '2026-11-05',
        amount: -4500,
        imported_id: 'simplefin-1',
      });
      const handEntered = await row({ date: '2026-11-10', amount: -1299 });
      const overlaps = await findOverlaps('checking', [
        planned('b', '2026-11-06', -4500),
        planned('a', '2026-11-11', -1299),
        planned('f', '2026-11-20', -999),
      ]);
      expect(overlaps.map(o => [o.kind, o.reasons, o.rows[0].id])).toEqual([
        ['held', ['actual-bank-sync'], handEntered],
        ['held', ['actual-bank-sync'], fromBank],
        // Every reason, the most restrictive first.
        ['held', ['actual-bank-sync', 'reconciled'], reconciled],
      ]);
    },
  );

  it('holds a row that is one side of a transfer', async () => {
    await db.insertAccount({ id: 'savings', name: 'Savings' });
    const out = await row({
      date: '2026-11-05',
      amount: -4500,
      imported_id: 'ofx-1',
    });
    const into = await db.insertTransaction({
      account: 'savings',
      date: '2026-11-05',
      amount: 4500,
      transfer_id: out,
    });
    await db.updateTransaction({ id: out, transfer_id: into });
    const overlaps = await findOverlaps('checking', [
      planned('b', '2026-11-06', -4500),
    ]);
    expect(overlaps.map(o => [o.kind, o.reasons, o.rows[0].id])).toEqual([
      ['held', ['transfer'], out],
    ]);
  });

  it('lists every reason a row is held, the most restrictive first', async () => {
    await db.insertAccount({ id: 'savings', name: 'Savings' });
    const out = await row({
      date: '2026-11-05',
      amount: -4500,
      imported_id: 'ofx-1',
      reconciled: true,
    });
    const into = await db.insertTransaction({
      account: 'savings',
      date: '2026-11-05',
      amount: 4500,
      transfer_id: out,
    });
    await db.updateTransaction({ id: out, transfer_id: into });
    const splitRow = await split({
      date: '2026-11-07',
      amount: -4500,
      imported_id: 'ofx-2',
    });
    const overlaps = await findOverlaps('checking', [
      planned('b', '2026-11-06', -4500),
    ]);
    expect(
      overlaps.map(o => [o.kind, o.reasons, o.rows.map(r => r.id).sort()]),
    ).toEqual([
      ['held', ['reconciled', 'transfer', 'split'], [out, splitRow].sort()],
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

describe('plannedAdds', () => {
  it('keeps only the rows the sync would add: none the budget already has, has deleted, or another device wrote', async () => {
    await db.insertAccount({ id: 'savings', name: 'Savings' });
    // Moved by the user to another account: the sync updates it there.
    const moved = await row({
      date: '2026-11-05',
      amount: -100,
      imported_id: 'big-money:moved',
    });
    await db.updateTransaction({ id: moved, account: 'savings' });
    const deleted = await row({
      date: '2026-11-05',
      amount: -200,
      imported_id: 'big-money:deleted',
    });
    await db.deleteTransaction({ id: deleted });
    const upsert = (id: string, actualTransactionId: string | null = null) => ({
      canonicalId: id,
      actualTransactionId,
      transaction: planned(id, '2026-11-05', -300),
    });
    expect(
      (
        await plannedAdds([
          upsert('new'),
          upsert('moved'),
          upsert('deleted'),
          upsert('elsewhere', 'row-on-another-device'),
        ])
      ).map(t => t.imported_id),
    ).toEqual(['big-money:new']);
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
  const plannedB = planned('b', '2026-11-06', -4500);
  const base = { date: '2026-11-05', amount: -4500, imported_id: 'ofx-1' };

  it("keeps the user's payee, category, notes and cleared flag, and the sync follows only the bank's amount and date until reconciled", async () => {
    const id = await row({ ...base, cleared: false, notes: 'my note' });
    const result = await adoptRows(
      'checking',
      [{ importedId: 'big-money:b', rowId: id }],
      [plannedB],
    );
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

  // Each alone, on a row that would be adopted but for the one difference.
  const refused: Array<
    [string, () => Promise<{ rowId: string; importedId?: string }>]
  > = [
    [
      "an amount that is not the bank row's",
      async () => ({ rowId: await row({ ...base, amount: -4700 }) }),
    ],
    [
      'a date outside the match window',
      async () => ({ rowId: await row({ ...base, date: '2026-10-20' }) }),
    ],
    [
      'a reconciled row',
      async () => ({ rowId: await row({ ...base, reconciled: true }) }),
    ],
    ['a split row', async () => ({ rowId: await split(base) })],
    [
      'a deleted row',
      async () => {
        const id = await row(base);
        await db.deleteTransaction({ id });
        return { rowId: id };
      },
    ],
    [
      'a row in another account',
      async () => {
        const id = await row(base);
        await db.insertAccount({ id: 'savings', name: 'Savings' });
        await db.updateTransaction({ id, account: 'savings' });
        return { rowId: id };
      },
    ],
    [
      'a row Big Money already wrote',
      async () => ({
        rowId: await row({ ...base, imported_id: 'big-money:other' }),
      }),
    ],
    [
      'one side of a transfer',
      async () => {
        const id = await row(base);
        await db.insertAccount({ id: 'savings', name: 'Savings' });
        const into = await db.insertTransaction({
          account: 'savings',
          date: base.date,
          amount: 4500,
          transfer_id: id,
        });
        await db.updateTransaction({ id, transfer_id: into });
        return { rowId: id };
      },
    ],
    [
      'an import ID a live row already holds',
      async () => {
        await row({
          date: '2026-11-01',
          amount: -1,
          imported_id: 'big-money:b',
        });
        return { rowId: await row(base) };
      },
    ],
    [
      'an import ID the plan does not hold for this account',
      async () => ({
        rowId: await row(base),
        importedId: 'big-money:not-planned',
      }),
    ],
    [
      "an account on Actual's own bank sync",
      async () => {
        db.runQuery(
          "UPDATE accounts SET account_sync_source = 'simpleFin' WHERE id = ?",
          ['checking'],
        );
        return { rowId: await row(base) };
      },
    ],
  ];
  it.each(refused)('adopts nothing for %s', async (_case, setup) => {
    const { rowId, importedId = 'big-money:b' } = await setup();
    const before = await stored();
    expect(
      await adoptRows('checking', [{ importedId, rowId }], [plannedB]),
    ).toEqual({ adopted: [], skipped: [importedId] });
    expect(await stored()).toEqual(before);
  });

  it('adopts all of the chosen rows or none', async () => {
    const good = await row(base);
    const changed = await row({ ...base, amount: -4700 });
    const before = await stored();
    expect(
      await adoptRows(
        'checking',
        [
          { importedId: 'big-money:b', rowId: good },
          { importedId: 'big-money:c', rowId: changed },
        ],
        [plannedB, planned('c', '2026-11-06', -4800)],
      ),
    ).toEqual({ adopted: [], skipped: ['big-money:c'] });
    expect(await stored()).toEqual(before);
  });
});
