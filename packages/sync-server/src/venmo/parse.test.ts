import { describe, expect, it } from 'vitest';

import * as fixtures from './fixtures';
import type { VenmoEmail } from './models';
import { parseVenmoEmail } from './parse';

function event(email: VenmoEmail) {
  const result = parseVenmoEmail(email);
  if (result.outcome !== 'event') {
    throw new Error(`expected an event, got ${JSON.stringify(result)}`);
  }
  return result.event;
}

describe('parseVenmoEmail', () => {
  it('reads a payment from the balance, with its payee, note, amount and ID', () => {
    expect(event(fixtures.paymentSentFromBalance)).toEqual({
      kind: 'payment_sent',
      messageId: 'msg-001',
      receivedAt: '2026-11-03T19:12:00-08:00',
      date: '2026-11-03',
      transactionId: '4100000000000000001',
      cents: 1250n,
      subject: 'You paid Test Person $12.50',
      counterparty: 'Test Person',
      note: 'Test dinner',
      funding: 'balance',
      requestPaid: false,
    });
  });

  it('reads thousands separators exactly, and a bank as the funding', () => {
    expect(event(fixtures.paymentSentFromBank)).toMatchObject({
      kind: 'payment_sent',
      cents: 123456n,
      counterparty: 'Test Shop',
      funding: { kind: 'bank', last4: '1234' },
    });
  });

  it('leaves the funding unknown when the email does not say', () => {
    expect(event(fixtures.paymentSentFundingUnstated)).toMatchObject({
      kind: 'payment_sent',
      funding: null,
    });
  });

  it.each([
    [
      fixtures.paymentReceived,
      { kind: 'payment_received', counterparty: 'Test Person', cents: 2000n },
    ],
    [
      fixtures.requestReceived,
      {
        kind: 'request_received',
        counterparty: 'Test Person',
        cents: 1500n,
        transactionId: null,
      },
    ],
    [
      fixtures.requestSent,
      { kind: 'request_sent', counterparty: 'Test Person', cents: 800n },
    ],
    [
      fixtures.requestPaidByThem,
      {
        kind: 'payment_received',
        counterparty: 'Test Person',
        cents: 800n,
        requestPaid: true,
      },
    ],
    [
      fixtures.requestPaidByYou,
      {
        kind: 'payment_sent',
        counterparty: 'Test Person',
        cents: 1500n,
        requestPaid: true,
        funding: 'balance',
      },
    ],
    [
      fixtures.transferInitiated,
      {
        kind: 'transfer_out',
        status: 'initiated',
        cents: 10000n,
        transactionId: '4100000000000000009',
        destination: { kind: 'bank', last4: '1234' },
        feeCents: null,
      },
    ],
    [
      fixtures.transferCompleted,
      {
        kind: 'transfer_out',
        status: 'completed',
        transactionId: '4100000000000000009',
      },
    ],
    [
      fixtures.instantTransfer,
      {
        kind: 'transfer_out',
        status: 'completed',
        cents: 5000n,
        destination: { kind: 'card', last4: '5678' },
        feeCents: 88n,
      },
    ],
    [
      fixtures.refund,
      { kind: 'refund', counterparty: 'Test Shop', cents: 1250n },
    ],
  ])('reads %#: each template to its event', (email, expected) => {
    expect(event(email)).toMatchObject(expected);
  });

  it('dates an email by its own offset, not by UTC', () => {
    expect(event(fixtures.paymentLateEvening).date).toBe('2026-11-14');
  });

  it('keeps an email without a transaction ID, with no ID', () => {
    expect(event(fixtures.paymentWithoutTransactionId).transactionId).toBe(
      null,
    );
  });

  it('skips mail that is not from Venmo', () => {
    expect(parseVenmoEmail(fixtures.notFromVenmo)).toEqual({
      outcome: 'skipped',
    });
  });

  it.each([
    [fixtures.spoofedSender, 'unverified-sender', null],
    [
      fixtures.unknownTemplate,
      'unknown-template',
      'Test announcement from Venmo',
    ],
    [fixtures.otherCurrency, 'unsupported-currency', null],
    [fixtures.unreadableAmount, 'unreadable-amount', null],
    [fixtures.unreadableDate, 'unreadable-date', null],
    [fixtures.forgedFromVenmo, 'unverified-sender', null],
    [
      fixtures.ambiguousName,
      'ambiguous-template',
      'You paid Test paid you $5.00',
    ],
    [fixtures.injectedTransactionId, 'ambiguous-template', null],
  ] as const)(
    'rejects %#: %s, and keeps the subject only for an unknown template',
    (email, reason, subject) => {
      expect(parseVenmoEmail(email)).toEqual({
        outcome: 'rejected',
        reason,
        messageId: email.messageId,
        subject,
      });
    },
  );

  it('matches the sender on the exact address, and rejects a look-alike', () => {
    expect(
      parseVenmoEmail({
        ...fixtures.paymentReceived,
        from: 'Test Person <VENMO@venmo.com>',
      }).outcome,
    ).toBe('event');
    expect(
      parseVenmoEmail({
        ...fixtures.paymentReceived,
        from: 'venmo@venmo.com.example.com',
      }),
    ).toMatchObject({ outcome: 'rejected', reason: 'unverified-sender' });
  });

  it.each([
    'You paid Test Person requests $5.00',
    "You paid Test Person's $5.00 request paid you $5.00",
  ])('refuses a subject two templates could read: %s', subject => {
    expect(
      parseVenmoEmail({ ...fixtures.paymentReceived, subject }),
    ).toMatchObject({
      outcome: 'rejected',
      reason: 'ambiguous-template',
      subject,
    });
  });

  it.each(['-$5.00', '$0.00', '$0005.00', '$5'])(
    'refuses the amount %s as unreadable',
    amount => {
      expect(
        parseVenmoEmail({
          ...fixtures.paymentReceived,
          subject: `Test Person paid you ${amount}`,
        }),
      ).toMatchObject({ outcome: 'rejected', reason: 'unreadable-amount' });
    },
  );

  it('refuses an oversized message before reading it', () => {
    expect(
      parseVenmoEmail({
        ...fixtures.paymentReceived,
        text: `Note: ${' '.repeat(50_000)}x`,
      }),
    ).toMatchObject({ outcome: 'rejected', reason: 'oversized-message' });
  });

  it('never reads a field from the note, which the other person writes', () => {
    expect(event(fixtures.noteInjectsTransactionId)).toMatchObject({
      kind: 'payment_received',
      transactionId: null,
      note: 'Test hello Transaction ID: 4100000000000000001',
    });
    expect(event(fixtures.noteInjectsFunding)).toMatchObject({
      kind: 'payment_sent',
      funding: null,
      transactionId: '4100000000000000112',
    });
  });

  it('refuses an instant transfer whose fee is not less than its amount', () => {
    expect(
      parseVenmoEmail({
        ...fixtures.instantTransfer,
        text: fixtures.instantTransfer.text.replace('$0.88', '$50.00'),
      }),
    ).toMatchObject({ outcome: 'rejected', reason: 'unreadable-amount' });
  });
});
