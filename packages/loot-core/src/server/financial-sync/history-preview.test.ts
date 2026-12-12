import * as db from '#server/db';
import type {
  LedgerAcknowledgement,
  LedgerPlan,
  PlannedTransaction,
} from '#types/models';

import { applyLedgerPlan } from './coordinator';
import {
  adoptRows,
  describeHistory,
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
      pending: false,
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
      pending: false,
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
  it('totals the rows by month, with the pending ones and the opening', () => {
    expect(
      summarize(
        [
          planned('a', '2026-11-03', -120000),
          planned('b', '2026-10-20', 200000),
          planned('c', '2026-11-20', -450, { pending: true }),
          planned('d', '2026-10-02', -500),
        ],
        70950,
      ),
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

describe('describeHistory', () => {
  function previewOf(
    upserts: Array<[string, string, number, string | null, boolean?]>,
    opening: [number, string | null] | null,
  ) {
    return {
      upserts: upserts.map(
        ([id, date, amount, actualTransactionId, pending = false]) => ({
          canonicalId: id,
          actualTransactionId,
          transaction: planned(id, date, amount, { pending }),
        }),
      ),
      openings:
        opening === null
          ? []
          : [
              {
                financialAccountId: 'fa',
                actualTransactionId: opening[1],
                transaction: planned('opening:fa', '2026-10-01', opening[0]),
              },
            ],
      deletions: [],
      transfers: [],
      walletRows: [],
      revision: 'r',
    };
  }

  it("counts the account's own rows outside the overlaps, and the bank's balance and the account's", async () => {
    // Merges with the bank's b; c is new; the old row is the user's own.
    const hand = await row({ date: '2026-11-05', amount: -4500 });
    await row({ date: '2026-08-01', amount: 20000, notes: 'Starting Balance' });
    const pendingMine = await row({
      date: '2026-11-11',
      amount: -300,
      imported_id: 'ofx-pending',
    });
    await db.updateTransaction({ id: pendingMine, pending: true });
    const described = await describeHistory(
      'checking',
      previewOf(
        [
          ['b', '2026-11-05', -4500, null],
          ['c', '2026-11-10', -1000, null],
          ['p', '2026-11-12', -700, null, true],
        ],
        [100000, null],
      ),
    );
    expect(described.overlaps.map(o => [o.kind, o.rows[0].id])).toEqual([
      ['merges', hand],
    ]);
    expect(described.ownRowsOutside).toBe(2);
    expect(described.summary).toMatchObject({
      rows: 3,
      pending: 1,
      opening: 100000,
    });
    expect(described.balances).toEqual({
      // The opening is the bank's balance less the posted rows from the
      // start date; a pending row is not in the bank's balance.
      bank: 100000 - 4500 - 1000,
      // Posted only on every side, as the balance check compares them.
      account: 20000 - 4500,
      adds: -4500 - 1000,
      follows: 0,
      amountsChanged: 0,
      pending: -300 - 700,
    });
    expect(described.openingWaits).toBe(false);
    expect(described.already).toEqual([]);
    expect(described.alsoHere).toEqual([]);
  });

  it('on a move, counts only the rows it adds, says where the others stay, and lists the rows here whose bank copy is there', async () => {
    await db.insertAccount({ id: 'old', name: 'Old savings' });
    const inOld = async (id: string, date: string, amount: number) => {
      const added = await row({ date, amount, imported_id: `big-money:${id}` });
      await db.updateTransaction({ id: added, account: 'old' });
      return added;
    };
    const b1 = await inOld('b1', '2026-10-20', 50000);
    await inOld('b2', '2026-11-17', 50000);
    const opening = await inOld('opening:fa', '2026-10-01', 399875);
    // The user's own note of the first transfer, in the new account.
    const mine = await row({
      date: '2026-10-21',
      amount: 50000,
      imported_id: 'ofx-1',
    });
    const described = await describeHistory(
      'checking',
      previewOf(
        [
          ['b1', '2026-10-20', 50000, b1],
          ['b2', '2026-11-17', 50000, null],
          ['b3', '2026-12-09', 125, null],
        ],
        [399875, opening],
      ),
    );
    expect(described.summary).toMatchObject({ rows: 1, opening: null });
    expect(described.already).toEqual([
      { account: 'old', name: 'Old savings', rows: 2 },
    ]);
    expect(
      described.alsoHere.map(h => [
        h.transaction.imported_id,
        h.name,
        h.rows.map(r => r.id),
      ]),
    ).toEqual([['big-money:b1', 'Old savings', [mine]]]);
    expect(described.overlaps).toEqual([]);
    expect(described.ownRowsOutside).toBe(1);
    expect(described.balances).toEqual({
      bank: 399875 + 50000 + 50000 + 125,
      account: 50000,
      adds: 125,
      follows: 0,
      amountsChanged: 0,
      pending: 0,
    });
  });

  it('keeps the opening when it is already in this account, and drops one the user deleted', async () => {
    const here = await row({
      date: '2026-10-01',
      amount: 1000,
      imported_id: 'big-money:opening:fa',
    });
    const kept = await describeHistory(
      'checking',
      previewOf([['b', '2026-11-05', -10, null]], [2000, here]),
    );
    expect(kept.summary.opening).toBe(2000);
    expect(kept.already).toEqual([]);
    await db.deleteTransaction({ id: here });
    // A bank row the user deleted is neither added nor said to stay.
    const gone = await row({
      date: '2026-11-05',
      amount: -10,
      imported_id: 'big-money:b',
    });
    await db.deleteTransaction({ id: gone });
    const deleted = await describeHistory(
      'checking',
      previewOf([['b', '2026-11-05', -10, null]], [2000, here]),
    );
    expect(deleted.summary).toMatchObject({ rows: 0, opening: null });
    expect(deleted.already).toEqual([]);
  });

  it('describes a new account as empty', async () => {
    const described = await describeHistory(
      null,
      previewOf([['b', '2026-11-05', -10, null]], [2000, null]),
    );
    expect(described).toMatchObject({
      ownRowsOutside: 0,
      already: [],
      alsoHere: [],
      balances: {
        bank: 1990,
        account: 0,
        adds: -10,
        follows: 0,
        amountsChanged: 0,
        pending: 0,
      },
      summary: { rows: 1, opening: 2000 },
      openingWaits: false,
      openingHere: false,
      openingHeld: false,
    });
  });

  it('says the opening waits when another device wrote rows or the opening this one has not synced', async () => {
    const unsyncedRow = await describeHistory(
      'checking',
      previewOf(
        [['b', '2026-11-05', -10, 'row-on-another-device']],
        [2000, null],
      ),
    );
    expect(unsyncedRow.openingWaits).toBe(true);
    const unsyncedOpening = await describeHistory(
      'checking',
      previewOf([['b', '2026-11-05', -10, null]], [2000, 'opening-elsewhere']),
    );
    expect(unsyncedOpening.openingWaits).toBe(true);
    // The row the server was told about is not here, though a copy holds
    // its import ID: the sync still holds the opening (missing-row).
    await row({ date: '2026-11-05', amount: -10, imported_id: 'big-money:b' });
    const copyHere = await describeHistory(
      'checking',
      previewOf(
        [['b', '2026-11-05', -10, 'row-on-another-device']],
        [2000, null],
      ),
    );
    expect(copyHere.openingWaits).toBe(true);
  });

  it('never states an opening of zero, which the sync does not write', async () => {
    const described = await describeHistory(
      'checking',
      previewOf([['b', '2026-11-05', -2000, null]], [0, null]),
    );
    expect(described.summary.opening).toBeNull();
  });

  it("moves rows already linked here to the side the bank's status leaves them on", async () => {
    // A pending charge that has cleared, and a posted row the bank now
    // reports as pending again.
    const cleared = await row({
      date: '2026-11-05',
      amount: -900,
      imported_id: 'big-money:c',
    });
    await db.updateTransaction({ id: cleared, pending: true });
    const reopened = await row({
      date: '2026-11-06',
      amount: -400,
      imported_id: 'big-money:o',
    });
    const described = await describeHistory('checking', {
      ...previewOf([], null),
      upserts: [
        {
          canonicalId: 'c',
          actualTransactionId: cleared,
          transaction: planned('c', '2026-11-05', -1000),
        },
        {
          canonicalId: 'o',
          actualTransactionId: reopened,
          transaction: planned('o', '2026-11-06', -400, { pending: true }),
        },
      ],
    });
    expect(described.balances).toMatchObject({
      // Posted now: the reopened row. After: the cleared charge.
      account: -400,
      follows: -1000 + 400,
      // Pending now: the uncleared charge. After: the reopened row.
      pending: -900 + 900 - 400,
    });
  });

  it("counts what rows already linked here, and the opening, change when they follow the bank's amounts", async () => {
    // The user changed the amount; the sync brings it back to the bank's.
    const linked = await row({
      date: '2026-11-05',
      amount: -900,
      imported_id: 'big-money:b',
    });
    const reconciled = await row({
      date: '2026-11-06',
      amount: -500,
      imported_id: 'big-money:r',
      reconciled: true,
    });
    const opening = await row({
      date: '2026-10-01',
      amount: 1000,
      imported_id: 'big-money:opening:fa',
    });
    const described = await describeHistory(
      'checking',
      previewOf(
        [
          ['b', '2026-11-05', -1000, linked],
          ['r', '2026-11-06', -700, reconciled],
        ],
        [3000, opening],
      ),
    );
    // A reconciled row keeps its amount.
    expect(described.balances.follows).toBe(-1000 + 900 + (3000 - 1000));
    // The line on screen counts linked transactions only, not the opening.
    expect(described.balances.amountsChanged).toBe(1);
    expect(described).toMatchObject({ openingHere: true, openingHeld: false });
    expect(described.already).toEqual([
      { account: 'checking', name: 'Checking', rows: 2 },
    ]);
  });

  it('counts each changed amount, so changes up and down do not cancel out', async () => {
    const up = await row({
      date: '2026-11-05',
      amount: -995,
      imported_id: 'big-money:u',
    });
    const down = await row({
      date: '2026-11-06',
      amount: -1005,
      imported_id: 'big-money:d',
    });
    const described = await describeHistory(
      'checking',
      previewOf(
        [
          ['u', '2026-11-05', -1000, up],
          ['d', '2026-11-06', -1000, down],
        ],
        null,
      ),
    );
    expect(described.balances).toMatchObject({ follows: 0, amountsChanged: 2 });
  });

  it('leaves a row alone when its acknowledged row is missing and a copy holds its import ID (`mapping-conflict`)', async () => {
    await row({ date: '2026-11-05', amount: -900, imported_id: 'big-money:b' });
    const described = await describeHistory(
      'checking',
      previewOf([['b', '2026-11-05', -1000, 'row-on-another-device']], null),
    );
    expect(described.balances).toMatchObject({ follows: 0, amountsChanged: 0 });
  });

  it.each([
    ['reconciled (`locked`)', { reconciled: true }],
    ['a split whose amount changes (`split`)', 'split'],
  ] as const)(
    'says an opening here that the sync holds keeps its amount when it is %s',
    async (_case, kind) => {
      const seed = {
        date: '2026-10-01',
        amount: 1000,
        imported_id: 'big-money:opening:fa',
      };
      const opening =
        kind === 'split' ? await split(seed) : await row({ ...seed, ...kind });
      const described = await describeHistory(
        'checking',
        previewOf([], [3000, opening]),
      );
      expect(described).toMatchObject({ openingHere: true, openingHeld: true });
      // The row stays at its amount.
      expect(described.summary.opening).toBe(1000);
      expect(described.balances.follows).toBe(0);
    },
  );

  it('holds a reconciled opening whose only change is its date', async () => {
    const opening = await row({
      date: '2026-09-01',
      amount: 3000,
      imported_id: 'big-money:opening:fa',
      reconciled: true,
    });
    const described = await describeHistory(
      'checking',
      previewOf([], [3000, opening]),
    );
    expect(described).toMatchObject({ openingHere: true, openingHeld: true });
  });

  it('says a reconciled opening the bank has not changed is here and not held', async () => {
    const opening = await row({
      date: '2026-10-01',
      amount: 3000,
      imported_id: 'big-money:opening:fa',
      reconciled: true,
    });
    const described = await describeHistory(
      'checking',
      previewOf([], [3000, opening]),
    );
    expect(described).toMatchObject({ openingHere: true, openingHeld: false });
    expect(described.summary.opening).toBe(3000);
  });

  it('says the opening waits when its acknowledged row is missing and only a deleted copy is here (`missing-row`)', async () => {
    const copy = await row({
      date: '2026-10-01',
      amount: 1000,
      imported_id: 'big-money:opening:fa',
    });
    await db.deleteTransaction({ id: copy });
    const described = await describeHistory(
      'checking',
      previewOf([], [3000, 'opening-elsewhere']),
    );
    expect(described.openingWaits).toBe(true);
    expect(described.summary.opening).toBe(3000);
  });

  it('leaves a split parent at its amount, as the sync holds it (`split`)', async () => {
    const parent = await split({
      date: '2026-11-05',
      amount: -900,
      imported_id: 'big-money:s',
    });
    const described = await describeHistory(
      'checking',
      previewOf([['s', '2026-11-05', -1000, parent]], null),
    );
    expect(described.balances).toMatchObject({ follows: 0, amountsChanged: 0 });
  });

  it('counts a status change as a move between sides, not a change of amount', async () => {
    const charge = await row({
      date: '2026-11-05',
      amount: -1200,
      imported_id: 'big-money:p',
    });
    await db.updateTransaction({ id: charge, pending: true });
    const described = await describeHistory(
      'checking',
      previewOf([['p', '2026-11-05', -1200, charge]], null),
    );
    expect(described.balances).toMatchObject({
      follows: -1200,
      pending: 0,
      amountsChanged: 0,
    });
  });

  it('says the opening waits when its acknowledged row is not here but a copy is (`duplicate-rows`)', async () => {
    await row({
      date: '2026-10-01',
      amount: 1000,
      imported_id: 'big-money:opening:fa',
    });
    const described = await describeHistory(
      'checking',
      previewOf([], [3000, 'opening-elsewhere']),
    );
    expect(described.openingWaits).toBe(true);
    expect(described.openingHere).toBe(false);
    expect(described.balances.follows).toBe(0);
  });
});

describe('the opening after a merge', () => {
  it('is written at the sync that merges a hand-entered row', async () => {
    await row({ date: '2026-11-05', amount: -4500 });
    const plan: LedgerPlan = {
      upserts: [
        {
          canonicalId: 'b',
          actualTransactionId: null,
          transaction: planned('b', '2026-11-05', -4500),
        },
      ],
      deletions: [],
      excluded: [],
      openings: [
        {
          financialAccountId: 'fa',
          actualTransactionId: null,
          transaction: planned('opening:fa', '2026-10-01', 100000),
        },
      ],
    };
    const openingRows = () =>
      db.all<{ amount: number }>(
        `SELECT amount FROM v_transactions_internal
          WHERE imported_id = 'big-money:opening:fa' AND tombstone = 0`,
      );
    const result = await applyLedgerPlan(plan, async () => undefined);
    // The import merged the hand row, which now carries the bank's import
    // ID: nothing of the user's own is left, so the opening is written now.
    expect(
      (await stored()).filter(r => !r.tombstone).map(r => r.imported_id),
    ).toEqual(expect.arrayContaining(['big-money:b']));
    expect(await openingRows()).toEqual([{ amount: 100000 }]);
    expect(result.openings).toMatchObject({ added: 1, held: [] });
  });
});

describe("the opening with a merge and a row of the user's own", () => {
  it('is held while a hand-entered row stays, though another merged in the same run', async () => {
    await row({ date: '2026-11-05', amount: -4500 });
    // Nothing of the bank's matches it: it stays the user's.
    await row({ date: '2026-11-20', amount: -777 });
    const result = await applyLedgerPlan(
      {
        upserts: [
          {
            canonicalId: 'b',
            actualTransactionId: null,
            transaction: planned('b', '2026-11-05', -4500),
          },
        ],
        deletions: [],
        excluded: [],
        openings: [
          {
            financialAccountId: 'fa',
            actualTransactionId: null,
            transaction: planned('opening:fa', '2026-10-01', 100000),
          },
        ],
      },
      async () => undefined,
    );
    expect(
      (await stored())
        .filter(r => !r.tombstone)
        .map(r => r.imported_id)
        .sort(),
    ).toEqual(['big-money:b', null]);
    expect(result.openings).toMatchObject({
      added: 0,
      held: [{ financialAccountId: 'fa', reason: 'own-history' }],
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
