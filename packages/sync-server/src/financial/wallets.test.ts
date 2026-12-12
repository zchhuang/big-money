import { randomBytes } from 'node:crypto';

import Database from 'better-sqlite3';
import { AccountType } from 'plaid/legacy';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { runSourceIngestion } from '#financial/ingestion';
import type { SourceAdapter } from '#financial/models';
import { applyFinancialSchema } from '#financial/schema';
import { createFinancialStore } from '#financial/store';
import { plaidAccount, plaidSourceTransaction } from '#plaid/normalize';
import type {
  PlaidAccountInput,
  PlaidTransactionInput,
} from '#plaid/normalize';
import { createVault } from '#plaid/vault';
import { addPerson, createOwnerTables } from '#profiles/testing';
import * as receipts from '#venmo/fixtures';
import type { VenmoEmail } from '#venmo/models';
import { venmoEmailSource } from '#venmo/source';

// Money between a bank or card and a Venmo wallet, end to end: a Plaid-shaped
// bank and card and invented Venmo receipts go through ingestion into one
// profile, and the budget's plan must count each movement's spending once.
// W2.2 slice 3 (plans/w2-2-wallets.md), milestone 1.

const USD = { code: 'USD', scale: 2 };
const BUDGET = 'budget-wallets';
let db: Database.Database;
let store: ReturnType<typeof createFinancialStore>;

beforeEach(() => {
  db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  createOwnerTables(db);
  addPerson(db, 'user-a', 'profile-a', [BUDGET]);
  applyFinancialSchema(db);
  store = createFinancialStore(db, createVault(randomBytes(32)), 'profile-a');
});
afterEach(() => db.close());

type BankRow = {
  id: string;
  account: 'checking' | 'card';
  date: string;
  /** Plaid's sign: positive is money out. */
  amount: number;
  name: string;
  category: string;
};
function plaidRow(row: BankRow): PlaidTransactionInput {
  return {
    transaction_id: row.id,
    account_id: row.account,
    date: row.date,
    datetime: null,
    amount: row.amount,
    name: row.name,
    merchant_name: null,
    merchant_entity_id: null,
    iso_currency_code: 'USD',
    unofficial_currency_code: null,
    pending: false,
    pending_transaction_id: null,
    personal_finance_category: {
      primary: row.category.split('_').slice(0, 2).join('_'),
      detailed: row.category,
      confidence_level: 'HIGH',
    },
  };
}
// A Plaid-shaped bank: a checking account and a credit card, read in full.
function bank(rows: BankRow[]): SourceAdapter {
  const account = (name: string, type: PlaidAccountInput['type']) =>
    plaidAccount(
      {
        name,
        type,
        balances: { iso_currency_code: 'USD', unofficial_currency_code: null },
      },
      USD,
    );
  return {
    read: () => [
      {
        source: { provider: 'plaid', connectionId: 'item-wallets' },
        version: 1,
        observedAt: '2026-11-20T00:00:00Z',
        accounts: [
          {
            externalId: 'checking',
            definition: account('Fixture Checking', AccountType.Depository),
          },
          {
            externalId: 'card',
            definition: account('Fixture Card', AccountType.Credit),
          },
        ],
        transactions: rows.map(row => ({
          ...plaidSourceTransaction(plaidRow(row), USD),
          sourceAccountId: row.account,
        })),
        coverage: { kind: 'full' },
        rejected: [],
      },
    ],
  };
}
function venmo(emails: VenmoEmail[]): SourceAdapter {
  return venmoEmailSource({
    connectionId: 'mailbox-wallets',
    emails,
    cursor: 1,
    observedAt: '2026-11-20T00:00:00Z',
  }).adapter;
}
function ingest(rows: BankRow[], emails: VenmoEmail[]) {
  for (const result of [
    ...runSourceIngestion(store, bank(rows)),
    ...runSourceIngestion(store, venmo(emails)),
  ]) {
    expect(result).toMatchObject({ status: 'ok' });
  }
  for (const account of store.accounts()) {
    store.mapAccount(account.id, BUDGET, `actual-${account.id}`, null);
  }
  return store.projection(BUDGET, 'USD');
}
// The rows the budget writes that are not linked as transfers between the
// user's accounts: these are what categories and income see.
function outsideTransfers(plan: ReturnType<typeof ingest>) {
  const transferRows = new Set(
    (plan.transfers ?? []).flatMap(t => [t.out.canonicalId, t.in.canonicalId]),
  );
  return plan.upserts
    .filter(u => !transferRows.has(u.canonicalId))
    .map(u => u.transaction.amount);
}
/**
 * What categories count as spent: the outflows outside transfers. An inflow
 * left unlinked (a funding leg) does not offset it; it is income instead.
 */
