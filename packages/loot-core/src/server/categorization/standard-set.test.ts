import * as budgetActions from '#server/budget/actions';
import { createAllBudgets } from '#server/budget/base';
import * as db from '#server/db';
import { loadMappings } from '#server/db/mappings';
import { runMutator } from '#server/mutators';
import * as sheet from '#server/sheet';
import { undo } from '#server/undo';
import * as monthUtils from '#shared/months';

import { app } from './app';

const MONTH = '2017-01';
const SHEET = monthUtils.sheetForMonth(MONTH);
const ids: Record<string, string> = {};

beforeEach(async () => {
  await global.emptyDatabase()();
  await loadMappings();
  await sheet.loadSpreadsheet(db);
  const mine = await db.insertCategoryGroup({ name: 'Mine' });
  const other = await db.insertCategoryGroup({ name: 'Still mine' });
  const income = await db.insertCategoryGroup({ name: 'Income', is_income: 1 });
  for (const name of ['Coffee', 'Restaurants', 'Bars']) {
    ids[name] = await db.insertCategory({ name, cat_group: mine });
  }
  ids.Odd = await db.insertCategory({ name: 'Odd', cat_group: other });
  for (const name of ['Income', 'Starting Balances']) {
    ids[name] = await db.insertCategory({
      name,
      cat_group: income,
      is_income: 1,
    });
  }
  await db.insertAccount({ id: 'checking', name: 'Fixture checking' });
  await createAllBudgets();
  const spent = { Coffee: -100, Restaurants: -2000, Bars: -300, Odd: -7 };
  for (const [name, amount] of Object.entries(spent)) {
    await db.insertTransaction({
      id: `t-${name}`,
      date: `${MONTH}-05`,
      amount,
      account: 'checking',
      category: ids[name],
    });
    await runMutator(async () =>
      budgetActions.setBudget({
        category: ids[name],
        month: MONTH,
        amount: -amount * 2,
      }),
    );
  }
  await sheet.waitOnSpreadsheet();
});

async function categories() {
  return db.all<{ id: string; name: string; group_name: string }>(
    `SELECT c.id, c.name, g.name AS group_name FROM categories c
     JOIN category_groups g ON g.id = c.cat_group
     WHERE c.tombstone = 0 AND g.tombstone = 0
     ORDER BY g.sort_order, c.sort_order`,
  );
}
async function groups() {
  const rows = await db.all<{ name: string }>(
    'SELECT name FROM category_groups WHERE tombstone = 0 ORDER BY sort_order',
  );
  return rows.map(row => row.name);
}
async function categoryOf(id: string) {
  const row = await db.first<{ category: string }>(
    'SELECT category FROM v_transactions WHERE id = ?',
    [id],
  );
  return row?.category;
}
const value = (cell: string) => sheet.getCellValue(SHEET, cell);
const apply = (choice: { included: string[]; moves: Record<string, string> }) =>
  runMutator(() => app.handlers['categorization-apply-standard-set'](choice));

const choice = () => ({
  included: ['groceries', 'eating-out', 'paycheck'],
  moves: {
    [ids.Coffee]: 'eating-out',
    [ids.Restaurants]: 'eating-out',
    [ids.Bars]: 'eating-out',
    [ids.Income]: 'paycheck',
  },
});

describe('applying the standard set', () => {
  it('moves every transaction and budgeted amount, and leaves the rest', async () => {
    expect(await apply(choice())).toEqual({ ok: true });
    await sheet.waitOnSpreadsheet();

    const after = await categories();
    expect(after.map(c => [c.group_name, c.name])).toEqual([
      ['Still mine', 'Odd'],
      ['Income', 'Starting Balances'],
      ['Income', 'Paycheck'],
      ['Food & Drink', 'Groceries'],
      ['Food & Drink', 'Eating Out'],
    ]);
    expect(await groups()).not.toContain('Mine');

    // One of theirs became it, so it has its ID; the others point to it.
    const eatingOut = after.find(c => c.name === 'Eating Out')!.id;
    expect([ids.Coffee, ids.Restaurants, ids.Bars]).toContain(eatingOut);
    for (const name of ['Coffee', 'Restaurants', 'Bars']) {
      expect(await categoryOf(`t-${name}`)).toBe(eatingOut);
    }
    expect(value(`budget-${eatingOut}`)).toBe(4800);
    expect(value(`sum-amount-${eatingOut}`)).toBe(-2400);
    expect(value(`budget-${ids.Odd}`)).toBe(14);
    expect(after.find(c => c.name === 'Paycheck')!.id).toBe(ids.Income);
  });

  it('is taken back by one undo', async () => {
    const before = { categories: await categories(), groups: await groups() };
    await apply(choice());
    await undo();
    await sheet.waitOnSpreadsheet();
    expect({ categories: await categories(), groups: await groups() }).toEqual(
      before,
    );
    for (const [name, amount] of [
      ['Coffee', 200],
      ['Restaurants', 4000],
      ['Bars', 600],
    ] as const) {
      expect(await categoryOf(`t-${name}`)).toBe(ids[name]);
      expect(value(`budget-${ids[name]}`)).toBe(amount);
    }
  });

  it('changes nothing the second time', async () => {
    await apply(choice());
    const before = await categories();
    await apply({ included: choice().included, moves: {} });
    expect(await categories()).toEqual(before);
  });

  it('changes nothing when a category is gone since', async () => {
    const before = await categories();
    expect(
      await apply({ included: ['other'], moves: { gone: 'other' } }),
    ).toEqual({ error: 'changed' });
    expect(await categories()).toEqual(before);
  });

  it('adds one whose name is on a category that leaves its group', async () => {
    await apply({ included: ['eating-out'], moves: {} });
    const old = (await categories()).find(c => c.name === 'Eating Out')!.id;
    await apply({
      included: ['eating-out', 'groceries'],
      moves: { [old]: 'groceries' },
    });
    const after = await categories();
    expect(after.find(c => c.name === 'Groceries')?.id).toBe(old);
    expect(after.filter(c => c.name === 'Eating Out')).toHaveLength(1);
  });
});
