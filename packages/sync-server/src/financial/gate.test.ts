import { randomBytes } from 'node:crypto';

import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { runSourceIngestion } from '#financial/ingestion';
import type { Observation } from '#financial/models';
import { applyFinancialSchema } from '#financial/schema';
import { createFinancialStore } from '#financial/store';
import type { FinancialRecord } from '#plaid/models';
import { applyPlaidSchema } from '#plaid/schema';
import { createPlaidIngestion } from '#plaid/source';
import { createPlaidStore } from '#plaid/store';
import { createVault } from '#plaid/vault';
import { addPerson, createOwnerTables } from '#profiles/testing';
import type { VenmoEmail } from '#venmo/models';
import { venmoEmailSource } from '#venmo/source';

// W2's gate (ROADMAP W2, "Done when"): a bank, a card, Venmo and PayPal,
// imported and replayed without duplicated spending; pending-to-posted
// updates and removals work; balances reconcile. W2.3 slice 3
// (plans/w2-3-history.md, proposal).
//
// One invented month goes through the real sources: Plaid records through
// the Plaid store and its adapter, invented Venmo receipts through the Venmo
// mail source, and PayPal-shaped observations through the generic ingest
// (there is no PayPal source yet, W1.4). The budget's plan is then checked
// against what really happened. Every name, amount and ID is made up.

const BUDGET = 'budget-gate';
const PROFILE = 'profile-gate';
const ITEM = 'item-gate';
const USD = { code: 'USD', scale: 2 };

// What really happened, in hundredths. Spending: groceries 63.20, books
// 27.30 and a lamp 40.00 on Venmo, the card's 1.20 fee on the lamp, and
// 35.00 on PayPal; the 84.50 jacket was refunded. Income: pay 2,000.00 and
// 150.00 a friend sent on Venmo.
const TRUE_SPENDING = -(6320 + 2730 + 4000 + 120 + 3500);
const TRUE_INCOME = 200000 + 15000;
// The checking account started the month at 1,000.00 and the card owing
// 200.00; Venmo held 50.00 at the end (150.00 in, 100.00 cashed out), and
// PayPal nothing.
const CHECKING_START = 100000;
const CARD_START = -20000;
const VENMO_END = 5000;
const PAYPAL_END = 0;
// Plaid's balances at the end of the month, as Plaid reports them (a card's
// debt positive).
const CHECKING_BANK = 288770;
const CARD_BANK_OWED = 154.4;

let db: Database.Database;
let plaid: ReturnType<typeof createPlaidStore>;
let store: ReturnType<typeof createFinancialStore>;
const key = randomBytes(32);
let syncs = 0;

beforeEach(() => {
  db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  createOwnerTables(db);
  addPerson(db, 'user-gate', PROFILE, [BUDGET]);
  applyPlaidSchema(db);
  applyFinancialSchema(db);
  plaid = createPlaidStore(db, key, 'sandbox');
  plaid.saveItem(PROFILE, ITEM, 'access-sandbox-fixture', {});
  store = createFinancialStore(db, createVault(key), PROFILE);
  syncs = 0;
});
afterEach(() => db.close());

