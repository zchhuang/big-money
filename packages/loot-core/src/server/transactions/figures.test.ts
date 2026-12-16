import * as db from '#server/db';
import { q } from '#shared/query';
import type { ObjectExpression } from '#shared/query';

import { getTransactionFigures } from './figures';

beforeEach(async () => {
  await global.emptyDatabase()();
  for (const id of ['checking', 'savings']) {
    await db.insertAccount({ id, name: id });
  }
  await db.insertCategoryGroup({ id: 'group', name: 'group' });
  for (const id of ['food', 'home']) {
    await db.insertCategory({ id, name: id, cat_group: 'group' });
  }
});
afterEach(global.emptyDatabase());

type Row = Parameters<typeof db.insertTransaction>[0];
const add = (row: Partial<Row>) =>
  db.insertTransaction({ account: 'checking', date: '2017-01-02', ...row });

async function addTransfer(amount: number, rest: Partial<Row> = {}) {
  const from = await add({ amount, ...rest });
  const to = await add({
    account: 'savings',
    amount: -amount,
    transfer_id: from,
  });
  await db.updateTransaction({ id: from, transfer_id: to });
  return { from, to };
}

async function addSplit() {
  const parent = await add({ amount: -10_000, is_parent: true });
  const part = { parent_id: parent, is_child: true };
  await add({ ...part, amount: -6_000, category: 'food' });
  await add({ ...part, amount: -4_000, category: 'home' });
  return parent;
}

const figuresOf = (filter: ObjectExpression = {}) =>
  getTransactionFigures({
    query: q('transactions').filter(filter).serialize(),
  });

const none = {
  count: 0,
  out: 0,
  in: 0,
  transfers: 0,
  starting: 0,
  revalued: 0,
};

describe('getTransactionFigures', () => {
  it('adds up each day, the newest first', async () => {
    await add({ date: '2017-01-01', amount: -300 });
    await add({ amount: -100 });
    await add({ amount: -25 });
    await add({ amount: 5_000 });
    await add({ account: 'savings', amount: 70 });

    expect(await figuresOf({ account: 'checking' })).toEqual([
      { ...none, date: '2017-01-02', count: 3, out: -125, in: 5_000 },
      { ...none, date: '2017-01-01', count: 1, out: -300 },
    ]);
  });

  it('leaves what is neither income nor spending out of both', async () => {
    await add({ amount: 90_000, starting_balance_flag: true });
    await add({ amount: 700, imported_id: 'big-money:valuation:1' });
    await addTransfer(-2_000);

    expect(await figuresOf({ account: 'checking' })).toEqual([
      {
        ...none,
        date: '2017-01-02',
        count: 3,
        transfers: -2_000,
        starting: 90_000,
        revalued: 700,
      },
    ]);
    // Over both accounts a transfer moves nothing.
    expect(await figuresOf()).toMatchObject([{ count: 4, transfers: 0 }]);
  });

  it('counts a payment as money out when its other side is gone', async () => {
    const { to } = await addTransfer(-2_000);
    await db.deleteTransaction({ id: to });
    expect(await figuresOf()).toEqual([
      { ...none, date: '2017-01-02', count: 1, out: -2_000 },
    ]);
  });

  it('counts a split once', async () => {
    await addSplit();
    const whole = { ...none, date: '2017-01-02', count: 1, out: -10_000 };
    expect(await figuresOf()).toEqual([whole]);
    // The split matches and none of its parts has this amount.
    expect(await figuresOf({ amount: -10_000 })).toEqual([whole]);
    // Split and parts all match.
    expect(await figuresOf({ amount: { $lt: 0 } })).toEqual([whole]);
  });

  it('counts only the parts that match when the split does not', async () => {
    await addSplit();
    expect(await figuresOf({ category: 'food' })).toEqual([
      { ...none, date: '2017-01-02', count: 1, out: -6_000 },
    ]);
  });

  it('counts each part of a split as what it is', async () => {
    const parent = await add({ amount: -3_000, is_parent: true });
    const part = { parent_id: parent, is_child: true };
    await add({ ...part, amount: -1_000 });
    await addTransfer(-2_000, part);
    expect(await figuresOf({ account: 'checking' })).toMatchObject([
      { count: 1, out: -1_000, transfers: -2_000 },
    ]);
  });

  it.each([{}, { amount: { $lt: 0 } }])(
    'leaves out what was deleted, with the parts of a split (%j)',
    async filter => {
      await db.deleteTransaction({ id: await add({ amount: -100 }) });
      await db.deleteTransaction({ id: await addSplit() });
      expect(await figuresOf(filter)).toEqual([]);
    },
  );
});
