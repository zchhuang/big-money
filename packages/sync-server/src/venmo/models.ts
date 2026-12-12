// Venmo from email: the decoded message the parser reads, the events it
// recognizes, and what it reports. No Gmail and no storage here.

/**
 * One email, already decoded by whatever fetched it (the Gmail transport
 * later): headers as text, the plain-text body, no MIME.
 */
export type VenmoEmail = {
  /** The mailbox's own message ID (Gmail's), for provenance. */
  messageId: string;
  /** The `Date` header as ISO 8601 with its own offset. */
  receivedAt: string;
  /** The `From` header, display name included. */
  from: string;
  subject: string;
  text: string;
  /**
   * The transport's verdict that the message passed DKIM for Venmo's domain.
   * A `From` address alone can be forged.
   */
  authenticated: boolean;
};

/**
 * The addresses Venmo sends receipts from. Matched exactly on the address
 * part of `From`; a display name alone proves nothing. Check this list
 * against real mail with the user before a connector ships.
 */
export const VENMO_SENDERS = ['venmo@venmo.com'] as const;

export type VenmoFunding = { kind: 'bank' | 'card'; last4: string };

type Common = {
  messageId: string;
  receivedAt: string;
  /** Calendar date of the email in its own offset. */
  date: string;
  /** Venmo's transaction ID; null when the email gave none. */
  transactionId: string | null;
  /** Exact amount in cents, always positive; the event says the direction. */
  cents: bigint;
  subject: string;
};

export type VenmoEvent =
  | (Common & {
      kind: 'payment_sent';
      counterparty: string;
      note: string | null;
      /** How it was paid; null when the email did not say. */
      funding: VenmoFunding | 'balance' | null;
      requestPaid: boolean;
    })
  | (Common & {
      kind: 'payment_received';
      counterparty: string;
      note: string | null;
      requestPaid: boolean;
    })
  | (Common & {
      kind: 'request_sent' | 'request_received';
      counterparty: string;
      note: string | null;
    })
  | (Common & {
      kind: 'transfer_out';
      status: 'initiated' | 'completed';
      destination: VenmoFunding | null;
      /** An instant transfer's fee, in cents; null for a standard one. */
      feeCents: bigint | null;
    })
  | (Common & { kind: 'refund'; counterparty: string });

/** Why an email from Venmo, or claiming to be, was not turned into an event. */
export type VenmoRejectionReason =
  | 'unverified-sender'
  | 'unknown-template'
  | 'ambiguous-template'
  | 'oversized-message'
  | 'unsupported-currency'
  | 'unreadable-amount'
  | 'unreadable-date';

export type VenmoParseResult =
  | { outcome: 'event'; event: VenmoEvent }
  /** Not from Venmo and not pretending to be: not ours to read. */
  | { outcome: 'skipped' }
  | {
      outcome: 'rejected';
      reason: VenmoRejectionReason;
      messageId: string;
      /** Kept for an unknown or ambiguous template, so it can be recognized. */
      subject: string | null;
    };
