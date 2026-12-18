import { getBudget } from './budget/actions';
import { app as budgetApp } from './budget/app';
import * as db from './db';
import { loadMappings } from './db/mappings';
import { runMutator } from './mutators';
import { appendUndoAction, clearUndo, redo, undo, withUndo } from './undo';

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

describe('work outside the tables', () => {
  it('runs with its step, after the messages on undo and redo', async () => {
    const log: string[] = [];
    clearUndo();
    await runMutator(() =>
      withUndo(async () => {
        await setBudget(500);
        appendUndoAction({
          undo: async () => void log.push(`undo at ${budgeted()}`),
          redo: async () => void log.push(`redo at ${budgeted()}`),
        });
      }),
    );
    await undo();
    await redo();
    expect(log).toEqual(['undo at 0', 'redo at 500']);
  });

  it('is a step of its own when the change wrote nothing', async () => {
    const log: string[] = [];
    clearUndo();
    await setBudget(500);
    await runMutator(() =>
      withUndo(async () => {
        appendUndoAction({
          undo: async () => void log.push('undo'),
          redo: async () => void log.push('redo'),
        });
      }),
    );
    await undo();
    expect(log).toEqual(['undo']);
    // The budgeted amount is the step before, still there.
    expect(budgeted()).toBe(500);
    await redo();
    expect(log).toEqual(['undo', 'redo']);
  });

  it('is left out when nothing is recording', async () => {
    const log: string[] = [];
    clearUndo();
    await runMutator(async () =>
      appendUndoAction({
        undo: async () => void log.push('undo'),
        redo: async () => void log.push('redo'),
      }),
    );
    await undo();
    expect(log).toEqual([]);
  });
});