// Plaid records, shaped like what the Plaid store keeps (plain JSON, as the
// vault returns it). Plaid's sign: positive is money out.
function account(
  id: string,
  name: string,
  type: 'depository' | 'credit',
  current: number | null,
): FinancialRecord {
  return JSON.parse(
    JSON.stringify({
      kind: 'account',
      id,
      accountId: id,
      data: {
        account_id: id,
        name,
        type,
        subtype: type === 'credit' ? 'credit card' : 'checking',
        balances: {
          current,
          iso_currency_code: 'USD',
          unofficial_currency_code: null,
          last_updated_datetime: '2026-11-30T12:00:00Z',
        },
      },
    }),
  );
}
type Row = {
  id: string;
  account: 'checking' | 'card';
  date: string;
  amount: number;
  name: string;
  category: string;
  merchant?: string;
  pending?: boolean;
  pendingId?: string;
};
function transaction(row: Row): FinancialRecord {
  return JSON.parse(
    JSON.stringify({
      kind: 'transaction',
      id: row.id,
      accountId: row.account,
      data: {
        transaction_id: row.id,
        account_id: row.account,
        date: row.date,
        amount: row.amount,
        name: row.name,
        merchant_name: row.merchant ?? null,
        merchant_entity_id: row.merchant ? `entity-${row.merchant}` : null,
        iso_currency_code: 'USD',
        unofficial_currency_code: null,
        pending: row.pending ?? false,
        pending_transaction_id: row.pendingId ?? null,
        personal_finance_category: {
          primary: row.category.split('_').slice(0, 2).join('_'),
          detailed: row.category,
          confidence_level: 'HIGH',
        },
      },
    }),
  );
}
const posted: Row[] = [
  {
    id: 'pay',
    account: 'checking',
    date: '2026-11-02',
    amount: -2000,
    name: 'FIXTURE EMPLOYER PAYROLL',
    category: 'INCOME_WAGES',
  },
  {
    id: 'card-payment-out',
    account: 'checking',
    date: '2026-11-20',
    amount: 150,
    name: 'PAYMENT TO FIXTURE CARD',
    category: 'LOAN_PAYMENTS_CREDIT_CARD_PAYMENT',
  },
  {
    id: 'card-payment-in',
    account: 'card',
    date: '2026-11-21',
    amount: -150,
    name: 'PAYMENT RECEIVED THANK YOU',
    category: 'LOAN_PAYMENTS_CREDIT_CARD_PAYMENT',
  },
  {
    id: 'jacket',
    account: 'card',
    date: '2026-11-05',
    amount: 84.5,
    name: 'TEST OUTFITTERS',
    category: 'GENERAL_MERCHANDISE_CLOTHING_AND_ACCESSORIES',
    merchant: 'Test Outfitters',
  },
  {
    id: 'jacket-refund',
    account: 'card',
    date: '2026-11-12',
    amount: -84.5,
    name: 'TEST OUTFITTERS REFUND',
    category: 'GENERAL_MERCHANDISE_CLOTHING_AND_ACCESSORIES',
    merchant: 'Test Outfitters',
  },
  // A bank-funded Venmo payment, filed by Plaid as a service (decision 1 of
  // the wallet plan: the wallet's name still links it).
  {
    id: 'venmo-books',
    account: 'checking',
    date: '2026-11-09',
    amount: 27.3,
    name: 'VENMO PAYMENT 0000',
    category: 'GENERAL_SERVICES_OTHER_GENERAL_SERVICES',
  },
  // A card-funded Venmo payment: 40.00 and the card's 1.20 fee.
  {
    id: 'venmo-lamp',
    account: 'card',
    date: '2026-11-15',
    amount: 41.2,
    name: 'VENMO',
    category: 'GENERAL_SERVICES_OTHER_GENERAL_SERVICES',
  },
  {
    id: 'venmo-cashout',
    account: 'checking',
    date: '2026-11-25',
    amount: -100,
    name: 'VENMO CASHOUT',
    category: 'TRANSFER_IN_ACCOUNT_TRANSFER',
  },
  // A PayPal purchase paid from the bank.
  {
    id: 'paypal-store',
    account: 'checking',
    date: '2026-11-18',
    amount: 35,
    name: 'PAYPAL INST XFER',
    category: 'GENERAL_MERCHANDISE_ONLINE_MARKETPLACES',
  },
];
// Groceries arrive pending and post under a new ID; a snack stays pending
// and is then dropped by the card.
const groceriesPending: Row = {
  id: 'groceries-pending',
  account: 'card',
  date: '2026-11-27',
  amount: 63.2,
  name: 'TEST GROCER',
  category: 'FOOD_AND_DRINK_GROCERIES',
  merchant: 'Test Grocer',
  pending: true,
};
const groceriesPosted: Row = {
  ...groceriesPending,
  id: 'groceries',
  date: '2026-11-28',
  pending: false,
  pendingId: 'groceries-pending',
};
const snackPending: Row = {
  id: 'snack-pending',
  account: 'card',
  date: '2026-11-28',
  amount: 9.99,
  name: 'TEST SNACKS',
  category: 'FOOD_AND_DRINK_FAST_FOOD',
  merchant: 'Test Snacks',
  pending: true,
};

// Invented Venmo receipts, in the shape of the parser's fixtures.
function receipt(id: string, date: string, subject: string, lines: string[]) {
  return {
    messageId: `gate-${id}`,
    receivedAt: `${date}T12:00:00-08:00`,
    from: 'Venmo <venmo@venmo.com>',
    subject,
    text: [subject, ...lines].join('\n'),
    authenticated: true,
  } satisfies VenmoEmail;
}
const emails: VenmoEmail[] = [
  receipt('received', '2026-11-01', 'Test Person B paid you $150.00', [
    'Transaction ID: 4100000000000000901',
    'Note: Test tickets',
  ]),
  receipt('books', '2026-11-08', 'You paid Test Books $27.30', [
    'Payment method: Bank account ending in 0000',
    'Transaction ID: 4100000000000000902',
    'Note: Test books',
  ]),
  receipt('lamp', '2026-11-14', 'You paid Test Lamps $40.00', [
    'Payment method: Card ending in 0000',
    'Transaction ID: 4100000000000000903',
    'Note: Test lamp',
  ]),
  receipt(
    'cashout-start',
    '2026-11-23',
    'Your transfer of $100.00 has been initiated',
    [
      'Destination: Bank account ending in 0000',
      'Transfer ID: 4100000000000000904',
    ],
  ),
  receipt(
    'cashout-done',
    '2026-11-25',
    'Your transfer of $100.00 is complete',
    [
      'Destination: Bank account ending in 0000',
      'Transfer ID: 4100000000000000904',
    ],
  ),
];

