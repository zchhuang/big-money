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
// Each sync reads both sources again, at a higher version.
let syncs = 0;
const mapped = new Set<string>();

beforeEach(() => {
  syncs = 0;
  mapped.clear();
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
        version: syncs,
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
    cursor: syncs,
    observedAt: '2026-11-20T00:00:00Z',
  }).adapter;
}
function ingest(rows: BankRow[], emails: VenmoEmail[]) {
  syncs++;
  for (const result of [
    ...runSourceIngestion(store, bank(rows)),
    ...runSourceIngestion(store, venmo(emails)),
  ]) {
    expect(result).toMatchObject({ status: 'ok' });
  }
  for (const account of store.accounts()) {
    if (mapped.has(account.id)) continue;
    store.mapAccount(account.id, BUDGET, `actual-${account.id}`, null);
    mapped.add(account.id);
  }
  return store.projection(BUDGET, 'USD');
}
// The rows the budget writes that are not linked as transfers between the
// user's accounts: these are what categories and income see.
function outsideTransfers(plan: ReturnType<typeof ingest>) {
  const transferRows = new Set(
    (plan.transfers ?? []).flatMap(t => [t.out.canonicalId, t.in.canonicalId]),
  );
  const transferImports = new Set(
    (plan.transfers ?? []).flatMap(t => [t.out.importedId, t.in.importedId]),
  );
  return [
    ...plan.upserts
      .filter(u => !transferRows.has(u.canonicalId))
      .map(u => u.transaction.amount),
    // Rows a linked funding match adds to the wallet (milestone 2).
    ...(plan.walletRows ?? [])
      .filter(w => !transferImports.has(w.importedId))
      .map(w => w.transaction.amount),
  ];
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

function cardCharge(amount: number, name = 'VENMO'): BankRow {
  return {
    id: 'card-venmo-1',
    account: 'card',
    date: '2026-11-16',
    amount,
    name,
    category: 'TRANSFER_OUT_ACCOUNT_TRANSFER',
  };
}
function unstatedDebit(name = 'VENMO PAYMENT 1234'): BankRow {
  return {
    id: 'bank-venmo-3',
    account: 'checking',
    date: '2026-11-06',
    amount: 5,
    name,
    category: 'TRANSFER_OUT_ACCOUNT_TRANSFER',
  };
}
function venmoAccountId() {
  const wallet = store.accounts().find(a => a.type === 'wallet');
  expect(wallet).toBeDefined();
  return wallet?.id;
}
/** The one funding match on record. */
function fundingMatch() {
  const found = store.transferMatches().filter(m => m.evidence.funding);
  expect(found).toHaveLength(1);
  return found[0];
}
function decide(
  match: { id: string; revision: number },
  decision: Parameters<typeof store.decideTransfer>[3],
) {
  store.decideTransfer(BUDGET, match.id, match.revision, decision);
  return store.projection(BUDGET, 'USD');
}
function link(match: { id: string; revision: number }) {
  return decide(match, { kind: 'link' });
}
/** The derived wallet rows, by kind and amount. */
function walletRows(plan: ReturnType<typeof ingest>) {
  return (plan.walletRows ?? []).map(w => [w.kind, w.transaction.amount]);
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

  it('counts a card-funded Venmo payment once in categories, once the user matches it', () => {
    ingest([cardCharge(41.2)], [receipts.paymentSentFromCard]);
    const plan = link(fundingMatch());
    expect(spent(plan)).toBe(-4120);
    expect(received(plan)).toBe(0);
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

describe('funding matches (milestone 2)', () => {
  it('lists a proposed unstated match for review with the payment itself and no fee', () => {
    ingest([unstatedDebit()], [receipts.paymentSentFundingUnstated]);
    expect(store.transferReview(BUDGET)).toEqual([
      expect.objectContaining({
        funding: {
          kind: 'unstated',
          fee: { code: 'USD', scale: 2, minor: '0' },
          wallet: expect.objectContaining({ amount: 500 }),
        },
      }),
    ]);
  });

  it('lists a proposed card match for review with the fee and the wallet payment, and not once the user links it', () => {
    ingest([cardCharge(41.2)], [receipts.paymentSentFromCard]);
    const match = fundingMatch();
    expect(store.transferReview(BUDGET)).toEqual([
      expect.objectContaining({
        matchId: match.id,
        status: 'proposed',
        out: expect.objectContaining({
          importedId: `big-money:${match.outTransactionId}`,
        }),
        in: expect.objectContaining({
          importedId: `big-money:funding:${match.id}`,
          actualTransactionId: null,
        }),
        funding: {
          kind: 'card',
          fee: { code: 'USD', scale: 2, minor: '120' },
          wallet: {
            date: '2026-11-15',
            amount: 4000,
            description: expect.stringContaining('Test Shop'),
          },
        },
      }),
    ]);
    link(match);
    expect(store.transferReview(BUDGET)).toEqual([]);
  });

  it('proposes, never links, a card charge with a fee for a card-funded payment', () => {
    const plan = ingest([cardCharge(41.2)], [receipts.paymentSentFromCard]);
    const match = fundingMatch();
    expect(match).toMatchObject({ status: 'proposed', decidedBy: 'automatic' });
    expect(match.evidence.funding).toEqual({
      kind: 'card',
      fee: { code: 'USD', scale: 2, minor: '120' },
    });
    // Nothing changes in the budget until the user matches it.
    expect(linkedTransfers(plan)).toEqual([]);
    expect(walletRows(plan)).toEqual([]);
  });

  it('links the card charge to a funding leg of the same amount, and adds the fee to the wallet', () => {
    ingest([cardCharge(41.2)], [receipts.paymentSentFromCard]);
    const match = fundingMatch();
    const plan = link(match);
    expect(linkedTransfers(plan)).toEqual([['Fixture Card', 'Venmo', 'user']]);
    const [transfer] = plan.transfers ?? [];
    expect(transfer.in.importedId).toBe(`big-money:funding:${match.id}`);
    expect(transfer.funding).toEqual({
      kind: 'card',
      fee: { code: 'USD', scale: 2, minor: '120' },
    });
    expect(walletRows(plan)).toEqual([
      ['funding', 4120],
      ['fee', -120],
    ]);
    // The source's own unverified leg is never written.
    const leg = store
      .transactions()
      .find(t => t.externalId.endsWith(':funding'));
    expect(plan.upserts.map(u => u.canonicalId)).not.toContain(leg?.id);
  });

  it.each([
    ['no fee', 40, false, 'VENMO'],
    ['3% and a cent', 41.21, true, 'VENMO'],
    ['more than 3% and a cent', 41.22, false, 'VENMO'],
    ['a charge that does not name Venmo', 41.2, false, 'TEST SHOP'],
  ])('matches a card charge with %s', (_name, amount, matched, name) => {
    ingest([cardCharge(amount, name)], [receipts.paymentSentFromCard]);
    expect(
      store.transferMatches().filter(m => m.evidence.funding),
    ).toHaveLength(matched ? 1 : 0);
  });

  it('proposes a Venmo debit for a payment that does not say how it was paid, and adds the payment once matched', () => {
    ingest([unstatedDebit()], [receipts.paymentSentFundingUnstated]);
    const match = fundingMatch();
    expect(match).toMatchObject({ status: 'proposed' });
    expect(match.evidence.funding).toEqual({
      kind: 'unstated',
      fee: { code: 'USD', scale: 2, minor: '0' },
    });
    const plan = link(match);
    expect(linkedTransfers(plan)).toEqual([
      ['Fixture Checking', 'Venmo', 'user'],
    ]);
    expect(walletRows(plan)).toEqual([
      ['funding', 500],
      ['payment', -500],
    ]);
    // Once: the payment, not the bank's debit too.
    expect(spent(plan)).toBe(-500);
    expect(received(plan)).toBe(0);
  });

  it('does not propose a debit that does not name Venmo for an unstated payment', () => {
    ingest(
      [unstatedDebit('TEST COFFEE')],
      [receipts.paymentSentFundingUnstated],
    );
    expect(store.transferMatches().filter(m => m.evidence.funding)).toEqual([]);
  });

  it('keeps the derived rows as they are when the sources are read again', () => {
    ingest([cardCharge(41.2)], [receipts.paymentSentFromCard]);
    const before = link(fundingMatch());
    const after = ingest([cardCharge(41.2)], [receipts.paymentSentFromCard]);
    expect(after.walletRows).toEqual(before.walletRows);
    expect(after.transfers).toEqual(before.transfers);
    expect(store.transferMatches()).toHaveLength(1);
  });

  it('takes the derived rows away on Undo, and puts them back on redo', () => {
    ingest([cardCharge(41.2)], [receipts.paymentSentFromCard]);
    const proposed = fundingMatch();
    link(proposed);
    const linked = fundingMatch();
    const undone = decide(linked, {
      kind: 'restore',
      status: 'proposed',
      decidedBy: 'automatic',
    });
    expect(walletRows(undone)).toEqual([]);
    expect(undone.transfers).toEqual([]);
    // The budget is told to undo a link it may have made, on the derived leg.
    expect(undone.unlinks?.map(u => u.in.importedId)).toEqual([
      `big-money:funding:${proposed.id}`,
    ]);
    const relinked = link(fundingMatch());
    expect(walletRows(relinked)).toEqual([
      ['funding', 4120],
      ['fee', -120],
    ]);
  });

  it('never proposes a match the user rejected again', () => {
    ingest([cardCharge(41.2)], [receipts.paymentSentFromCard]);
    const plan = decide(fundingMatch(), { kind: 'reject' });
    expect(walletRows(plan)).toEqual([]);
    const again = ingest([cardCharge(41.2)], [receipts.paymentSentFromCard]);
    expect(fundingMatch()).toMatchObject({ status: 'rejected' });
    expect(walletRows(again)).toEqual([]);
  });

  it('dissolves a linked match when the card charge disappears, and takes its rows away', () => {
    ingest([cardCharge(41.2)], [receipts.paymentSentFromCard]);
    link(fundingMatch());
    const plan = ingest([], [receipts.paymentSentFromCard]);
    expect(fundingMatch()).toMatchObject({ status: 'dissolved' });
    expect(walletRows(plan)).toEqual([]);
    expect(plan.transfers).toEqual([]);
  });

  it('does not propose a card match for a receipt with no transaction ID, whose payment is unverified', () => {
    // Without the ID every row of the receipt is unverified, the payment
    // too: linking would write the charge and the fee but no payment.
    const noId = {
      ...receipts.paymentSentFromCard,
      text: receipts.paymentSentFromCard.text
        .split('\n')
        .filter(line => !line.startsWith('Transaction ID'))
        .join('\n'),
    };
    ingest([cardCharge(41.2)], [noId]);
    expect(store.transferMatches().filter(m => m.evidence.funding)).toEqual([]);
  });

  it('follows an amended card charge: a new fee within the bound, then a charge too far over the payment dissolves the match', () => {
    ingest([cardCharge(41.2)], [receipts.paymentSentFromCard]);
    link(fundingMatch());
    // The wallet's rows: the derived ones plus the payment itself.
    const walletNet = (plan: ReturnType<typeof ingest>) =>
      (plan.walletRows ?? []).reduce(
        (sum, w) => sum + w.transaction.amount,
        0,
      ) +
      plan.upserts
        .filter(u => u.transaction.account === 'actual-' + venmoAccountId())
        .reduce((sum, u) => sum + u.transaction.amount, 0);

    const amended = ingest([cardCharge(41.1)], [receipts.paymentSentFromCard]);
    expect(fundingMatch()).toMatchObject({
      status: 'linked',
      evidence: {
        funding: { kind: 'card', fee: { code: 'USD', scale: 2, minor: '110' } },
      },
    });
    expect(walletRows(amended)).toEqual([
      ['funding', 4110],
      ['fee', -110],
    ]);
    expect(walletNet(amended)).toBe(0);
    expect(spent(amended)).toBe(-4110);

    const tooFar = ingest([cardCharge(45)], [receipts.paymentSentFromCard]);
    expect(fundingMatch()).toMatchObject({
      status: 'dissolved',
      decidedBy: 'source-changed',
    });
    expect(walletRows(tooFar)).toEqual([]);
  });

  // W2.3 slice 1 (plans/w2-3-history.md): a mapping's preview covers the links
  // and derived rows it brings, not only the account's own rows.
  describe('the preview of a mapping', () => {
    function cardAccountId() {
      return store.accounts().find(a => a.type === 'credit_card')?.id;
    }
    it.each([
      ['the wallet', venmoAccountId],
      ['the card', cardAccountId],
    ])(
      'shows the link and wallet rows that mapping %s again brings, and refuses the map once they change',
      (_case, which) => {
        ingest([cardCharge(41.2)], [receipts.paymentSentFromCard]);
        const match = fundingMatch();
        link(match);
        const id = which();
        if (!id) throw new Error('no account');
        store.unmapAccount(id, BUDGET);

        const preview = store.previewMapping(
          id,
          BUDGET,
          'actual-new',
          null,
          'USD',
        );
        expect(preview.transfers.map(t => t.matchId)).toEqual([match.id]);
        expect(
          preview.walletRows.map(w => [w.kind, w.transaction.amount]),
        ).toEqual([
          ['funding', 4120],
          ['fee', -120],
        ]);

        // The card amends the charge before the user confirms: the link and
        // the fee row change, the wallet's own rows do not.
        ingest([cardCharge(41.21)], [receipts.paymentSentFromCard]);
        expect(
          store
            .previewMapping(id, BUDGET, 'actual-new', null, 'USD')
            .walletRows.map(w => [w.kind, w.transaction.amount]),
        ).toEqual([
          ['funding', 4121],
          ['fee', -121],
        ]);
        expect(() =>
          store.mapAccount(id, BUDGET, 'actual-new', null, {
            preview: { revision: preview.revision, budgetCurrency: 'USD' },
          }),
        ).toThrow('financial-preview-changed');
        expect(store.account(id, BUDGET).actualAccountId).toBeNull();
      },
    );
  });
});