function spent(plan: ReturnType<typeof ingest>) {
  return outsideTransfers(plan)
    .filter(amount => amount < 0)
    .reduce((sum, amount) => sum + amount, 0);
}
/** Money in outside transfers: what To Budget would count as income. */
function received(plan: ReturnType<typeof ingest>) {
  return outsideTransfers(plan)
    .filter(amount => amount > 0)
    .reduce((sum, amount) => sum + amount, 0);
}
// A bank-funded Venmo payment of 40.00 on each date, as an invented receipt.
function weeklyPayments(dates: string[]) {
  return dates.map((date, i) => ({
    ...receipts.paymentSentFromBank,
    messageId: `msg-weekly-${i}`,
    receivedAt: `${date}T08:30:00-08:00`,
    subject: 'You paid Test Shop $40.00',
    text: [
      'You paid Test Shop $40.00',
      'Payment method: Bank account ending in 1234',
      `Transaction ID: 41000000000000005${i}0`,
      'Note: Test weekly',
    ].join('\n'),
  }));
}
function linkedTransfers(plan: ReturnType<typeof ingest>) {
  const names = new Map(store.accounts().map(a => [`actual-${a.id}`, a.name]));
  return (plan.transfers ?? []).map(t => [
    names.get(t.out.account),
    names.get(t.in.account),
    t.decidedBy,
  ]);
}

