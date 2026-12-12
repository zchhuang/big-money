import * as db from '#server/db';
import type {
  LedgerAcknowledgement,
  LedgerPlan,
  LedgerPlanValuation,
} from '#types/models';

import { readBankBalanceCheck } from './bank-balance';
import { applyLedgerPlan } from './coordinator';
import { readHeld } from './held';
import { VALUATION_NOTES } from './valuations';

// An investment account's tracking rows (W5.1 M2) against a real test
// budget. Only the sync server is stood in for: it keeps the rows it was
// told about, as the real one does, and sends the plan the server would.

type Row = {
  id: string;
  account: string;
  imported_id: string;
  amount: number;
  date: number;
  notes: string | null;
  category: string | null;
  payee_name: string | null;
  starting_balance_flag: number;
};

function trackingRows(): Promise<Row[]> {
  return db.all<Row>(
    `SELECT t.id, t.account, t.imported_id, t.amount, t.date, t.notes,
            t.category, t.starting_balance_flag, p.name AS payee_name
       FROM v_transactions_internal t
       LEFT JOIN payees p ON p.id = t.payee
      WHERE t.tombstone = 0
      ORDER BY t.imported_id`,
  );
}

const DECEMBER = 'big-money:valuation:brk:2026-12';
const JANUARY = 'big-money:valuation:brk:2027-01';

function broker(account = 'tracking') {
  const openingRows = new Map<string, string>();
  const valuationRows = new Map<string, string>();
  const sent: LedgerAcknowledgement[] = [];
  let months: Array<[string, string, number]> = [
    ['2026-12', '2026-12-15', 937],
    ['2027-01', '2027-01-05', -2500],
  ];
  let opening = 327577;
  return {
    sent,
    valuationRows,
    setMonths(next: typeof months) {
      months = next;
    },
    setOpening(value: number) {
      opening = value;
    },
    plan(): LedgerPlan {
      const valuations: LedgerPlanValuation[] = months.map(
        ([month, date, amount]) => ({
          financialAccountId: 'brk',
          month,
          actualTransactionId: valuationRows.get(month) ?? null,
          transaction: {
            account,
            date,
            amount,
            imported_id: `big-money:valuation:brk:${month}`,
            imported_payee: 'Market value change',
            pending: false,
          },
        }),
      );
      const total = opening + months.reduce((sum, [, , a]) => sum + a, 0);
      return {
        upserts: [],
        deletions: [],
        excluded: [],
        openings: [
          {
            financialAccountId: 'brk',
            tracking: true,
            actualTransactionId: openingRows.get('brk') ?? null,
            transaction: {
              account,
              date: '2026-12-11',
              amount: opening,
              imported_id: 'big-money:opening:brk',
              imported_payee: 'Starting Balance',
              pending: false,
            },
          },
        ],
        valuations,
        balances: [
          {
            account,
            bankBalance: total,
            asOf: '2027-01-05T12:00:00Z',
            unavailable: [],
          },
        ],
      };
    },
    async acknowledge(ack: LedgerAcknowledgement) {
      sent.push(ack);
      for (const o of ack.openings ?? []) {
        openingRows.set(o.financialAccountId, o.actualTransactionId);
      }
      for (const v of ack.valuations ?? []) {
        valuationRows.set(v.month, v.actualTransactionId);
      }
    },
  };
}
function sync(b: ReturnType<typeof broker>) {
  return applyLedgerPlan(b.plan(), ack => b.acknowledge(ack));
}

beforeEach(async () => {
  await global.emptyDatabase()();
  await db.insertAccount({ id: 'tracking', name: 'Brokerage', offbudget: 1 });
  await db.insertAccount({ id: 'checking', name: 'Checking' });
});

