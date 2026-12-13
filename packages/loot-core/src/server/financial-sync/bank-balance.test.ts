import * as db from '#server/db';
import type {
  LedgerPlan,
  LedgerPlanBalance,
  PlannedTransaction,
} from '#types/models';

import { readBankBalanceCheck } from './bank-balance';
import { applyLedgerPlan } from './coordinator';

// Integration tests against a real test budget; the plans are what the sync
// server would return.

function planned(patch: Partial<PlannedTransaction> = {}): PlannedTransaction {
  return {
    account: 'checking',
    date: '2026-11-10',
    amount: -1299,
    imported_id: 'big-money:cafe',
    imported_payee: 'Fixture Cafe',
    pending: false,
    ...patch,
  };
}

function balance(patch: Partial<LedgerPlanBalance> = {}): LedgerPlanBalance {
  return {
    account: 'checking',
    bankBalance: 50000,
    asOf: '2026-11-12T10:00:00.000Z',
    unavailable: [],
    ...patch,
  };
}

function plan(patch: Partial<LedgerPlan> = {}): LedgerPlan {
  return {
    upserts: [
      {
        canonicalId: 'cafe',
        actualTransactionId: null,
        transaction: planned(),
      },
    ],
    deletions: [],
    excluded: [],
    ...patch,
  };
}

function sync(p: LedgerPlan) {
  // Acknowledgements are covered by the coordinator tests.
  return applyLedgerPlan(p, () => Promise.resolve());
}

async function lastBankBalance(id: string) {
  const account = await db.first<{ balance_current: number | null }>(
    'SELECT balance_current FROM accounts WHERE id = ?',
    [id],
  );
  return account?.balance_current;
}

beforeEach(async () => {
  await global.emptyDatabase()();
  await db.insertAccount({ id: 'checking', name: 'Checking' });
  await db.insertAccount({ id: 'savings', name: 'Savings' });
});

describe('readBankBalanceCheck', () => {
  it('has nothing for an account no sync has compared with a bank', async () => {
    await sync(plan({ balances: [balance()] }));

    expect(await readBankBalanceCheck('savings')).toBeNull();
  });

  it('keeps the bank balance from the last sync and compares it with the budget as it changes', async () => {
    await sync(plan({ balances: [balance()] }));

    expect(await readBankBalanceCheck('checking')).toEqual({
      account: 'checking',
      bankBalance: 50000,
      asOf: '2026-11-12T10:00:00.000Z',
      unavailable: [],
      budgetBalance: -1299,
      pending: 0,
      difference: -51299,
      openingFollows: false,
      openingWaiting: false,
      valuationWaiting: false,
      // Not a tracking account (W5.1).
      trackingTransfers: 0,
      reconciledValuationDifference: 0,
    });
    // Actual's reconcile offers it as the last balance from the bank.
    expect(await lastBankBalance('checking')).toBe(50000);

    // A row the user adds counts at once, without another sync; a pending
    // one is reported apart.
    await db.insertTransaction({
      id: 'own',
      account: 'checking',
      date: '2026-11-11',
      amount: 51299,
    });
    await db.insertTransaction({
      id: 'waiting',
      account: 'checking',
      date: '2026-11-12',
      amount: -500,
      pending: true,
    });
    expect(await readBankBalanceCheck('checking')).toMatchObject({
      budgetBalance: 50000,
      pending: -500,
      difference: 0,
    });
  });

  it('says the Starting Balance follows the bank until the user reconciles it', async () => {
    await sync(
      plan({
        openings: [
          {
            financialAccountId: 'bank-1',
            actualTransactionId: null,
            transaction: planned({
              date: '2026-11-01',
              amount: 51299,
              imported_id: 'big-money:opening:bank-1',
              imported_payee: 'Starting Balance',
            }),
          },
        ],
        balances: [balance()],
      }),
    );
    expect(await readBankBalanceCheck('checking')).toMatchObject({
      difference: 0,
      openingFollows: true,
    });

    const opening = await db.first<{ id: string }>(
      "SELECT id FROM v_transactions_internal WHERE imported_id = 'big-money:opening:bank-1'",
    );
    await db.updateTransaction({ id: opening!.id, reconciled: true });
    expect(await readBankBalanceCheck('checking')).toMatchObject({
      openingFollows: false,
    });

    await db.updateTransaction({ id: opening!.id, reconciled: false });
    await db.deleteTransaction({ id: opening!.id });
    expect(await readBankBalanceCheck('checking')).toMatchObject({
      openingFollows: false,
    });
  });

  it('waits while another device has written the Starting Balance this budget has not received yet', async () => {
    const opening = {
      financialAccountId: 'bank-1',
      // Acknowledged by the device that wrote it; not in this copy yet.
      actualTransactionId: 'row-from-other-device',
      transaction: planned({
        date: '2026-11-01',
        amount: 51299,
        imported_id: 'big-money:opening:bank-1',
        imported_payee: 'Starting Balance',
      }),
    };
    await sync(plan({ openings: [opening], balances: [balance()] }));

    expect(await readBankBalanceCheck('checking')).toMatchObject({
      difference: -51299,
      openingFollows: false,
      openingWaiting: true,
    });

    // Once the other device's row arrives it follows the bank, and the next
    // sync no longer waits.
    await db.insertTransaction({
      id: 'row-from-other-device',
      account: 'checking',
      date: '2026-11-01',
      amount: 51299,
      imported_id: 'big-money:opening:bank-1',
      cleared: true,
    });
    expect(await readBankBalanceCheck('checking')).toMatchObject({
      difference: 0,
      openingFollows: true,
      openingWaiting: false,
    });
    await sync(plan({ openings: [opening], balances: [balance()] }));
    expect(await readBankBalanceCheck('checking')).toMatchObject({
      openingFollows: true,
      openingWaiting: false,
    });
  });

  it('compares a card or loan, whose bank balance is negative', async () => {
    await sync(
      plan({
        balances: [balance({ bankBalance: -25000 })],
      }),
    );
    expect(await readBankBalanceCheck('checking')).toMatchObject({
      bankBalance: -25000,
      budgetBalance: -1299,
      difference: 23701,
    });
    expect(await lastBankBalance('checking')).toBe(-25000);
  });

  it('records why the bank balance is unknown and stops offering an old one', async () => {
    await sync(plan({ balances: [balance()] }));
    await sync(
      plan({
        balances: [
          balance({
            bankBalance: null,
            asOf: null,
            unavailable: [
              { financialAccountId: 'bank-1', reason: 'balance-unknown' },
            ],
          }),
        ],
      }),
    );

    expect(await readBankBalanceCheck('checking')).toMatchObject({
      bankBalance: null,
      asOf: null,
      unavailable: [
        { financialAccountId: 'bank-1', reason: 'balance-unknown' },
      ],
      budgetBalance: -1299,
      difference: null,
    });
    expect(await lastBankBalance('checking')).toBeNull();
  });

  it('forgets an account the plan no longer compares, and keeps every one when an older server sends no balances', async () => {
    await sync(
      plan({
        balances: [
          balance(),
          balance({ account: 'savings', bankBalance: 7000 }),
        ],
      }),
    );
    // Savings was unmapped.
    await sync(plan({ balances: [balance()] }));
    expect(await readBankBalanceCheck('savings')).toBeNull();
    expect(await lastBankBalance('savings')).toBeNull();

    await sync(plan());
    expect(await readBankBalanceCheck('checking')).toMatchObject({
      bankBalance: 50000,
    });
  });
});
