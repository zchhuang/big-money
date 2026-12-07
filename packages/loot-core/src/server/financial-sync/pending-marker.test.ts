import { Timestamp } from '@actual-app/crdt';

import { aqlQuery } from '#server/aql';
import * as db from '#server/db';
import { applyMessages, setSyncingMode } from '#server/sync';
import { q } from '#shared/query';

// Big Money marks bank-pending transactions with the `pending` column that
// every budget already carries (migration 1582384163573) and that Actual
// never reads or writes. It is separate from `cleared`, so a hand-entered
// uncleared transaction is never mistaken for a bank-pending one.

beforeEach(async () => {
  await global.emptyDatabase()();
  await db.insertAccount({ id: 'checking', name: 'Checking' });
});

afterEach(() => {
  setSyncingMode('disabled');
});

async function pendingOf(id: string): Promise<unknown> {
  const { data } = await aqlQuery(
    q('transactions').filter({ id }).select(['id', 'pending']),
  );
  return (data as Array<{ pending: unknown }>)[0]?.pending;
}

describe('pending marker', () => {
  it('defaults to not pending', async () => {
    const id = await db.insertTransaction({
      account: 'checking',
      date: '2026-11-10',
      amount: -1299,
    });

    expect(await pendingOf(id)).toBe(false);
  });

  it('round-trips a pending transaction and clears it on posting', async () => {
    const id = await db.insertTransaction({
      account: 'checking',
      date: '2026-11-10',
      amount: -1299,
      cleared: false,
      pending: true,
    });
    expect(await pendingOf(id)).toBe(true);

    await db.updateTransaction({ id, pending: false, cleared: true });
    expect(await pendingOf(id)).toBe(false);
  });

  it('is independent of the cleared flag', async () => {
    const id = await db.insertTransaction({
      account: 'checking',
      date: '2026-11-10',
      amount: -500,
      cleared: false,
    });

    expect(await pendingOf(id)).toBe(false);
  });

  it('records a sync message so other devices receive the marker', async () => {
    setSyncingMode('offline');
    const id = await db.insertTransaction({
      account: 'checking',
      date: '2026-11-10',
      amount: -1299,
      pending: true,
    });

    const messages = await db.all<db.DbCrdtMessage>(
      "SELECT * FROM messages_crdt WHERE dataset = 'transactions' AND row = ? AND column = 'pending'",
      [id],
    );
    expect(messages).toHaveLength(1);
  });

  it('applies a marker received from another device', async () => {
    const id = await db.insertTransaction({
      account: 'checking',
      date: '2026-11-10',
      amount: -1299,
    });

    setSyncingMode('enabled');
    const timestamp = Timestamp.send();
    if (!timestamp) throw new Error('clock not initialized');
    await applyMessages([
      {
        dataset: 'transactions',
        row: id,
        column: 'pending',
        value: 1,
        timestamp,
      },
    ]);

    expect(await pendingOf(id)).toBe(true);
  });
});
