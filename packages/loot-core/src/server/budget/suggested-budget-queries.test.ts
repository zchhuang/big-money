import { aqlQuery } from '#server/aql';
import * as db from '#server/db';
import { loadMappings } from '#server/db/mappings';
import {
  getHistoryQuery,
  getOlderAccountsQuery,
} from '#shared/suggested-budget/queries';

beforeEach(async () => {
  await global.emptyDatabase()();
  await loadMappings();
  await db.insertAccount({ id: 'checking', name: 'Checking' });
  await db.insertAccount({ id: 'loan', name: 'Loan', offbudget: 1 });
  const group = await db.insertCategoryGroup({ name: 'Living' });
  await db.insertCategory({ id: 'food', name: 'Food', cat_group: group });
  await db.insertPayee({ id: 'shop', name: 'Corner shop' });
});

const base = { account: 'checking', category: 'food', payee: 'shop' };

describe('the history a budget is suggested from', () => {
  it('has the budget accounts, with a split by its parts', async () => {
    await db.insertTransaction({
      ...base,
      id: 'whole',
      date: '2017-01-05',
      amount: -1_000,
    });
    await db.insertTransaction({
      ...base,
      id: 'split',
      date: '2017-01-06',
      amount: -900,
      category: null,
      is_parent: true,
    });
    await db.insertTransaction({
      ...base,
      id: 'split/part',
      parent_id: 'split',
      is_child: true,
      date: '2017-01-06',
      amount: -900,
    });
    for (const [id, more] of Object.entries({
      outside: { account: 'loan' },
      before: { date: '2016-11-30' },
      after: { date: '2017-02-01' },
    })) {
      await db.insertTransaction({
        ...base,
        id,
        date: '2017-01-07',
        amount: -5,
        ...more,
      });
    }

    const { data } = await aqlQuery(
      getHistoryQuery('2016-12-01', '2017-01-31'),
    );
    expect(data.map((row: { id: string }) => row.id).sort()).toEqual([
      'split/part',
      'whole',
    ]);
    expect(data.find((row: { id: string }) => row.id === 'whole')).toEqual({
      id: 'whole',
      date: '2017-01-05',
      amount: -1_000,
      account: 'checking',
      category: 'food',
      payee: 'shop',
      payeeName: 'Corner shop',
      schedule: null,
      transferId: null,
      isStartingBalance: false,
      isToOffBudget: false,
    });

    const older = await aqlQuery(getOlderAccountsQuery('2016-12-01'));
    expect(older.data).toEqual([{ account: 'checking', count: 1 }]);
  });

  it('says which transfers go to an account off budget', async () => {
    await db.insertAccount({ id: 'savings', name: 'Savings' });
    await db.insertPayee({ id: 'to-loan', name: '', transfer_acct: 'loan' });
    await db.insertPayee({
      id: 'to-savings',
      name: '',
      transfer_acct: 'savings',
    });
    for (const [id, payee] of [
      ['off', 'to-loan'],
      ['on', 'to-savings'],
      ['shop', 'shop'],
    ]) {
      await db.insertTransaction({
        ...base,
        id,
        payee,
        date: '2017-01-09',
        amount: -5_000,
      });
    }

    const { data } = await aqlQuery(
      getHistoryQuery('2017-01-01', '2017-01-31'),
    );
    expect(
      Object.fromEntries(
        data.map((row: { id: string; isToOffBudget: unknown }) => [
          row.id,
          row.isToOffBudget,
        ]),
      ),
    ).toEqual({ off: true, on: false, shop: false });
  });
});
