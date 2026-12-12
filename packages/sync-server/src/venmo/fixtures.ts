// Invented Venmo emails, written by hand for tests. They are not copied from
// any real email, and Venmo's real templates may differ: every name, address,
// amount and ID here is made up. People are "Test Person" and the like;
// addresses other than Venmo's own sender are on example.com.

import type { VenmoEmail } from './models';

const VENMO = 'Venmo <venmo@venmo.com>';

function email(
  messageId: string,
  receivedAt: string,
  subject: string,
  lines: string[],
  from = VENMO,
): VenmoEmail {
  return {
    messageId,
    receivedAt,
    from,
    subject,
    text: lines.join('\n'),
    // Fixtures from Venmo's address stand for mail that passed DKIM.
    authenticated: from === VENMO,
  };
}

export const paymentSentFromBalance = email(
  'msg-001',
  '2026-11-03T19:12:00-08:00',
  'You paid Test Person $12.50',
  [
    'You paid Test Person $12.50',
    'Payment method: Venmo balance',
    'Transaction ID: 4100000000000000001',
    'Note: Test dinner',
  ],
);

export const paymentSentFromBank = email(
  'msg-002',
  '2026-11-04T08:30:00-08:00',
  'You paid Test Shop $1,234.56',
  [
    'You paid Test Shop $1,234.56',
    'Payment method: Bank account ending in 1234',
    'Transaction ID: 4100000000000000002',
    'Note: Test order',
  ],
);

export const paymentSentFundingUnstated = email(
  'msg-003',
  '2026-11-05T12:00:00-08:00',
  'You paid Test Person $5.00',
  [
    'You paid Test Person $5.00',
    'Transaction ID: 4100000000000000003',
    'Note: Test coffee',
  ],
);

export const paymentReceived = email(
  'msg-004',
  '2026-11-06T21:45:00-08:00',
  'Test Person paid you $20.00',
  [
    'Test Person paid you $20.00',
    'Transaction ID: 4100000000000000004',
    'Note: Test tickets',
  ],
);

export const requestReceived = email(
  'msg-005',
  '2026-11-07T10:00:00-08:00',
  'Test Person requests $15.00',
  ['Test Person requests $15.00', 'Note: Test groceries'],
);

export const requestSent = email(
  'msg-006',
  '2026-11-07T10:05:00-08:00',
  'You requested $8.00 from Test Person',
  ['You requested $8.00 from Test Person', 'Note: Test parking'],
);

export const requestPaidByThem = email(
  'msg-007',
  '2026-11-08T09:00:00-08:00',
  'Test Person paid your $8.00 request',
  [
    'Test Person paid your $8.00 request',
    'Transaction ID: 4100000000000000007',
    'Note: Test parking',
  ],
);

export const requestPaidByYou = email(
  'msg-008',
  '2026-11-08T09:30:00-08:00',
  "You paid Test Person's $15.00 request",
  [
    "You paid Test Person's $15.00 request",
    'Payment method: Venmo balance',
    'Transaction ID: 4100000000000000008',
    'Note: Test groceries',
  ],
);

export const transferInitiated = email(
  'msg-009',
  '2026-11-09T07:00:00-08:00',
  'Your transfer of $100.00 has been initiated',
  [
    'Your transfer of $100.00 to your bank has been initiated.',
    'Destination: Bank account ending in 1234',
    'Transfer ID: 4100000000000000009',
  ],
);

export const transferCompleted = email(
  'msg-010',
  '2026-11-10T07:00:00-08:00',
  'Your transfer of $100.00 is complete',
  [
    'Your transfer of $100.00 to your bank is complete.',
    'Destination: Bank account ending in 1234',
    'Transfer ID: 4100000000000000009',
  ],
);

export const instantTransfer = email(
  'msg-011',
  '2026-11-11T16:20:00-08:00',
  'Your instant transfer of $50.00 is complete',
  [
    'Your instant transfer of $50.00 to your bank is complete.',
    'Destination: Card ending in 5678',
    'Instant transfer fee: $0.88',
    'Transfer ID: 4100000000000000011',
  ],
);

export const refund = email(
  'msg-012',
  '2026-11-12T13:00:00-08:00',
  'You received a refund of $12.50 from Test Shop',
  [
    'You received a refund of $12.50 from Test Shop',
    'Transaction ID: 4100000000000000012',
  ],
);

