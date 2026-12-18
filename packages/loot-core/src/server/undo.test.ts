import { getBudget } from './budget/actions';
import { app as budgetApp } from './budget/app';
import * as db from './db';
import { loadMappings } from './db/mappings';
import { runMutator } from './mutators';
import { redo, undo } from './undo';

const month = '2017-01';
let food: string;

const budgeted = () => getBudget({ category: food, month });
const setBudget = (amount: number) =>
  budgetApp.handlers['budget/budget-amount']({
    category: food,
    month,
    amount,
  });

beforeEach(async () => {
  await global.emptyDatabase()();
  await loadMappings();
  const group = await db.insertCategoryGroup({ name: 'Living' });
  food = await db.insertCategory({ name: 'Food', cat_group: group });
});

describe('undo and redo', () => {
  it('redoes what was undone', async () => {
    await setBudget(500);
    await undo();
    expect(budgeted()).toBe(0);
    await redo();
    expect(budgeted()).toBe(500);
  });

  it('redoes nothing once a change that is not undoable came after', async () => {
    await setBudget(500);
    await undo();
    expect(budgeted()).toBe(0);

    // A change outside the undo stack, such as a Review decision or a sync
    await runMutator(() => db.update('categories', { id: food, name: 'Eat' }));

    await redo();
    expect(budgeted()).toBe(0);
    // Undo still reaches what came before
    await undo();
    expect(budgeted()).toBe(0);
  });
});
