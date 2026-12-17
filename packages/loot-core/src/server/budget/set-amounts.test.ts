import * as db from '#server/db';
import { loadMappings } from '#server/db/mappings';
import { undo } from '#server/undo';

import { getBudget } from './actions';
import { app } from './app';

const month = '2017-01';
let food: string;
let fun: string;

const budgets = () =>
  [food, fun].map(category => getBudget({ category, month }));
const setAmounts = (
  amounts: { category: string; amount: number; was: number }[],
) => app.handlers['budget/set-amounts']({ month, amounts });

beforeEach(async () => {
  await global.emptyDatabase()();
  await loadMappings();
  const group = await db.insertCategoryGroup({ name: 'Living' });
  food = await db.insertCategory({ name: 'Food', cat_group: group });
  fun = await db.insertCategory({ name: 'Fun', cat_group: group });
  await app.handlers['budget/budget-amount']({
    category: fun,
    month,
    amount: 700,
  });
});

describe('budget/set-amounts', () => {
  it('budgets them all, and one undo takes them all back', async () => {
    const result = await setAmounts([
      { category: food, amount: 45_000, was: 0 },
      { category: fun, amount: 9_000, was: 700 },
    ]);
    expect(result).toBeNull();
    expect(budgets()).toEqual([45_000, 9_000]);
    await undo();
    expect(budgets()).toEqual([0, 700]);
  });

  it('writes nothing once any amount is not the one they saw', async () => {
    const result = await setAmounts([
      { category: food, amount: 45_000, was: 0 },
      { category: fun, amount: 9_000, was: 0 },
    ]);
    expect(result).toEqual({ error: 'changed' });
    expect(budgets()).toEqual([0, 700]);
  });

  it('writes nothing once a category is gone', async () => {
    await db.deleteCategory({ id: fun });
    const result = await setAmounts([
      { category: food, amount: 45_000, was: 0 },
      { category: fun, amount: 9_000, was: 700 },
    ]);
    expect(result).toEqual({ error: 'changed' });
    expect(budgets()[0]).toBe(0);
  });
});