export const paymentWithoutTransactionId = email(
  'msg-013',
  '2026-11-13T18:00:00-08:00',
  'You paid Test Person $3.00',
  [
    'You paid Test Person $3.00',
    'Payment method: Venmo balance',
    'Note: Test snack',
  ],
);

/** Late in the evening west of UTC: already the next day in UTC. */
export const paymentLateEvening = email(
  'msg-014',
  '2026-11-14T23:30:00-08:00',
  'Test Person paid you $7.25',
  ['Test Person paid you $7.25', 'Transaction ID: 4100000000000000014'],
);

export const notFromVenmo = email(
  'msg-101',
  '2026-11-03T09:00:00-08:00',
  'Test newsletter',
  ['Nothing about money.'],
  'Test Sender <news@example.com>',
);

export const spoofedSender = email(
  'msg-102',
  '2026-11-03T09:00:00-08:00',
  'You paid Test Person $999.00',
  [
    'You paid Test Person $999.00',
    'Payment method: Venmo balance',
    'Transaction ID: 4100000000000000102',
  ],
  'Venmo <venmo@example.com>',
);

export const unknownTemplate = email(
  'msg-103',
  '2026-11-03T09:00:00-08:00',
  'Test announcement from Venmo',
  ['Something new happened.'],
);

export const otherCurrency = email(
  'msg-104',
  '2026-11-03T09:00:00-08:00',
  'You paid Test Person €12.50',
  [
    'You paid Test Person €12.50',
    'Payment method: Venmo balance',
    'Transaction ID: 4100000000000000104',
  ],
);

export const unreadableAmount = email(
  'msg-105',
  '2026-11-03T09:00:00-08:00',
  'You paid Test Person $12.5',
  [
    'You paid Test Person $12.5',
    'Payment method: Venmo balance',
    'Transaction ID: 4100000000000000105',
  ],
);

export const unreadableDate = email(
  'msg-106',
  'yesterday',
  'Test Person paid you $1.00',
  ['Test Person paid you $1.00', 'Transaction ID: 4100000000000000106'],
);

/** Venmo's own address, but the transport found no valid DKIM signature. */
export const forgedFromVenmo: VenmoEmail = {
  ...email(
    'msg-107',
    '2026-11-03T09:00:00-08:00',
    'Test Person paid you $500.00',
    ['Test Person paid you $500.00', 'Transaction ID: 4100000000000000107'],
  ),
  authenticated: false,
};

/** A display name made of another template's words. */
export const ambiguousName = email(
  'msg-108',
  '2026-11-03T09:00:00-08:00',
  'You paid Test paid you $5.00',
  ['Transaction ID: 4100000000000000108'],
);

/** A Transaction ID line given twice. */
export const injectedTransactionId = email(
  'msg-109',
  '2026-11-03T09:00:00-08:00',
  'Test Person paid you $1.00',
  [
    'Test Person paid you $1.00',
    'Transaction ID: 4100000000000000001',
    'Transaction ID: 4100000000000000109',
    'Note: Test hello',
  ],
);

/** Paid by card: Venmo may add a fee, so the funding amount is unsure. */
export const paymentSentFromCard = email(
  'msg-110',
  '2026-11-15T12:00:00-08:00',
  'You paid Test Shop $40.00',
  [
    'You paid Test Shop $40.00',
    'Payment method: Card ending in 5678',
    'Transaction ID: 4100000000000000110',
    'Note: Test lamp',
  ],
);

/**
 * The note is written by the other person. Each line break in it can look
 * like a field the receipt itself lacks.
 */
export const noteInjectsTransactionId = email(
  'msg-111',
  '2026-11-16T12:00:00-08:00',
  'Test Person paid you $1.00',
  [
    'Test Person paid you $1.00',
    'Note: Test hello',
    'Transaction ID: 4100000000000000001',
  ],
);
export const noteInjectsFunding = email(
  'msg-112',
  '2026-11-16T12:05:00-08:00',
  'You paid Test Person $2.00',
  [
    'You paid Test Person $2.00',
    'Transaction ID: 4100000000000000112',
    'Note: Test hello',
    'Payment method: Bank account ending in 1234',
  ],
);