describe('valuation rows in an off-budget tracking account', () => {
  it('writes the Starting Balance and one row per month, acknowledges them, and matches the broker', async () => {
    const b = broker();
    const result = await sync(b);

    expect(result.openings).toEqual({ added: 1, updated: 0, held: [] });
    expect(result.valuations).toEqual({ added: 2, updated: 0, held: [] });
    const rows = await trackingRows();
    expect(rows).toEqual([
      expect.objectContaining({
        imported_id: 'big-money:opening:brk',
        amount: 327577,
        date: 20261211,
        category: null,
      }),
      expect.objectContaining({
        imported_id: DECEMBER,
        account: 'tracking',
        amount: 937,
        date: 20261215,
        payee_name: 'Market value change',
        // The caveat is on the row itself until W5.2 imports activity.
        notes: VALUATION_NOTES,
        category: null,
        starting_balance_flag: 0,
      }),
      expect.objectContaining({ imported_id: JANUARY, amount: -2500 }),
    ]);
    expect(b.sent.flatMap(a => a.valuations ?? [])).toEqual([
      {
        financialAccountId: 'brk',
        month: '2026-12',
        actualTransactionId: rows[1].id,
      },
      {
        financialAccountId: 'brk',
        month: '2027-01',
        actualTransactionId: rows[2].id,
      },
    ]);
    expect(result.balances).toEqual([
      expect.objectContaining({
        account: 'tracking',
        bankBalance: 327577 + 937 - 2500,
        budgetBalance: 327577 + 937 - 2500,
        difference: 0,
      }),
    ]);

    // The same plan again writes nothing and sends nothing.
    const sentBefore = b.sent.length;
    const again = await sync(b);
    expect(again.valuations).toEqual({ added: 0, updated: 0, held: [] });
    expect(again.openings).toEqual({ added: 0, updated: 0, held: [] });
    expect(await trackingRows()).toEqual(rows);
    expect(b.sent.slice(sentBefore)).toEqual([]);
  });

  it('follows the broker until the user reconciles a month, and leaves a deleted month deleted', async () => {
    const b = broker();
    await sync(b);
    const [, december, january] = await trackingRows();

    await db.updateTransaction({ id: december.id, reconciled: true });
    await db.deleteTransaction({ id: january.id });
    // The broker revises both months.
    b.setMonths([
      ['2026-12', '2026-12-31', 1200],
      ['2027-01', '2027-01-05', -2000],
    ]);
    const result = await sync(b);

    expect(result.valuations).toEqual({
      added: 0,
      updated: 0,
      held: [
        {
          financialAccountId: 'brk',
          month: '2026-12',
          id: december.id,
          reason: 'locked',
        },
        {
          financialAccountId: 'brk',
          month: '2027-01',
          id: january.id,
          reason: 'deleted-by-user',
        },
      ],
    });
    // Neither is overwritten or brought back.
    expect(await trackingRows()).toEqual([
      expect.objectContaining({ imported_id: 'big-money:opening:brk' }),
      expect.objectContaining({ id: december.id, amount: 937 }),
    ]);
    // The balance check says how far the reconciled month is from the
    // market value: 9.37 written, 12.00 now.
    expect(await readBankBalanceCheck('tracking')).toMatchObject({
      reconciledValuationDifference: 937 - 1200,
      trackingTransfers: 0,
    });
    // The reconciled month is listed in Review; the deleted one, the
    // user's choice, is not.
    expect(await readHeld(b.plan())).toEqual([
      {
        kind: 'valuation',
        reason: 'locked',
        key: 'valuation:brk:2026-12',
        account: 'tracking',
        rowId: december.id,
        bank: {
          date: '2026-12-31',
          amount: 1200,
          pending: false,
          payee: 'Market value change',
        },
        budget: { date: '2026-12-15', amount: 937, pending: false },
      },
    ]);

    // Unreconciled, it follows the broker again.
    await db.updateTransaction({ id: december.id, reconciled: false });
    const after = await sync(b);
    expect(after.valuations).toMatchObject({ added: 0, updated: 1 });
    expect(await trackingRows()).toContainEqual(
      expect.objectContaining({
        id: december.id,
        amount: 1200,
        date: 20261231,
      }),
    );
  });

  it('waits for a month another device wrote instead of offering an adjustment', async () => {
    const b = broker();
    b.valuationRows.set('2026-12', 'row-on-other-device');
    const result = await sync(b);

    expect(result.valuations.held).toEqual([
      {
        financialAccountId: 'brk',
        month: '2026-12',
        id: 'row-on-other-device',
        reason: 'missing-row',
      },
    ]);
    expect((await trackingRows()).map(r => r.imported_id)).not.toContain(
      DECEMBER,
    );
    expect(await readBankBalanceCheck('tracking')).toMatchObject({
      difference: -937,
      openingWaiting: false,
      valuationWaiting: true,
    });
    expect(await readHeld(b.plan())).toEqual([
      expect.objectContaining({
        kind: 'valuation',
        reason: 'missing-row',
        key: 'valuation:brk:2026-12',
        rowId: null,
      }),
    ]);

    // Once the other device's row arrives, the check no longer waits.
    await db.insertTransaction({
      account: 'tracking',
      amount: 937,
      date: '2026-12-15',
      imported_id: DECEMBER,
    });
    expect(await readBankBalanceCheck('tracking')).toMatchObject({
      difference: 0,
      valuationWaiting: false,
    });
  });
});

