import { afterEach, beforeEach, expect, it } from 'vitest';

import { aqlQuery } from '#server/aql';
import * as db from '#server/db';
import { loadMappings } from '#server/db/mappings';
import { loadRules } from '#server/transactions/transaction-rules';
import { q } from '#shared/query';

import {
  app,
  createSchedule,
  postTransactionForSchedule,
  skipNextDate,
} from './app';

// The day the tests run on is 2017-01-01. Every figure is invented.
const id = 'bill';

beforeEach(async () => {
  await global.emptyDatabase()();
  await loadMappings();
  await loadRules();
  app.startServices();
});

afterEach(() => app.stopServices());

/** A bill due on the 10th, waited on since `start`. */
async function makeBill(start: string, recurs = true) {
  const account = await db.insertAccount({ name: 'Checking', offbudget: 0 });
  await createSchedule({
    schedule: { id },
    conditions: [
      {
        op: 'is',
        field: 'date',
        value: recurs ? { frequency: 'monthly', start } : start,
      },
      { op: 'is', field: 'amount', value: -1000 },
      { op: 'is', field: 'account', value: account },
    ],
  });
  const waiting = await db.first<{ id: string }>(
    'SELECT id FROM schedules_next_date WHERE schedule_id = ?',
    [id],
  );
  const date = Number(start.replaceAll('-', ''));
  await db.update('schedules_next_date', {
    id: waiting?.id,
    local_next_date: date,
    local_next_date_ts: 1,
    base_next_date: date,
    base_next_date_ts: 1,
  });
}

/** The date waited on and the days paid, read from the database. */
async function read() {
  const { data: next } = await aqlQuery(
    q('schedules').filter({ id }).calculate('next_date'),
  );
  const { data } = await aqlQuery(
    q('transactions').filter({ schedule: id }).select(['date', 'amount']),
  );
  return {
    next,
    paid: (data as Array<{ date: string; amount: number }>)
      .map(({ date, amount }) => `${date} ${amount}`)
      .sort(),
  };
}

it('posts the date asked for, not the one still waited on', async () => {
  await makeBill('2017-01-10');
  await postTransactionForSchedule({ id, date: '2017-01-10' });
  await postTransactionForSchedule({ id, date: '2017-02-10' });
  expect((await read()).paid).toEqual(['2017-01-10 -1000', '2017-02-10 -1000']);
});

it('does not post a date twice from a page that is behind', async () => {
  await makeBill('2017-01-10');
  await postTransactionForSchedule({ id, date: '2017-01-10' });
  for (const today of [false, true]) {
    expect(
      await postTransactionForSchedule({ id, date: '2017-01-10', today }),
    ).toEqual({ error: 'date-changed' });
  }
  expect((await read()).paid).toEqual(['2017-01-10 -1000']);
});

it('skips the date asked for when an earlier one is already paid', async () => {
  await makeBill('2016-10-10');
  await postTransactionForSchedule({ id, date: '2016-10-10' });
  expect((await read()).next).toBe('2016-10-10');

  expect(await skipNextDate({ id, date: '2016-11-10' })).toBeUndefined();
  expect((await read()).next).toBe('2016-12-10');
});

it('skips nothing while an earlier date is owed, or twice', async () => {
  await makeBill('2016-10-10');
  expect(await skipNextDate({ id, date: '2016-11-10' })).toEqual({
    error: 'date-changed',
  });
  expect((await read()).next).toBe('2016-10-10');

  await skipNextDate({ id, date: '2016-10-10' });
  expect(await skipNextDate({ id, date: '2016-10-10' })).toEqual({
    error: 'date-changed',
  });
  expect((await read()).next).toBe('2016-11-10');
});

it('does not skip the only date', async () => {
  await makeBill('2017-06-10', false);
  expect(await skipNextDate({ id, date: '2017-06-10' })).toEqual({
    error: 'date-changed',
  });
});

it('does not pay today what is far ahead', async () => {
  await makeBill('2017-06-10');
  expect(
    await postTransactionForSchedule({ id, date: '2017-06-10', today: true }),
  ).toEqual({ error: 'date-changed' });
  expect((await read()).paid).toEqual([]);
});
