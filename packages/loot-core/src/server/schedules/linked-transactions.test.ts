import { beforeEach, expect, it } from 'vitest';

import { aqlQuery } from '#server/aql';
import * as db from '#server/db';
import { loadMappings } from '#server/db/mappings';
import { loadRules } from '#server/transactions/transaction-rules';
import { addTransfer } from '#server/transactions/transfer';
import { getScheduleMonth } from '#shared/schedule-month';
import type { ScheduleTransaction } from '#shared/schedule-month';
import { getLinkedTransactionsQuery } from '#shared/schedules';

import { createSchedule } from './app';

let checking: string;
let mortgage: string;

beforeEach(async () => {
  await global.emptyDatabase()();
  await loadMappings();
  await loadRules();
  checking = await db.insertAccount({ name: 'Checking', offbudget: 0 });
  mortgage = await db.insertAccount({ name: 'Mortgage', offbudget: 1 });
  await createSchedule({
    schedule: { id: 'bill' },
    conditions: [
      {
        op: 'is',
        field: 'date',
        value: { frequency: 'monthly', start: '2026-10-10' },
      },
    ],
  });
  for (const account of [checking, mortgage]) {
    await db.insertPayee({ name: '', transfer_acct: account });
  }
});

function insert(fields: object): Promise<string> {
  return db.insertTransaction({
    account: checking,
    date: '2026-12-10',
    amount: -1000,
    schedule: 'bill',
    ...fields,
  });
}

/** What December says was paid, from what the app reads. */
async function readPaid() {
  const { data }: { data: ScheduleTransaction[] } = await aqlQuery(
    getLinkedTransactionsQuery(),
  );
  return getScheduleMonth({
    schedules: [
      {
        id: 'bill',
        completed: false,
        kind: null,
        next_date: '2027-01-10',
        _account: null,
        _payee: 'landlord',
        _amount: -1000,
        _amountOp: 'is',
        _date: { frequency: 'monthly', start: '2026-10-10' },
      },
    ],
    transactions: data,
    accounts: { transferAccounts: new Map(), loanAccounts: new Set() },
    month: '2026-12',
    today: '2026-12-15',
  }).paid;
}

it('counts one side of a payment into a loan account kept off budget', async () => {
  const id = await insert({});
  await addTransfer(await db.getTransaction(id), mortgage);
  expect((await aqlQuery(getLinkedTransactionsQuery())).data).toHaveLength(2);
  expect(await readPaid()).toMatchObject({ amount: -1000, count: 1 });
});

it('counts a payment made from an account off budget', async () => {
  await insert({ account: mortgage });
  expect(await readPaid()).toMatchObject({ amount: -1000, count: 1 });
});

it('counts a split once, though a part of it was moved to another account', async () => {
  const parent = await insert({ is_parent: true });
  await insert({ amount: -700, is_child: true, parent_id: parent });
  const part = await insert({
    amount: -300,
    is_child: true,
    parent_id: parent,
  });
  await addTransfer(await db.getTransaction(part), mortgage);
  expect((await aqlQuery(getLinkedTransactionsQuery())).data).toHaveLength(4);
  expect(await readPaid()).toMatchObject({ amount: -1000, count: 1 });
});

it('counts the linked part of a split that is not linked itself', async () => {
  const parent = await insert({ is_parent: true, schedule: null });
  await insert({ amount: -400, is_child: true, parent_id: parent });
  expect(await readPaid()).toMatchObject({ amount: -400, count: 1 });
});

it('leaves out a deleted payment', async () => {
  const id = await insert({});
  await insert({ amount: -50, date: '2026-12-11' });
  await db.deleteTransaction({ id });
  expect(await readPaid()).toMatchObject({ amount: -50, count: 1 });
});
