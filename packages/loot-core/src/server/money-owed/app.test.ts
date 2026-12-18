import * as db from '#server/db';
import { loadMappings } from '#server/db/mappings';
import { app } from '#server/money-owed/app';

beforeEach(async () => {
  await global.emptyDatabase()();
  await loadMappings();
  await db.insertAccount({ id: 'account-1', name: 'Checking' });
});

async function insertTransaction(amount = -6000) {
  return await db.insertTransaction({
    account: 'account-1',
    date: '2026-12-01',
    amount,
  });
}

const handlers = app.handlers;

describe('money owed', () => {
  it('marks a transaction as owed back and lists it with the transaction', async () => {
    const id = await insertTransaction();
    await handlers['money-owed-set']({ id, person: ' Sam ', amount: 3000 });

    expect(await handlers['money-owed-get']()).toEqual([
      {
        id,
        person: 'Sam',
        amount: 3000,
        repaid: 0,
        repaid_date: null,
        method: 'Venmo',
      },
    ]);
    const [item] = await handlers['money-owed-list']();
    expect(item).toMatchObject({
      id,
      date: '2026-12-01',
      transactionAmount: -6000,
      account: 'Checking',
    });
  });

  it('records part of a repayment, then the rest', async () => {
    const id = await insertTransaction();
    await handlers['money-owed-set']({ id, person: 'Sam', amount: 3000 });

    await handlers['money-owed-repay']({
      id,
      amount: 1000,
      date: '2026-12-05',
    });
    expect(await handlers['money-owed-get']()).toMatchObject([
      { repaid: 1000, repaid_date: '2026-12-05' },
    ]);

    const rest = await handlers['money-owed-repay']({
      id,
      date: '2026-12-09',
    });
    expect(rest).toMatchObject({ repaid: 3000, repaid_date: '2026-12-09' });
  });

  it('refuses a repayment larger than what is left', async () => {
    const id = await insertTransaction();
    await handlers['money-owed-set']({ id, person: 'Sam', amount: 3000 });
    await handlers['money-owed-repay']({ id, amount: 2500 });

    await expect(
      handlers['money-owed-repay']({ id, amount: 600 }),
    ).rejects.toThrow(/more than is left/);
  });

  it('refuses no person, nothing owed, or a missing transaction', async () => {
    const id = await insertTransaction();
    await expect(
      handlers['money-owed-set']({ id, person: '  ', amount: 3000 }),
    ).rejects.toThrow(/who owes/);
    await expect(
      handlers['money-owed-set']({ id, person: 'Sam', amount: 0 }),
    ).rejects.toThrow(/more than 0/);
    await expect(
      handlers['money-owed-set']({
        id,
        person: 'Sam',
        amount: 100,
        repaid: 200,
      }),
    ).rejects.toThrow(/between 0/);
    await expect(
      handlers['money-owed-set']({ id: 'nope', person: 'Sam', amount: 100 }),
    ).rejects.toThrow(/No such transaction/);
  });

  it('removes a mark, and marks the transaction again afresh', async () => {
    const id = await insertTransaction();
    await handlers['money-owed-set']({ id, person: 'Sam', amount: 3000 });
    await handlers['money-owed-delete']({ id });
    expect(await handlers['money-owed-get']()).toEqual([]);

    await handlers['money-owed-set']({ id, person: 'Alex', amount: 2000 });
    expect(await handlers['money-owed-get']()).toMatchObject([
      { id, person: 'Alex', amount: 2000, repaid: 0 },
    ]);
  });

  it('leaves out a record whose transaction was deleted', async () => {
    const id = await insertTransaction();
    await handlers['money-owed-set']({ id, person: 'Sam', amount: 3000 });
    await db.deleteTransaction({ id });

    expect(await handlers['money-owed-get']()).toEqual([]);
    expect(await handlers['money-owed-list']()).toEqual([]);
  });

  it('does not change the transaction or its account balance', async () => {
    const id = await insertTransaction();
    const before = await db.getTransaction(id);
    await handlers['money-owed-set']({ id, person: 'Sam', amount: 3000 });
    expect(await db.getTransaction(id)).toEqual(before);
  });
});
