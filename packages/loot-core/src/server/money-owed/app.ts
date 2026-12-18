import { createApp } from '#server/app';
import { aqlQuery } from '#server/aql';
import { mutator } from '#server/mutators';
import { undoable } from '#server/undo';
import { DEFAULT_REPAYMENT_METHOD, owedLeft } from '#shared/money-owed';
import { currentDay } from '#shared/months';
import { q } from '#shared/query';
import type { MoneyOwedEntity, MoneyOwedItem } from '#types/models';

import {
  deleteMoneyOwed,
  getMoneyOwed,
  hasTransaction,
  listMoneyOwed,
  saveMoneyOwed,
  updateMoneyOwed,
} from './repository';

export type MoneyOwedHandlers = {
  'money-owed-get': typeof getAll;
  'money-owed-list': typeof listWithTransactions;
  'money-owed-set': typeof setMoneyOwed;
  'money-owed-repay': typeof repay;
  'money-owed-delete': typeof remove;
};

export const app = createApp<MoneyOwedHandlers>();
app.method('money-owed-get', getAll);
app.method('money-owed-list', listWithTransactions);
app.method('money-owed-set', mutator(undoable(setMoneyOwed)));
app.method('money-owed-repay', mutator(undoable(repay)));
app.method('money-owed-delete', mutator(undoable(remove)));

async function getAll(): Promise<MoneyOwedEntity[]> {
  return listMoneyOwed();
}

type TransactionSummary = {
  id: string;
  date: string;
  amount: number;
  notes: string | null;
  'payee.name': string | null;
  'account.name': string | null;
};

/** Every record with what the list shows of its transaction. */
async function listWithTransactions(): Promise<MoneyOwedItem[]> {
  const records = await listMoneyOwed();
  if (records.length === 0) return [];
  const { data } = await aqlQuery(
    q('transactions')
      .filter({ id: { $oneof: records.map(({ id }) => id) } })
      .options({ splits: 'all' })
      .select(['id', 'date', 'amount', 'notes', 'payee.name', 'account.name']),
  );
  const byId = new Map(
    (data as TransactionSummary[]).map(row => [row.id, row]),
  );
  return records.flatMap(record => {
    const transaction = byId.get(record.id);
    if (!transaction) return [];
    return [
      {
        ...record,
        date: transaction.date,
        transactionAmount: transaction.amount,
        payee: transaction['payee.name'],
        account: transaction['account.name'],
        notes: transaction.notes,
      },
    ];
  });
}

function isCents(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value);
}

/** Marks a transaction as owed back, or changes what is owed on it. */
async function setMoneyOwed({
  id,
  person,
  amount,
  repaid = 0,
  method = DEFAULT_REPAYMENT_METHOD,
}: Pick<MoneyOwedEntity, 'id' | 'person' | 'amount'> &
  Partial<
    Pick<MoneyOwedEntity, 'repaid' | 'method'>
  >): Promise<MoneyOwedEntity> {
  const name = person.trim().replace(/\s+/g, ' ');
  if (!name) throw new Error('Say who owes it');
  if (!isCents(amount) || amount <= 0) {
    throw new Error('What is owed must be more than 0');
  }
  if (!isCents(repaid) || repaid < 0 || repaid > amount) {
    throw new Error('What was paid back must be between 0 and what is owed');
  }
  if (!(await hasTransaction(id))) throw new Error('No such transaction');

  const existing = await getMoneyOwed(id);
  const record: MoneyOwedEntity = {
    id,
    person: name,
    amount,
    repaid,
    repaid_date:
      repaid === 0
        ? null
        : repaid === existing?.repaid
          ? existing.repaid_date
          : currentDay(),
    method: method?.trim() || null,
  };
  await saveMoneyOwed(record);
  return record;
}

/** Records a repayment: all that is left unless an amount is given. */
async function repay({
  id,
  amount,
  date = currentDay(),
}: {
  id: string;
  amount?: number;
  date?: string;
}): Promise<MoneyOwedEntity> {
  const record = await getMoneyOwed(id);
  if (!record) throw new Error('Nothing is owed on this transaction');
  const left = owedLeft(record);
  const paid = amount ?? left;
  if (!isCents(paid) || paid <= 0) {
    throw new Error('A repayment must be more than 0');
  }
  if (paid > left) throw new Error('That is more than is left to pay back');

  const next = { ...record, repaid: record.repaid + paid, repaid_date: date };
  await updateMoneyOwed({
    id,
    repaid: next.repaid,
    repaid_date: next.repaid_date,
  });
  return next;
}

async function remove({ id }: { id: string }): Promise<string> {
  await deleteMoneyOwed(id);
  return id;
}
