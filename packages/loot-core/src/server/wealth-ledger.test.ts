import { readChanges, readWealthLedger } from '#shared/wealth/readLedger';

import { aqlQuery } from './aql';
import * as db from './db';

beforeEach(() => global.emptyDatabase()());

const reader = { query: aqlQuery, checkBalance: async () => null };

async function pay(
  account: string,
  date: string,
  amount: number,
  patch: Record<string, unknown> = {},
) {
  return db.insertTransaction({ account, date, amount, ...patch });
}

describe('the wealth ledger, read from a budget', () => {
  it('adds up each day, and leaves out what is after today', async () => {
    const checking = await db.insertAccount({ name: 'Checking' });
    const savings = await db.insertAccount({ name: 'Savings' });
    await pay(checking, '2026-12-01', 10000, { starting_balance_flag: true });
    await pay(checking, '2026-12-02', -1500);
    await pay(checking, '2026-12-02', -500);
    await pay(checking, '2026-12-20', -9900);
    const out = await pay(checking, '2026-12-03', -2000);
    const into = await pay(savings, '2026-12-03', 2000, { transfer_id: out });
    await db.updateTransaction({ id: out, transfer_id: into });

    const ledger = await readWealthLedger(
      reader,
      [checking, savings],
      '2026-12-16',
    );
    expect(ledger.totals).toHaveLength(4);
    expect(ledger.totals).toEqual(
      expect.arrayContaining([
        { account: checking, date: '2026-12-01', amount: 10000 },
        { account: checking, date: '2026-12-02', amount: -2000 },
        { account: checking, date: '2026-12-03', amount: -2000 },
        { account: savings, date: '2026-12-03', amount: 2000 },
      ]),
    );
    expect(ledger.startingRows).toMatchObject([
      { account: checking, date: '2026-12-01', amount: 10000 },
    ]);
    expect(ledger.transfers.map(({ id }) => id).sort()).toEqual(
      [out, into].sort(),
    );
    expect(ledger.checks).toEqual({ [checking]: null, [savings]: null });

    // A move between accounts is no change, and the first day is left out.
    const changes = await readChanges(reader, '2026-12-01', '2026-12-16');
    expect(changes.map(({ amount }) => amount)).toEqual(
      expect.arrayContaining([-1500, -500]),
    );
    expect(changes).toHaveLength(2);
  });

  // The server dates them by the UTC day: in an American evening, that is
  // already tomorrow here.
  it('counts what the bank wrote for tomorrow as today', async () => {
    const brokerage = await db.insertAccount({ name: 'Brokerage' });
    await pay(brokerage, '2026-12-17', 500000, {
      starting_balance_flag: true,
      imported_id: 'big-money:opening:invented-1',
    });
    await pay(brokerage, '2026-12-17', 2500, {
      imported_id: 'big-money:valuation:invented-1:2026-12',
    });
    // Planned by a person for tomorrow: not yet.
    await pay(brokerage, '2026-12-17', -100);
    // Two days ahead is no time zone.
    await pay(brokerage, '2026-12-18', 7, {
      imported_id: 'big-money:valuation:invented-1:2026-12',
    });

    const ledger = await readWealthLedger(reader, [brokerage], '2026-12-16');
    expect(ledger.totals).toEqual([
      { account: brokerage, date: '2026-12-16', amount: 502500 },
    ]);
    expect(ledger.startingRows).toMatchObject([
      { account: brokerage, date: '2026-12-16', amount: 500000 },
    ]);
  });

  it('lists payments as changes, and no move in the market', async () => {
    const brokerage = await db.insertAccount({ name: 'Brokerage' });
    await pay(brokerage, '2026-12-15', 2500, {
      imported_id: 'big-money:valuation:invented-1:2026-12',
    });
    await pay(brokerage, '2026-12-15', -100, {
      imported_id: 'big-money:plaid:invented-2',
    });
    await pay(brokerage, '2026-12-15', -200);

    const changes = await readChanges(reader, '2026-12-01', '2026-12-16');
    expect(changes.map(({ amount }) => amount).sort((a, b) => b - a)).toEqual([
      -100, -200,
    ]);
  });
});
