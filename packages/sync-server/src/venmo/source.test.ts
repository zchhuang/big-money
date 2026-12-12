import { randomBytes } from 'node:crypto';

import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { runSourceIngestion } from '#financial/ingestion';
import { applyFinancialSchema } from '#financial/schema';
import { createFinancialStore } from '#financial/store';
import { createVault } from '#plaid/vault';
import { addPerson, createOwnerTables } from '#profiles/testing';

import * as fixtures from './fixtures';
import type { VenmoEmail } from './models';
import { venmoEmailSource } from './source';

let db: Database.Database;
let store: ReturnType<typeof createFinancialStore>;

beforeEach(() => {
  cursor = 0;
  db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  createOwnerTables(db);
  addPerson(db, 'user-a', 'profile-a');
  applyFinancialSchema(db);
  store = createFinancialStore(db, createVault(randomBytes(32)), 'profile-a');
});
afterEach(() => db.close());

let cursor = 0;
function ingest(emails: VenmoEmail[], at = ++cursor) {
  const { adapter, report } = venmoEmailSource({
    connectionId: 'mailbox-1',
    emails,
    cursor: at,
    observedAt: '2026-12-01T00:00:00Z',
  });
  return { results: runSourceIngestion(store, adapter), report };
}
function stored() {
  return Object.fromEntries(
    store.transactions().map(t => [
      t.externalId,
      {
        minor: t.amount.minor,
        status: t.status,
        verification: t.verification,
        transfer: t.transferHint ?? false,
        description: t.description,
        date: t.date,
      },
    ]),
  );
}

