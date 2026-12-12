import * as db from '#server/db';
import type { HeldRow, LedgerPlan, PlannedTransaction } from '#types/models';

import { applyLedgerPlan } from './coordinator';
import { readHeld } from './held';

// Against a real test budget. W2.3 slice 2, milestone 1
// (plans/w2-3-held.md): the bank transactions the sync holds back, worked
// out without writing anything.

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
  account?: string;
};
function row(seed: Seed) {
  return db.insertTransaction({
    account: 'checking',
    imported_id: null,
    ...seed,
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
function stored() {
  return db.all(
    `SELECT id, account, imported_id, amount, date, reconciled, tombstone
       FROM v_transactions_internal ORDER BY id`,
  );
}

beforeEach(async () => {
  await global.emptyDatabase()();
  await db.insertAccount({ id: 'checking', name: 'Checking' });
  await db.insertAccount({ id: 'old', name: 'Old', closed: 1 });
  await db.insertAccount({ id: 'savings', name: 'Savings' });
});

/** One budget with a bank transaction held for each reason, and others. */
async function heldBudget() {
  const reconciled = await row({
    date: '2026-11-03',
    amount: -900,
    imported_id: 'big-money:l',
    reconciled: true,
    // The user moved it: the list names the account it is in.
    account: 'savings',
  });
  const splitRow = await split({
    date: '2026-11-04',
    amount: -2000,
    imported_id: 'big-money:s',
  });
  const twinA = await row({
    date: '2026-11-05',
    amount: -300,
    imported_id: 'big-money:d',
  });
  const twinB = await row({
    date: '2026-11-05',
    amount: -300,
    imported_id: 'big-money:d',
  });
  // A deleted copy of the row another device wrote: the sync calls it a
  // conflict, and the list shows no row for it.
  const gone = await row({
    date: '2026-11-05',
    amount: -100,
    imported_id: 'big-money:m',
  });
  await db.deleteTransaction({ id: gone });
  const copy = await row({
    date: '2026-11-06',
    amount: -400,
    imported_id: 'big-money:c',
  });
  const inClosed = await row({
    date: '2026-11-07',
    amount: -500,
    imported_id: 'big-money:a',
    account: 'old',
  });
  const removed = await row({
    date: '2026-11-08',
    amount: -600,
    imported_id: 'big-money:r',
    reconciled: true,
  });
  const deleted = await row({
    date: '2026-11-09',
    amount: -700,
    imported_id: 'big-money:x',
  });
  await db.deleteTransaction({ id: deleted });
  const unchanged = await row({
    date: '2026-11-10',
    amount: -800,
    imported_id: 'big-money:ok',
  });
  const opening = await row({
    date: '2026-10-01',
    amount: 1000,
    imported_id: 'big-money:opening:fa',
    reconciled: true,
  });
  const upsert = (
    id: string,
    transaction: PlannedTransaction,
    actualTransactionId: string | null = null,
  ) => ({ canonicalId: id, actualTransactionId, transaction });
  const plan: LedgerPlan = {
    upserts: [
      upsert('l', planned('l', '2026-11-03', -1000), reconciled),
      upsert('s', planned('s', '2026-11-04', -2500), splitRow),
      upsert('m', planned('m', '2026-11-05', -100), 'row-elsewhere'),
      upsert('mm', planned('mm', '2026-11-05', -150), 'row-elsewhere-too'),
      upsert('d', planned('d', '2026-11-05', -300)),
      upsert('c', planned('c', '2026-11-06', -450), 'acknowledged-elsewhere'),
      upsert('a', planned('a', '2026-11-07', -550, { account: 'old' })),
      upsert('na', planned('na', '2026-11-07', -50, { account: 'old' })),
      upsert('x', planned('x', '2026-11-09', -700), deleted),
      upsert('ok', planned('ok', '2026-11-10', -800), unchanged),
      upsert('n', planned('n', '2026-11-11', -900)),
    ],
    deletions: [
      {
        canonicalId: 'r',
        account: 'checking',
        actualTransactionId: removed,
        importedId: 'big-money:r',
        removalAcknowledged: false,
      },
      // A removal of a row another device wrote, not here yet: the list
      // takes its account from the plan.
      {
        canonicalId: 'rm',
        account: 'old',
        actualTransactionId: 'removed-elsewhere',
        importedId: 'big-money:rm',
        removalAcknowledged: false,
      },
    ],
    excluded: [],
    openings: [
      {
        financialAccountId: 'fa',
        actualTransactionId: opening,
        transaction: planned('opening:fa', '2026-10-01', 3000),
      },
    ],
  };
  return {
    plan,
    reconciled,
    splitRow,
    twins: [twinA, twinB],
    copy,
    inClosed,
    removed,
    opening,
  };
}

const byKey = (a: { key: string }, b: { key: string }) =>
  a.key.localeCompare(b.key);

describe('readHeld', () => {
  it('lists each bank transaction held for a reason the user can act on, with both versions, and writes nothing', async () => {
    const budget = await heldBudget();
    const before = await stored();
    const held = await readHeld(budget.plan);
    const bank = (id: string, date: string, amount: number) => ({
      date,
      amount,
      pending: false,
      payee: `Bank ${id}`,
    });
    const figures = (date: string, amount: number) => ({
      date,
      amount,
      pending: false,
    });
    expect([...held].sort(byKey)).toEqual([
      {
        kind: 'transaction',
        reason: 'account-unavailable',
        key: 'a',
        account: 'old',
        rowId: budget.inClosed,
        bank: bank('a', '2026-11-07', -550),
        budget: figures('2026-11-07', -500),
      },
      {
        kind: 'transaction',
        reason: 'mapping-conflict',
        key: 'c',
        account: 'checking',
        rowId: budget.copy,
        bank: bank('c', '2026-11-06', -450),
        budget: figures('2026-11-06', -400),
      },
      {
        kind: 'transaction',
        reason: 'duplicate-rows',
        key: 'd',
        account: 'checking',
        // Either copy: the user deletes one of them.
        rowId: expect.toBeOneOf(budget.twins),
        bank: bank('d', '2026-11-05', -300),
        budget: figures('2026-11-05', -300),
      },
      {
        kind: 'transaction',
        reason: 'locked',
        key: 'l',
        account: 'savings',
        rowId: budget.reconciled,
        bank: bank('l', '2026-11-03', -1000),
        budget: figures('2026-11-03', -900),
      },
      {
        kind: 'transaction',
        reason: 'mapping-conflict',
        key: 'm',
        account: 'checking',
        rowId: null,
        bank: bank('m', '2026-11-05', -100),
        budget: null,
      },
      {
        kind: 'transaction',
        reason: 'missing-row',
        key: 'mm',
        account: 'checking',
        rowId: null,
        bank: bank('mm', '2026-11-05', -150),
        budget: null,
      },
      {
        kind: 'transaction',
        reason: 'account-unavailable',
        key: 'na',
        account: 'old',
        rowId: null,
        bank: bank('na', '2026-11-07', -50),
        budget: null,
      },
      {
        kind: 'opening',
        reason: 'locked',
        key: 'opening:fa',
        account: 'checking',
        rowId: budget.opening,
        bank: bank('opening:fa', '2026-10-01', 3000),
        budget: figures('2026-10-01', 1000),
      },
      {
        kind: 'removal',
        reason: 'locked',
        key: 'r',
        account: 'checking',
        rowId: budget.removed,
        bank: null,
        budget: figures('2026-11-08', -600),
      },
      {
        kind: 'removal',
        reason: 'missing-row',
        key: 'rm',
        account: 'old',
        rowId: null,
        bank: null,
        budget: null,
      },
      {
        kind: 'transaction',
        reason: 'split',
        key: 's',
        account: 'checking',
        rowId: budget.splitRow,
        bank: bank('s', '2026-11-04', -2500),
        budget: figures('2026-11-04', -2000),
      },
    ] satisfies HeldRow[]);
    expect(await stored()).toEqual(before);
  });

  it('lists only one account when asked', async () => {
    const { plan } = await heldBudget();
    const held = await readHeld(plan, 'old');
    expect(held.map(h => h.key).sort()).toEqual(['a', 'na', 'rm']);
  });

  it('counts a row the user moved against the account its bank account maps to', async () => {
    // The reconciled row `l` is in savings; its bank account maps to
    // checking, the account whose balance differs from the bank's.
    const { plan } = await heldBudget();
    expect((await readHeld(plan, 'checking')).map(h => h.key).sort()).toEqual([
      'c',
      'd',
      'l',
      'm',
      'mm',
      'opening:fa',
      'r',
      's',
    ]);
    expect(await readHeld(plan, 'savings')).toEqual([]);
    // The list itself still names the account the row is in.
    expect((await readHeld(plan)).find(h => h.key === 'l')?.account).toBe(
      'savings',
    );
  });

  it('lists a removal from an older server with no row here, but in no account', async () => {
    // Older servers send no account with a deletion; with no row here
    // either, nothing says which account it belongs to.
    const { plan } = await heldBudget();
    const older: LedgerPlan = {
      ...plan,
      deletions: plan.deletions.map(deletion => ({
        ...deletion,
        account: undefined,
      })),
    };
    expect((await readHeld(older)).find(h => h.key === 'rm')).toEqual(
      expect.objectContaining({ kind: 'removal', account: null, rowId: null }),
    );
    for (const account of ['checking', 'old', 'savings']) {
      expect((await readHeld(older, account)).map(h => h.key)).not.toContain(
        'rm',
      );
    }
    // A removal with a row here takes the row's account.
    expect((await readHeld(older, 'checking')).map(h => h.key)).toContain('r');
  });

  it('agrees with what the sync holds on the same budget', async () => {
    const { plan } = await heldBudget();
    const listed = (await readHeld(plan))
      .map(({ key, reason }) => ({ key, reason }))
      .sort(byKey);
    const result = await applyLedgerPlan(plan, async () => undefined);
    const LISTED = new Set<string>(listed.map(l => l.reason));
    const synced = [
      ...result.held.map(({ canonicalId, reason }) => ({
        key: canonicalId,
        reason,
      })),
      ...result.openings.held.map(({ financialAccountId, reason }) => ({
        key: `opening:${financialAccountId}`,
        reason,
      })),
    ]
      // The user's own choices are not listed.
      .filter(h => h.reason !== 'deleted-by-user' && h.reason !== 'own-history')
      .sort(byKey);
    expect(LISTED.size).toBeGreaterThan(0);
    expect(synced).toEqual(listed);
  });

  it('lists nothing for a budget the sync would write in full', async () => {
    const plan: LedgerPlan = {
      upserts: [
        {
          canonicalId: 'n',
          actualTransactionId: null,
          transaction: planned('n', '2026-11-11', -900),
        },
      ],
      deletions: [],
      excluded: [],
      openings: [
        {
          financialAccountId: 'fa',
          actualTransactionId: null,
          transaction: planned('opening:fa', '2026-10-01', 3000),
        },
      ],
    };
    // A row of the user's own: the opening is held as own-history, which
    // is the user's choice.
    await row({ date: '2026-11-01', amount: -10 });
    expect(await readHeld(plan)).toEqual([]);
  });
});