describe('money between a bank and a Venmo wallet', () => {
  it('counts a bank-funded Venmo payment once, as the payment', () => {
    const plan = ingest(
      [
        {
          id: 'bank-venmo-1',
          account: 'checking',
          date: '2026-11-05',
          amount: 1234.56,
          name: 'VENMO PAYMENT 1234',
          category: 'TRANSFER_OUT_ACCOUNT_TRANSFER',
        },
      ],
      [receipts.paymentSentFromBank],
    );
    expect(linkedTransfers(plan)).toEqual([
      ['Fixture Checking', 'Venmo', 'automatic'],
    ]);
    expect(spent(plan)).toBe(-123456);
    expect(received(plan)).toBe(0);
  });

  it("links a bank's Venmo debit even when Plaid files it as something else (decision 1)", () => {
    const plan = ingest(
      [
        {
          id: 'bank-venmo-1',
          account: 'checking',
          date: '2026-11-05',
          amount: 1234.56,
          name: 'VENMO PAYMENT 1234',
          category: 'GENERAL_SERVICES_OTHER_GENERAL_SERVICES',
        },
      ],
      [receipts.paymentSentFromBank],
    );
    expect(linkedTransfers(plan)).toEqual([
      ['Fixture Checking', 'Venmo', 'automatic'],
    ]);
    expect(spent(plan)).toBe(-123456);
    expect(received(plan)).toBe(0);
  });

  it('links a Venmo debit that posts a week after the payment (decision 2)', () => {
    const plan = ingest(
      [
        {
          id: 'bank-venmo-1',
          account: 'checking',
          date: '2026-11-11',
          amount: 1234.56,
          name: 'VENMO PAYMENT 1234',
          category: 'TRANSFER_OUT_ACCOUNT_TRANSFER',
        },
      ],
      [receipts.paymentSentFromBank],
    );
    expect(linkedTransfers(plan)).toEqual([
      ['Fixture Checking', 'Venmo', 'automatic'],
    ]);
    expect(spent(plan)).toBe(-123456);
    expect(received(plan)).toBe(0);
  });

  it('keeps a Venmo debit 8 days away apart', () => {
    const late = ingest(
      [
        {
          id: 'bank-venmo-1',
          account: 'checking',
          date: '2026-11-12',
          amount: 1234.56,
          name: 'VENMO PAYMENT 1234',
          category: 'TRANSFER_OUT_ACCOUNT_TRANSFER',
        },
      ],
      [receipts.paymentSentFromBank],
    );
    expect(linkedTransfers(late)).toEqual([]);
  });

  it('does not let Plaid\'s "not a transfer" be overridden by a debit that does not name Venmo', () => {
    const plan = ingest(
      [
        {
          id: 'bank-shop-1',
          account: 'checking',
          date: '2026-11-05',
          amount: 1234.56,
          name: 'TEST FURNITURE CO',
          category: 'GENERAL_MERCHANDISE_FURNITURE',
        },
      ],
      [receipts.paymentSentFromBank],
    );
    expect(linkedTransfers(plan)).toEqual([]);
  });

  it('counts a standard cash-out as no spending', () => {
    const plan = ingest(
      [
        {
          id: 'bank-cashout-1',
          account: 'checking',
          date: '2026-11-11',
          amount: -100,
          name: 'VENMO CASHOUT',
          category: 'TRANSFER_IN_ACCOUNT_TRANSFER',
        },
      ],
      [receipts.transferInitiated, receipts.transferCompleted],
    );
    expect(linkedTransfers(plan)).toEqual([
      ['Venmo', 'Fixture Checking', 'automatic'],
    ]);
    expect(spent(plan)).toBe(0);
    expect(received(plan)).toBe(0);
  });

  it("counts an instant cash-out's fee as the only spending", () => {
    const plan = ingest(
      [
        {
          id: 'bank-cashout-2',
          account: 'checking',
          date: '2026-11-11',
          amount: -49.12,
          name: 'VENMO CASHOUT',
          category: 'TRANSFER_IN_ACCOUNT_TRANSFER',
        },
      ],
      [receipts.instantTransfer],
    );
    expect(linkedTransfers(plan)).toEqual([
      ['Venmo', 'Fixture Checking', 'automatic'],
    ]);
    expect(spent(plan)).toBe(-88);
    expect(received(plan)).toBe(0);
  });

  it('counts a payment with no stated funding once, on the bank', () => {
    const plan = ingest(
      [
        {
          id: 'bank-venmo-3',
          account: 'checking',
          date: '2026-11-06',
          amount: 5,
          name: 'VENMO PAYMENT 1234',
          category: 'TRANSFER_OUT_ACCOUNT_TRANSFER',
        },
      ],
      [receipts.paymentSentFundingUnstated],
    );
    expect(spent(plan)).toBe(-500);
    expect(received(plan)).toBe(0);
  });

  it("keeps a card-funded payment's funding leg out of the budget until it is matched", () => {
    const plan = ingest(
      [
        {
          id: 'card-venmo-1',
          account: 'card',
          date: '2026-11-16',
          amount: 41.2,
          name: 'VENMO',
          category: 'TRANSFER_OUT_ACCOUNT_TRANSFER',
        },
      ],
      [receipts.paymentSentFromCard],
    );
    // The leg is unverified: no income appears. The card charge and the
    // payment are both outflows until milestone 2 links them (below).
    expect(linkedTransfers(plan)).toEqual([]);
    expect(received(plan)).toBe(0);
  });

  // Milestone 2's funding match links the charge to the wallet. Until then
  // the card charge (41.20) and the payment (40.00) are both outflows a
  // category sees: this must fail until it does.
  it.fails('counts a card-funded Venmo payment once in categories', () => {
    const plan = ingest(
      [
        {
          id: 'card-venmo-1',
          account: 'card',
          date: '2026-11-16',
          amount: 41.2,
          name: 'VENMO',
          category: 'TRANSFER_OUT_ACCOUNT_TRANSFER',
        },
      ],
      [receipts.paymentSentFromCard],
    );
    expect(spent(plan)).toBe(-4120);
  });

  // A guard: a card's funding leg never links on its own, even to a debit
  // that names Venmo and has its exact amount (a Venmo card bill, a "VENMO *"
  // checkout, a receipt that never arrived).
  it('never links a card-funded payment to a Venmo-named debit of its amount', () => {
    const plan = ingest(
      [
        {
          id: 'bank-venmo-shop',
          account: 'checking',
          date: '2026-11-16',
          amount: 40,
          name: 'VENMO *TEST MERCHANT',
          category: 'TRANSFER_OUT_ACCOUNT_TRANSFER',
        },
      ],
      [receipts.paymentSentFromCard],
    );
    expect(linkedTransfers(plan)).toEqual([]);
  });

  it('links each of a weekly series of equal Venmo payments to its own debit', () => {
    const dates = ['2026-11-02', '2026-11-09', '2026-11-16'];
    const plan = ingest(
      dates.map((date, i) => ({
        id: `bank-weekly-${i}`,
        account: 'checking' as const,
        date: `2026-11-${String(3 + 7 * i).padStart(2, '0')}`,
        amount: 40,
        name: 'VENMO PAYMENT 1234',
        category: 'TRANSFER_OUT_ACCOUNT_TRANSFER',
      })),
      weeklyPayments(dates),
    );
    expect(linkedTransfers(plan)).toEqual(
      dates.map(() => ['Fixture Checking', 'Venmo', 'automatic']),
    );
    expect(spent(plan)).toBe(-12000);
  });

  it('leaves a debit with two payments 6 and 7 days before it to review', () => {
    const plan = ingest(
      [
        {
          id: 'bank-weekly-1',
          account: 'checking',
          date: '2026-11-09',
          amount: 40,
          name: 'VENMO PAYMENT 1234',
          category: 'TRANSFER_OUT_ACCOUNT_TRANSFER',
        },
      ],
      weeklyPayments(['2026-11-02', '2026-11-03']),
    );
    expect(linkedTransfers(plan)).toEqual([]);
  });

  it('uses days 6 and 7 only when neither side has a nearer candidate', () => {
    // A debit 6 days after one payment, and 1 day after another of the same
    // amount: the near pair links, and the far payment stays apart.
    const plan = ingest(
      [
        {
          id: 'bank-weekly-1',
          account: 'checking',
          date: '2026-11-09',
          amount: 40,
          name: 'VENMO PAYMENT 1234',
          category: 'TRANSFER_OUT_ACCOUNT_TRANSFER',
        },
      ],
      weeklyPayments(['2026-11-03', '2026-11-08']),
    );
    expect(linkedTransfers(plan)).toEqual([
      ['Fixture Checking', 'Venmo', 'automatic'],
    ]);
    const [link] = plan.transfers ?? [];
    expect(
      store.transactions().find(t => t.id === link.in.canonicalId)?.date,
    ).toBe('2026-11-08');
  });
});