describe('venmoEmailSource', () => {
  it('turns a mixed inbox into wallet transactions, each from its email', () => {
    const { results } = ingest([
      fixtures.paymentSentFromBalance,
      fixtures.paymentReceived,
      fixtures.refund,
      fixtures.instantTransfer,
      fixtures.notFromVenmo,
    ]);
    expect(results).toMatchObject([{ status: 'ok', created: 5 }]);
    expect(stored()).toEqual({
      'venmo:payment:4100000000000000001': {
        minor: '-1250',
        status: 'posted',
        verification: 'verified',
        transfer: false,
        description: 'Test Person · Test dinner',
        date: '2026-11-03',
      },
      'venmo:payment:4100000000000000004': {
        minor: '2000',
        status: 'posted',
        verification: 'verified',
        transfer: false,
        description: 'Test Person · Test tickets',
        date: '2026-11-06',
      },
      'venmo:refund:4100000000000000012': {
        minor: '1250',
        status: 'posted',
        verification: 'verified',
        transfer: false,
        description: 'Refund from Test Shop',
        date: '2026-11-12',
      },
      'venmo:transfer:4100000000000000011': {
        minor: '-4912',
        status: 'posted',
        verification: 'verified',
        transfer: true,
        description: 'Transfer to card ending in 5678',
        date: '2026-11-11',
      },
      'venmo:transfer:4100000000000000011:fee': {
        minor: '-88',
        status: 'posted',
        verification: 'verified',
        transfer: false,
        description: 'Instant transfer fee',
        date: '2026-11-11',
      },
    });
    const [account] = store.accounts();
    expect(account).toMatchObject({ name: 'Venmo', type: 'wallet' });
  });

  it('keeps where each record came from, but not the email body', () => {
    ingest([fixtures.paymentSentFromBalance]);
    const [saved] = store.history(
      { provider: 'venmo', connectionId: 'mailbox-1' },
      'venmo:payment:4100000000000000001',
    );
    expect(saved.raw).toEqual({
      kind: 'payment_sent',
      parser: 3,
      messageId: 'msg-001',
      receivedAt: '2026-11-03T19:12:00-08:00',
      from: 'Venmo <venmo@venmo.com>',
      subject: 'You paid Test Person $12.50',
    });
  });

  it('adds nothing when the same mail is read again', () => {
    const inbox = [fixtures.paymentSentFromBalance, fixtures.instantTransfer];
    ingest(inbox);
    const { results } = ingest(inbox);
    expect(results).toMatchObject([
      { status: 'ok', created: 0, updated: 0, unchanged: 3 },
    ]);
    expect(store.transactions()).toHaveLength(3);
  });

  it('moves a transfer from pending to posted when its completion arrives', () => {
    ingest([fixtures.transferInitiated]);
    expect(stored()['venmo:transfer:4100000000000000009'].status).toBe(
      'pending',
    );
    ingest([fixtures.transferInitiated, fixtures.transferCompleted]);
    expect(store.transactions()).toHaveLength(1);
    expect(stored()['venmo:transfer:4100000000000000009']).toMatchObject({
      status: 'posted',
      minor: '-10000',
      transfer: true,
    });
  });

  it('reads both emails of one transfer in a single batch as one record', () => {
    ingest([fixtures.transferCompleted, fixtures.transferInitiated]);
    expect(store.transactions()).toHaveLength(1);
    expect(stored()['venmo:transfer:4100000000000000009'].status).toBe(
      'posted',
    );
  });

  it('nets a bank-funded payment to zero in the wallet, with the funding marked as a transfer', () => {
    ingest([fixtures.paymentSentFromBank]);
    const records = stored();
    expect(records['venmo:payment:4100000000000000002']).toMatchObject({
      minor: '-123456',
      transfer: false,
    });
    expect(records['venmo:payment:4100000000000000002:funding']).toMatchObject({
      minor: '123456',
      transfer: true,
      description: 'From bank account ending in 1234',
    });
  });

  it('records a payment with an unstated funding source for review, and says so', () => {
    const { report } = ingest([fixtures.paymentSentFundingUnstated]);
    expect(stored()).toEqual({
      'venmo:payment:4100000000000000003': expect.objectContaining({
        minor: '-500',
        verification: 'unverified',
      }),
    });
    expect(report().warnings).toEqual([
      { messageId: 'msg-003', reason: 'funding-unstated' },
    ]);
  });

  it('keeps a payment without a transaction ID under its email, for review', () => {
    const { report } = ingest([fixtures.paymentWithoutTransactionId]);
    expect(stored()).toEqual({
      'email:msg-013': expect.objectContaining({
        minor: '-300',
        verification: 'unverified',
      }),
    });
    expect(report().warnings).toEqual([
      { messageId: 'msg-013', reason: 'missing-transaction-id' },
    ]);
  });

  it('makes no transaction of a request, and lists it in the report', () => {
    const { report } = ingest([
      fixtures.requestReceived,
      fixtures.requestSent,
      fixtures.requestPaidByYou,
    ]);
    expect(Object.keys(stored())).toEqual([
      'venmo:payment:4100000000000000008',
    ]);
    expect(report().requests).toEqual([
      expect.objectContaining({
        kind: 'request_received',
        messageId: 'msg-005',
      }),
      expect.objectContaining({ kind: 'request_sent', messageId: 'msg-006' }),
    ]);
  });

  it("reports what it rejected, with the senders it trusts and an unknown template's subject", () => {
    const { results, report } = ingest([
      fixtures.paymentReceived,
      fixtures.spoofedSender,
      fixtures.unknownTemplate,
      fixtures.otherCurrency,
      fixtures.notFromVenmo,
    ]);
    expect(results).toMatchObject([
      {
        status: 'ok',
        created: 1,
        rejected: [
          { externalId: 'email:msg-102', reason: 'unverified-sender' },
          { externalId: 'email:msg-103', reason: 'unknown-template' },
          { externalId: 'email:msg-104', reason: 'unsupported-currency' },
        ],
      },
    ]);
    expect(report()).toMatchObject({
      senders: ['venmo@venmo.com'],
      read: 5,
      skipped: 1,
      rejected: [
        { messageId: 'msg-102', reason: 'unverified-sender', subject: null },
        {
          messageId: 'msg-103',
          reason: 'unknown-template',
          subject: 'Test announcement from Venmo',
        },
        { messageId: 'msg-104', reason: 'unsupported-currency', subject: null },
      ],
    });
    expect(store.transactions()).toHaveLength(1);
  });

  it('sends no batch when there is no Venmo mail', () => {
    const { results } = ingest([fixtures.notFromVenmo]);
    expect(results).toEqual([]);
    expect(store.accounts()).toEqual([]);
  });

  it('applies a later read of older mail, since the version follows the mailbox, not the Date header', () => {
    ingest([fixtures.transferInitiated, fixtures.refund]);
    // A spoofed email dated far ahead must not hold the version up either.
    ingest([{ ...fixtures.spoofedSender, receivedAt: '2099-01-01T00:00:00Z' }]);
    const { results } = ingest([fixtures.transferCompleted]);
    expect(results).toMatchObject([{ status: 'ok', updated: 1 }]);
    expect(stored()['venmo:transfer:4100000000000000009'].status).toBe(
      'posted',
    );
  });

  it('reports a read whose only Venmo mail has a bad date, instead of failing it', () => {
    const { results, report } = ingest([fixtures.unreadableDate]);
    expect(results).toMatchObject([
      {
        status: 'ok',
        created: 0,
        rejected: [{ externalId: 'email:msg-106', reason: 'unreadable-date' }],
      },
    ]);
    expect(report().rejected).toEqual([
      { messageId: 'msg-106', reason: 'unreadable-date', subject: null },
    ]);
  });

  it('picks the same email whatever the order, when two share a time', () => {
    const completed = {
      ...fixtures.transferCompleted,
      receivedAt: fixtures.transferInitiated.receivedAt,
    };
    ingest([fixtures.transferInitiated, completed], 1);
    const { results } = ingest([completed, fixtures.transferInitiated], 1);
    expect(results).toMatchObject([{ status: 'ok', unchanged: 1 }]);
    expect(stored()['venmo:transfer:4100000000000000009'].status).toBe(
      'posted',
    );
  });

  it('keeps a fee that only the earlier email of a transfer gave', () => {
    const initiated: VenmoEmail = {
      ...fixtures.instantTransfer,
      messageId: 'msg-201',
      receivedAt: '2026-11-11T16:00:00-08:00',
      subject: 'Your instant transfer of $50.00 has been initiated',
    };
    const completed: VenmoEmail = {
      ...fixtures.instantTransfer,
      text: fixtures.instantTransfer.text
        .split('\n')
        .filter(line => !line.startsWith('Instant transfer fee'))
        .join('\n'),
    };
    ingest([initiated, completed]);
    expect(stored()).toMatchObject({
      'venmo:transfer:4100000000000000011': {
        status: 'posted',
        minor: '-4912',
      },
      'venmo:transfer:4100000000000000011:fee': { minor: '-88' },
    });
  });

  it("keeps a refund that quotes its payment's ID apart from that payment", () => {
    ingest([
      fixtures.paymentSentFromBalance,
      {
        ...fixtures.refund,
        text: 'Transaction ID: 4100000000000000001',
      },
    ]);
    expect(stored()).toMatchObject({
      'venmo:payment:4100000000000000001': { minor: '-1250' },
      'venmo:refund:4100000000000000001': { minor: '1250' },
    });
  });

  it('reads mail again at the same cursor with a newer parser as an update, not a conflict', () => {
    const inbox = [fixtures.paymentReceived];
    // What parser version 1 stored: the payment without a counterparty, at
    // version cursor * 100 + 1.
    const { adapter } = venmoEmailSource({
      connectionId: 'mailbox-1',
      emails: inbox,
      cursor: 7,
      observedAt: '2026-12-01T00:00:00Z',
    });
    runSourceIngestion(store, {
      read: () =>
        adapter.read().map(batch => ({
          ...batch,
          version: 7 * 100 + 1,
          transactions: batch.transactions.map(
            ({ counterparty: _counterparty, ...rest }) => rest,
          ),
        })),
    });
    const { results } = ingest(inbox, 7);
    expect(results).toMatchObject([{ status: 'ok', updated: 1, rejected: [] }]);
    expect(store.transactions()[0].counterparty).toEqual({
      name: 'Test Person',
      kind: 'person',
    });
  });

  it('names the other person of a payment, and the merchant of a refund', () => {
    ingest([
      fixtures.paymentSentFromBank,
      fixtures.paymentReceived,
      fixtures.refund,
      fixtures.transferCompleted,
    ]);
    const counterparties = Object.fromEntries(
      store.transactions().map(t => [t.externalId, t.counterparty ?? null]),
    );
    expect(counterparties).toEqual({
      // Venmo's mail does not tell a business profile from a person.
      'venmo:payment:4100000000000000002': {
        name: 'Test Shop',
        kind: 'person',
      },
      'venmo:payment:4100000000000000004': {
        name: 'Test Person',
        kind: 'person',
      },
      // The same kind as the payment it pays back.
      'venmo:refund:4100000000000000012': {
        name: 'Test Shop',
        kind: 'person',
      },
      // Money moving between the user's own accounts has none.
      'venmo:payment:4100000000000000002:funding': null,
      'venmo:transfer:4100000000000000009': null,
    });
    expect(
      store
        .transactions()
        .filter(t => t.refundHint)
        .map(t => t.externalId),
    ).toEqual(['venmo:refund:4100000000000000012']);
  });

  it.each([-1, 1.5, Number.MAX_SAFE_INTEGER])('refuses the cursor %s', at => {
    expect(() =>
      venmoEmailSource({
        connectionId: 'mailbox-1',
        emails: [],
        cursor: at,
        observedAt: '2026-12-01T00:00:00Z',
      }),
    ).toThrow('invalid-venmo-cursor');
  });

  it('takes the instant fee out of the transfer, so the two legs make the amount', () => {
    ingest([fixtures.instantTransfer]);
    const records = stored();
    expect(
      BigInt(records['venmo:transfer:4100000000000000011'].minor) +
        BigInt(records['venmo:transfer:4100000000000000011:fee'].minor),
    ).toBe(-5000n);
  });

  it('lets no note overwrite a stored payment or invent a funding leg', () => {
    ingest([fixtures.paymentSentFromBalance]);
    ingest([fixtures.noteInjectsTransactionId, fixtures.noteInjectsFunding]);
    const records = stored();
    expect(records['venmo:payment:4100000000000000001']).toMatchObject({
      minor: '-1250',
      description: 'Test Person · Test dinner',
    });
    expect(records['email:msg-111']).toMatchObject({
      minor: '100',
      verification: 'unverified',
    });
    expect(records['venmo:payment:4100000000000000112']).toMatchObject({
      minor: '-200',
      verification: 'unverified',
    });
    expect(records['venmo:payment:4100000000000000112:funding']).toBe(
      undefined,
    );
  });

  it("counts a card-funded payment's funding leg in the wallet, and warns that the card's charge may carry a fee", () => {
    const { report } = ingest([fixtures.paymentSentFromCard]);
    expect(stored()).toMatchObject({
      'venmo:payment:4100000000000000110': {
        minor: '-4000',
        verification: 'verified',
      },
      'venmo:payment:4100000000000000110:funding': {
        minor: '4000',
        verification: 'verified',
        transfer: true,
      },
    });
    expect(report().warnings).toEqual([
      { messageId: 'msg-110', reason: 'card-funding-unverified' },
    ]);
  });
});