// PayPal-shaped observations: a 35.00 purchase and its funding from the bank,
// as a wallet source would report them (the Venmo source's shape).
const PAYPAL = { provider: 'paypal', connectionId: 'paypal-gate' };
function paypal(version: number): Observation[] {
  const paypalAccount = store.registerAccount(PAYPAL, 'paypal-wallet', {
    name: 'PayPal',
    type: 'wallet',
    currency: USD,
  });
  const base = {
    accountId: paypalAccount.id,
    sourceAccountId: 'paypal-wallet',
    version,
    observedAt: '2026-11-30T12:00:00Z',
    date: '2026-11-17',
    status: 'posted',
    verification: 'verified',
    raw: { fixture: true },
  } as const;
  return [
    {
      ...base,
      externalId: 'paypal-payment-1',
      amount: { ...USD, minor: '-3500' },
      description: 'Test Store',
    },
    {
      ...base,
      externalId: 'paypal-payment-1:funding',
      amount: { ...USD, minor: '3500' },
      description: 'From bank account',
      transferHint: true,
    },
  ];
}

// One sync: each source read again at a higher version, in the given order.
// The first sync sees the pending rows; later ones see them posted or gone,
// and Plaid's balances.
type SourceName = 'plaid' | 'venmo' | 'paypal';
function sync(order: SourceName[] = ['plaid', 'venmo', 'paypal']) {
  syncs++;
  for (const name of order) {
    if (name === 'plaid') {
      const first = syncs === 1;
      plaid.apply(
        PROFILE,
        ITEM,
        plaid.item(PROFILE, ITEM).revision,
        [
          account(
            'checking',
            'Fixture Checking',
            'depository',
            first ? null : CHECKING_BANK / 100,
          ),
          account(
            'card',
            'Fixture Card',
            'credit',
            first ? null : CARD_BANK_OWED,
          ),
          ...posted.map(transaction),
          ...(first
            ? [transaction(groceriesPending), transaction(snackPending)]
            : [transaction(groceriesPosted)]),
        ],
        first ? [] : ['groceries-pending', 'snack-pending'],
      );
      const result = createPlaidIngestion(db, key, plaid)(PROFILE, ITEM);
      expect(result).toMatchObject({ status: 'ok' });
    } else if (name === 'venmo') {
      const [result] = runSourceIngestion(
        store,
        venmoEmailSource({
          connectionId: 'mailbox-gate',
          emails,
          cursor: syncs,
          observedAt: '2026-11-30T12:00:00Z',
        }).adapter,
      );
      expect(result).toMatchObject({ status: 'ok' });
    } else {
      store.ingest(PAYPAL, paypal(syncs));
    }
  }
  for (const a of store.accounts()) {
    if (!a.actualAccountId) {
      store.mapAccount(a.id, BUDGET, `actual-${a.name}`, null);
    }
  }
  return store.projection(BUDGET, 'USD');
}
type Plan = ReturnType<typeof sync>;

/** The user links each proposed funding match from the review queue. */
function linkFundingProposals() {
  for (const m of store.transferMatches()) {
    if (m.evidence.funding && m.status === 'proposed') {
      store.decideTransfer(BUDGET, m.id, m.revision, { kind: 'link' });
    }
  }
  return store.projection(BUDGET, 'USD');
}

