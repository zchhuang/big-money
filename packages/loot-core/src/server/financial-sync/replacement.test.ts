import { getClock } from '@actual-app/crdt';

import * as db from '#server/db';
import type { PlannedTransaction } from '#types/models';

import { applyLedgerPlan } from './coordinator';
import {
  readReplacement,
  revertReplacement,
  sortReplacement,
  undoReplacementRows,
  writeReplacement,
} from './replacement';

// Against a real test budget. W2.3 slice 4, M2b (plans/w2-3-replace.md):
// a bank account linked again replaces its old link in the budget account
// it fills. The old link's rows are taken over by the new one, so nothing
// is added twice, and the replacement can be undone exactly.

const ACCOUNT = 'checking';

function planned(
  id: string,
  date: string,
  amount: number,
  patch: Partial<PlannedTransaction> = {},
): PlannedTransaction {
  return {
    account: ACCOUNT,
    date,
    amount,
    imported_id: `big-money:${id}`,
    imported_payee: `Bank ${id}`,
    pending: false,
    ...patch,
  };
}

// The old link's rows as its syncs left them, with the user's edits.
async function seedOld() {
  await db.insertAccount({ id: ACCOUNT, name: 'Checking' });
  await db.insertAccount({ id: 'savings', name: 'Savings' });
  const category = await db
    .insertCategoryGroup({ name: 'Bills' })
    .then(group => db.insertCategory({ name: 'Rent', cat_group: group }));
  const row = (
    id: string,
    date: string,
    amount: number,
    patch: Record<string, unknown> = {},
  ) =>
    db.insertTransaction({
      account: ACCOUNT,
      date,
      amount,
      imported_id: `big-money:${id}`,
      ...patch,
    });
  const ids = {
    early: await row('old-early', '2026-10-20', -500),
    rent: await row('old-rent', '2026-11-03', -120000, {
      category,
      notes: 'November rent',
    }),
    coffee: await row('old-coffee', '2026-11-20', -450, { reconciled: 1 }),
    kept: await row('old-kept', '2026-11-25', -999),
    // The user's own row: never a candidate.
    mine: await db.insertTransaction({
      account: ACCOUNT,
      date: '2026-11-03',
      amount: -120000,
      notes: 'typed by hand',
    }),
  };
  const old = [
    { canonicalId: 'old-early', actualTransactionId: ids.early },
    { canonicalId: 'old-rent', actualTransactionId: ids.rent },
    { canonicalId: 'old-coffee', actualTransactionId: ids.coffee },
    { canonicalId: 'old-kept', actualTransactionId: ids.kept },
  ];
  return { ids, old };
}

const NEW_ROWS = [
  planned('new-rent', '2026-11-03', -120000),
  planned('new-coffee', '2026-11-21', -450),
];

async function rows() {
  return db.all<Record<string, unknown>>(
    'SELECT * FROM v_transactions_internal WHERE account = ? ORDER BY id',
    [ACCOUNT],
  );
}

beforeEach(async () => {
  await global.emptyDatabase()();
});

describe("sorting the old link's rows for a replacement", () => {
  it("takes over each old row the new link reports, keeps the ones it doesn't, and leaves history alone", async () => {
    const { ids, old } = await seedOld();
    const sorted = await sortReplacement(ACCOUNT, NEW_ROWS, old);
    expect(sorted.adopt).toEqual([
      { importedId: 'big-money:new-rent', rowId: ids.rent },
      // A reconciled row is taken over and stays reconciled (decision 2).
      {
        importedId: 'big-money:new-coffee',
        rowId: ids.coffee,
        stays: 'reconciled',
      },
    ]);
    expect(sorted.choose).toEqual([]);
    // From the first day the new link reports, an old row it does not
    // report is kept, never deleted. Earlier rows are history.
    expect(sorted.kept).toEqual([ids.kept]);
  });

  it('asks the user to choose when two old rows fit one new row', async () => {
    const { ids, old } = await seedOld();
    const twin = await db.insertTransaction({
      account: ACCOUNT,
      date: '2026-11-04',
      amount: -120000,
      imported_id: 'big-money:old-rent-2',
    });
    const sorted = await sortReplacement(ACCOUNT, NEW_ROWS, [
      ...old,
      { canonicalId: 'old-rent-2', actualTransactionId: twin },
    ]);
    expect(sorted.choose).toEqual([
      {
        importedId: 'big-money:new-rent',
        rowIds: [ids.rent, twin].sort(),
      },
    ]);
    expect(sorted.adopt.map(a => a.rowId)).toEqual([ids.coffee]);
  });
});