describe('a tracking account with more than market value in it', () => {
  it('holds a month whose value is incomplete, neither writing nor changing it', async () => {
    const b = broker();
    await sync(b);
    const [, december] = await trackingRows();
    // January's read has a holding with no price.
    const plan = b.plan();
    const result = await applyLedgerPlan(
      {
        ...plan,
        valuations: plan.valuations?.map(v =>
          v.month === '2027-01' ? { ...v, incomplete: true } : v,
        ),
      },
      ack => b.acknowledge(ack),
    );
    expect(result.valuations.held).toEqual([
      {
        financialAccountId: 'brk',
        month: '2027-01',
        id: expect.any(String),
        reason: 'value-incomplete',
      },
    ]);
    expect((await trackingRows()).map(r => [r.imported_id, r.amount])).toEqual([
      ['big-money:opening:brk', 327577],
      [DECEMBER, december.amount],
      [JANUARY, -2500],
    ]);
  });

  it('counts a transfer from checking in the balance check', async () => {
    const b = broker();
    await sync(b);
    await db.insertTransaction({
      account: 'tracking',
      amount: 50000,
      date: '2027-01-10',
    });
    expect(await readBankBalanceCheck('tracking')).toMatchObject({
      difference: 50000,
      trackingTransfers: 1,
      reconciledValuationDifference: 0,
    });
  });
});

describe('an investment account mapped to an on-budget account', () => {
  it('writes none of its value, compares no balance, and lists why', async () => {
    const b = broker('checking');
    const result = await sync(b);

    expect(result.openings).toEqual({
      added: 0,
      updated: 0,
      held: [{ financialAccountId: 'brk', id: null, reason: 'on-budget' }],
    });
    // Held once, on the opening, not once a month.
    expect(result.valuations).toEqual({ added: 0, updated: 0, held: [] });
    expect(await trackingRows()).toEqual([]);
    expect(b.sent).toEqual([]);
    // No adjustment is offered: the value would count as income.
    expect(result.balances).toEqual([
      expect.objectContaining({
        account: 'checking',
        bankBalance: null,
        difference: null,
        unavailable: [{ financialAccountId: 'brk', reason: 'on-budget' }],
      }),
    ]);
    expect(await readBankBalanceCheck('checking')).toMatchObject({
      bankBalance: null,
      difference: null,
    });
    expect(
      (await readHeld(b.plan())).map(h => [h.kind, h.key, h.reason]),
    ).toEqual([['opening', 'opening:brk', 'on-budget']]);
  });
});