// What the budget would write, as rows: the plan's rows, its openings, and
// the wallet rows its funding matches own.
function rows(plan: Plan) {
  return [
    ...plan.upserts.map(u => ({
      id: u.transaction.imported_id,
      account: u.transaction.account,
      amount: u.transaction.amount,
      description: u.transaction.imported_payee,
      pending: u.transaction.pending,
    })),
    ...(plan.walletRows ?? []).map(w => ({
      id: w.importedId,
      account: w.transaction.account,
      amount: w.transaction.amount,
      description: w.transaction.imported_payee,
      pending: false,
    })),
  ];
}
function inTransfers(plan: Plan) {
  return new Set(
    (plan.transfers ?? []).flatMap(t => [t.out.importedId, t.in.importedId]),
  );
}
function refundInflows(plan: Plan) {
  return new Set((plan.refunds ?? []).map(r => r.inflow.importedId));
}
/** Spent in categories: outflows outside transfers, less linked refunds. */
function spending(plan: Plan) {
  const transfers = inTransfers(plan);
  const refunds = refundInflows(plan);
  return rows(plan)
    .filter(r => !transfers.has(r.id))
    .filter(r => r.amount < 0 || refunds.has(r.id))
    .reduce((sum, r) => sum + r.amount, 0);
}
/** Income: inflows outside transfers that pay nothing back. */
function income(plan: Plan) {
  const transfers = inTransfers(plan);
  const refunds = refundInflows(plan);
  return rows(plan)
    .filter(r => !transfers.has(r.id) && !refunds.has(r.id) && r.amount > 0)
    .reduce((sum, r) => sum + r.amount, 0);
}
function balanceOf(plan: Plan, name: string) {
  return rows(plan)
    .filter(r => r.account === `actual-${name}`)
    .reduce((sum, r) => sum + r.amount, 0);
}
function openingOf(plan: Plan, name: string) {
  return (plan.openings ?? [])
    .filter(o => o.transaction.account === `actual-${name}`)
    .map(o => o.transaction.amount);
}
/** What a replay must not change: every row and every link. */
function shape(plan: Plan) {
  return {
    rows: rows(plan)
      .map(r => [r.account, r.amount, r.description, r.pending].join('|'))
      .sort(),
    transfers: (plan.transfers ?? [])
      .map(t => [t.out.account, t.in.account, t.decidedBy].join('>'))
      .sort(),
    refunds: (plan.refunds ?? []).map(r => r.kind).sort(),
    deletions: plan.deletions.length,
  };
}

describe('W2 gate: a bank, a card, Venmo and PayPal', () => {
  it('counts every movement of money once, and each account ends at its true balance', () => {
    sync();
    sync();
    const plan = linkFundingProposals();

    expect(spending(plan)).toBe(TRUE_SPENDING);
    expect(income(plan)).toBe(TRUE_INCOME);

    // The bank accounts: the opening the plan derives from Plaid's balance
    // is the true start of the month, so no row is missing or doubled.
    expect(openingOf(plan, 'Fixture Checking')).toEqual([CHECKING_START]);
    expect(openingOf(plan, 'Fixture Card')).toEqual([CARD_START]);
    expect(balanceOf(plan, 'Fixture Checking') + CHECKING_START).toBe(
      CHECKING_BANK,
    );
    expect(balanceOf(plan, 'Fixture Card') + CARD_START).toBe(
      -Math.round(CARD_BANK_OWED * 100),
    );
    // The wallets report no balance: their rows must add up to it.
    expect(balanceOf(plan, 'Venmo')).toBe(VENMO_END);
    expect(balanceOf(plan, 'PayPal')).toBe(PAYPAL_END);
  });

  it('writes a pending purchase once when it posts, and drops one the card dropped', () => {
    const first = sync();
    const pending = rows(first).filter(r => r.pending);
    expect(pending.map(r => r.amount).sort((a, b) => a - b)).toEqual([
      -6320, -999,
    ]);

    const plan = sync();
    const groceries = rows(plan).filter(r => r.amount === -6320);
    expect(groceries).toHaveLength(1);
    expect(groceries[0]).toMatchObject({ pending: false });
    // The posted row keeps the pending row's import ID, so the budget
    // updates it in place.
    expect(groceries[0].id).toBe(pending.find(r => r.amount === -6320)?.id);
    expect(rows(plan).some(r => r.amount === -999)).toBe(false);
    expect(plan.deletions.map(d => d.importedId)).toEqual([
      pending.find(r => r.amount === -999)?.id,
    ]);
  });

  it('changes nothing when every source is read again', () => {
    sync();
    sync();
    const before = linkFundingProposals();
    const after = sync();
    expect(shape(after)).toEqual(shape(before));
    expect(spending(after)).toBe(TRUE_SPENDING);
    expect(income(after)).toBe(TRUE_INCOME);
  });

  it('ends the same whichever source is read first', () => {
    const order: SourceName[] = ['venmo', 'paypal', 'plaid'];
    sync(order);
    sync(order);
    const plan = linkFundingProposals();
    expect(spending(plan)).toBe(TRUE_SPENDING);
    expect(income(plan)).toBe(TRUE_INCOME);
    expect(balanceOf(plan, 'Venmo')).toBe(VENMO_END);
    expect(balanceOf(plan, 'PayPal')).toBe(PAYPAL_END);
  });
});