describe('writing a replacement and undoing it', () => {
  it('gives the taken-over rows the new import IDs, and keeps every edit', async () => {
    const { ids, old } = await seedOld();
    const sorted = await sortReplacement(ACCOUNT, NEW_ROWS, old);
    const before = await rows();
    const written = await writeReplacement(ACCOUNT, {
      replaces: 'old-account',
      account: 'new-account',
      adopt: sorted.adopt,
      opening: null,
    });
    expect(written).toEqual({ data: expect.anything() });
    const after = await rows();
    const byId = (list: Array<Record<string, unknown>>, id: string) =>
      list.find(row => row.id === id);
    expect(byId(after, ids.rent)).toEqual({
      ...byId(before, ids.rent),
      imported_id: 'big-money:new-rent',
    });
    expect(byId(after, ids.coffee)).toEqual({
      ...byId(before, ids.coffee),
      imported_id: 'big-money:new-coffee',
    });
    // Nothing else changed.
    for (const id of [ids.early, ids.kept, ids.mine]) {
      expect(byId(after, id)).toEqual(byId(before, id));
    }
    expect(await readReplacement(ACCOUNT)).toMatchObject({
      replaces: 'old-account',
      account: 'new-account',
    });
  });

  it.each([
    ["the server recorded the rows as the new link's", true],
    ['only the import IDs say which rows they are', false],
  ])(
    'leaves the next sync nothing to add or change: %s',
    async (_, recorded) => {
      const { old } = await seedOld();
      const sorted = await sortReplacement(ACCOUNT, NEW_ROWS, old);
      await writeReplacement(ACCOUNT, {
        replaces: 'old-account',
        account: 'new-account',
        adopt: sorted.adopt,
        opening: null,
      });
      const replaced = await rows();
      const byImportedId = new Map(
        sorted.adopt.map(a => [a.importedId, a.rowId]),
      );
      const result = await applyLedgerPlan(
        {
          upserts: NEW_ROWS.map(transaction => ({
            canonicalId: transaction.imported_id.slice('big-money:'.length),
            actualTransactionId: recorded
              ? (byImportedId.get(transaction.imported_id) ?? null)
              : null,
            transaction,
          })),
          deletions: [],
          excluded: [],
        },
        async () => undefined,
      );
      expect(result.added).toBe(0);
      expect(await rows()).toEqual(replaced);
    },
  );

  it('undoes back to the rows exactly as they were', async () => {
    const { old } = await seedOld();
    const sorted = await sortReplacement(ACCOUNT, NEW_ROWS, old);
    const before = await rows();
    await writeReplacement(ACCOUNT, {
      replaces: 'old-account',
      account: 'new-account',
      adopt: sorted.adopt,
      opening: null,
    });
    const undone = await undoReplacementRows(ACCOUNT);
    expect(undone).toMatchObject({ replaces: 'old-account' });
    expect(await rows()).toEqual(before);
    expect(await readReplacement(ACCOUNT)).toBeNull();
    // Nothing left to undo.
    expect(await undoReplacementRows(ACCOUNT)).toBeNull();
  });

  it("keeps the user's edits, deletions and moves after the replacement, and puts back only the import IDs", async () => {
    const { ids, old } = await seedOld();
    const sorted = await sortReplacement(ACCOUNT, NEW_ROWS, old);
    await writeReplacement(ACCOUNT, {
      replaces: 'old-account',
      account: 'new-account',
      adopt: sorted.adopt,
      opening: null,
    });
    await db.updateTransaction({ id: ids.rent, notes: 'edited after' });
    await db.deleteTransaction({ id: ids.coffee });
    const edited = await rows();
    await undoReplacementRows(ACCOUNT);
    const byId = (id: string) =>
      db.first<Record<string, unknown>>(
        'SELECT * FROM v_transactions_internal WHERE id = ?',
        [id],
      );
    expect(await byId(ids.rent)).toEqual({
      ...edited.find(r => r.id === ids.rent),
      imported_id: 'big-money:old-rent',
    });
    // Deleted stays deleted, with its old import ID.
    expect(await byId(ids.coffee)).toMatchObject({
      tombstone: 1,
      imported_id: 'big-money:old-coffee',
    });
  });

  it('puts back the import ID of a row moved to another account, and leaves it there', async () => {
    const { ids, old } = await seedOld();
    const sorted = await sortReplacement(ACCOUNT, NEW_ROWS, old);
    await writeReplacement(ACCOUNT, {
      replaces: 'old-account',
      account: 'new-account',
      adopt: sorted.adopt,
      opening: null,
    });
    await db.updateTransaction({ id: ids.rent, account: 'savings' });
    await undoReplacementRows(ACCOUNT);
    expect(
      await db.first(
        'SELECT account, imported_id FROM v_transactions_internal WHERE id = ?',
        [ids.rent],
      ),
    ).toEqual({ account: 'savings', imported_id: 'big-money:old-rent' });
  });

  it("lets the old link's sync find its rows by import ID after an undo that kept only the start date", async () => {
    const { old } = await seedOld();
    const sorted = await sortReplacement(ACCOUNT, NEW_ROWS, old);
    const before = await rows();
    await writeReplacement(ACCOUNT, {
      replaces: 'old-account',
      account: 'new-account',
      adopt: sorted.adopt,
      opening: null,
    });
    await undoReplacementRows(ACCOUNT);
    // The server kept no links: the old link's plan names no rows.
    const oldPlanned = [
      planned('old-rent', '2026-11-03', -120000),
      planned('old-coffee', '2026-11-20', -450),
      planned('old-kept', '2026-11-25', -999),
    ];
    const result = await applyLedgerPlan(
      {
        upserts: oldPlanned.map(transaction => ({
          canonicalId: transaction.imported_id.slice('big-money:'.length),
          actualTransactionId: null,
          transaction,
        })),
        deletions: [],
        excluded: [],
      },
      async () => undefined,
    );
    expect(result.added).toBe(0);
    expect(await rows()).toEqual(before);
  });

  it('keeps the record small: under 110 bytes a row', async () => {
    await seedOld();
    const count = 2000;
    const adopt = [];
    for (let i = 0; i < count; i++) {
      const rowId = await db.insertTransaction({
        account: ACCOUNT,
        date: '2026-11-10',
        amount: -i - 1,
        imported_id: `big-money:old-${i}-${'x'.repeat(26)}`,
      });
      adopt.push({ importedId: `big-money:new-${i}-${'x'.repeat(26)}`, rowId });
    }
    await writeReplacement(ACCOUNT, {
      replaces: 'old-account',
      account: 'new-account',
      adopt,
      opening: null,
    });
    const [stored] = db.runQuery<{ record: string }>(
      "SELECT record FROM big_money_replacements WHERE account = 'checking'",
      [],
      true,
    );
    expect(stored.record.length).toBeGreaterThan(count * 50);
    expect(stored.record.length / count).toBeLessThan(110);
  });

  it('is read only by the device that wrote it', async () => {
    const { old } = await seedOld();
    const sorted = await sortReplacement(ACCOUNT, NEW_ROWS, old);
    await writeReplacement(ACCOUNT, {
      replaces: 'old-account',
      account: 'new-account',
      adopt: sorted.adopt,
      opening: null,
    });
    const node = getClock().timestamp.node();
    getClock().timestamp.setNode('ffffffffffffffff');
    try {
      expect(await readReplacement(ACCOUNT)).toBeNull();
      expect(await undoReplacementRows(ACCOUNT)).toBeNull();
    } finally {
      getClock().timestamp.setNode(node);
    }
    expect(await readReplacement(ACCOUNT)).not.toBeNull();
  });

  it('writes nothing when a row changed since the preview', async () => {
    const { ids, old } = await seedOld();
    const sorted = await sortReplacement(ACCOUNT, NEW_ROWS, old);
    await db.updateTransaction({ id: ids.rent, account: 'savings' });
    const before = await rows();
    const written = await writeReplacement(ACCOUNT, {
      replaces: 'old-account',
      account: 'new-account',
      adopt: sorted.adopt,
      opening: null,
    });
    expect(written).toEqual({ error: 'financial-adoption-changed' });
    expect(await rows()).toEqual(before);
    expect(await readReplacement(ACCOUNT)).toBeNull();
  });

  it('reverts a written replacement when the server refuses it', async () => {
    const { old } = await seedOld();
    const sorted = await sortReplacement(ACCOUNT, NEW_ROWS, old);
    const before = await rows();
    await writeReplacement(ACCOUNT, {
      replaces: 'old-account',
      account: 'new-account',
      adopt: sorted.adopt,
      opening: null,
    });
    await revertReplacement(ACCOUNT);
    expect(await rows()).toEqual(before);
    expect(await readReplacement(ACCOUNT)).toBeNull();
  });
});
