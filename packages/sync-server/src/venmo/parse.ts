// Turns one decoded Venmo email into an event, or says why it cannot. Pure:
// no storage, no network. Nothing is guessed: an email that matches no known
// template, or an amount that does not read exactly, is rejected.

import { VENMO_SENDERS } from './models';
import type {
  VenmoEmail,
  VenmoEvent,
  VenmoFunding,
  VenmoParseResult,
  VenmoRejectionReason,
} from './models';

const ISO_WITH_OFFSET =
  /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;
// "$1,234.56" or "$12.50": dollars without leading zeros, and exactly two
// cents digits.
const DOLLARS = /^\$(0|[1-9]\d{0,2}(?:,\d{3})+|[1-9]\d*)\.(\d{2})$/;
// An amount in a subject: anything up to a digit, then digits and separators.
// Never a bare word, so "request" cannot be read as an amount.
const AMOUNT = String.raw`(\S*\d[\d,.]*)`;
// Real receipts are short; a longer message is refused before any pattern
// runs on it.
const MAX_SUBJECT = 300;
const MAX_TEXT = 20_000;

class Rejected extends Error {
  constructor(readonly reason: VenmoRejectionReason) {
    super(reason);
  }
}

function senderAddress(from: string) {
  const bracketed = /<([^<>]+)>\s*$/.exec(from);
  return (bracketed ? bracketed[1] : from).trim().toLowerCase();
}

function isVenmoSender(from: string) {
  return (VENMO_SENDERS as readonly string[]).includes(senderAddress(from));
}

/**
 * Exact cents from "$1,234.56". Zero, a sign or a loose format is
 * unreadable; another currency is refused, not converted.
 */
function cents(token: string): bigint {
  const match = DOLLARS.exec(token);
  if (match) {
    const value = BigInt(match[1].replaceAll(',', '') + match[2]);
    if (value > 0n) return value;
  }
  throw new Rejected(
    token.includes('$') ? 'unreadable-amount' : 'unsupported-currency',
  );
}

/**
 * A labelled line's value. A label seen twice is refused: a payer's note
 * with a line break must not be able to supply a second Transaction ID.
 */
function field(text: string, name: string): string | null {
  // Linear: no lazy group before an optional tail.
  const values = [...text.matchAll(new RegExp(`^${name}: ([^\\n]*)$`, 'gm'))];
  if (values.length > 1) throw new Rejected('ambiguous-template');
  return values.length ? values[0][1].trim() : null;
}

function account(value: string | null): VenmoFunding | null {
  if (value === null) return null;
  const bank = /^Bank account ending in (\d{4})$/.exec(value);
  if (bank) return { kind: 'bank', last4: bank[1] };
  const card = /^Card ending in (\d{4})$/.exec(value);
  if (card) return { kind: 'card', last4: card[1] };
  return null;
}

function funding(text: string): VenmoFunding | 'balance' | null {
  const method = field(text, 'Payment method');
  return method === 'Venmo balance' ? 'balance' : account(method);
}

function id(text: string): string | null {
  const transaction = field(text, 'Transaction ID');
  const transfer = field(text, 'Transfer ID');
  if (transaction !== null && transfer !== null) {
    throw new Rejected('ambiguous-template');
  }
  const value = transaction ?? transfer;
  return value !== null && /^\d{1,40}$/.test(value) ? value : null;
}

/**
 * A body split at its Note. The note is written by the other person, and a
 * line break in it could pose as a field the receipt itself lacks, so fields
 * are read only from the lines above it. Everything from "Note: " to the end
 * is the note.
 */
type Body = { fields: string; note: string | null };
function splitBody(text: string): Body {
  const start = /^Note: /m.exec(text);
  if (!start) return { fields: text, note: null };
  const note = text
    .slice(start.index + start[0].length)
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)
    .join(' ');
  return { fields: text.slice(0, start.index), note: note || null };
}

type Common = Pick<
  VenmoEvent,
  'messageId' | 'receivedAt' | 'date' | 'transactionId' | 'subject'
>;

// Each template: its subject pattern, and the event it reads into.
const templates: {
  subject: RegExp;
  read: (match: RegExpExecArray, body: Body, common: Common) => VenmoEvent;
}[] = [
  {
    subject: new RegExp(`^You paid (.+)'s ${AMOUNT} request$`),
    read: (m, body, common) => ({
      ...common,
      kind: 'payment_sent',
      counterparty: m[1],
      cents: cents(m[2]),
      note: body.note,
      funding: funding(body.fields),
      requestPaid: true,
    }),
  },
  {
    subject: new RegExp(`^You paid (.+) ${AMOUNT}$`),
    read: (m, body, common) => ({
      ...common,
      kind: 'payment_sent',
      counterparty: m[1],
      cents: cents(m[2]),
      note: body.note,
      funding: funding(body.fields),
      requestPaid: false,
    }),
  },
  {
    subject: new RegExp(`^(.+) paid your ${AMOUNT} request$`),
    read: (m, body, common) => ({
      ...common,
      kind: 'payment_received',
      counterparty: m[1],
      cents: cents(m[2]),
      note: body.note,
      requestPaid: true,
    }),
  },
  {
    subject: new RegExp(`^(.+) paid you ${AMOUNT}$`),
    read: (m, body, common) => ({
      ...common,
      kind: 'payment_received',
      counterparty: m[1],
      cents: cents(m[2]),
      note: body.note,
      requestPaid: false,
    }),
  },
  {
    subject: new RegExp(`^You requested ${AMOUNT} from (.+)$`),
    read: (m, body, common) => ({
      ...common,
      kind: 'request_sent',
      counterparty: m[2],
      cents: cents(m[1]),
      note: body.note,
    }),
  },
  {
    subject: new RegExp(`^(.+) requests ${AMOUNT}$`),
    read: (m, body, common) => ({
      ...common,
      kind: 'request_received',
      counterparty: m[1],
      cents: cents(m[2]),
      note: body.note,
    }),
  },
  {
    subject: new RegExp(
      `^Your (instant )?transfer of ${AMOUNT} (has been initiated|is complete)$`,
    ),
    read: (m, body, common) => {
      const fee = field(body.fields, 'Instant transfer fee');
      const amount = cents(m[2]);
      const feeCents = fee === null ? null : cents(fee);
      // The fee comes out of the amount, so it must leave something over.
      if (feeCents !== null && feeCents >= amount) {
        throw new Rejected('unreadable-amount');
      }
      return {
        ...common,
        kind: 'transfer_out',
        status: m[3] === 'is complete' ? 'completed' : 'initiated',
        cents: amount,
        destination: account(field(body.fields, 'Destination')),
        feeCents,
      };
    },
  },
  {
    subject: new RegExp(`^You received a refund of ${AMOUNT} from (.+)$`),
    read: (m, _body, common) => ({
      ...common,
      kind: 'refund',
      counterparty: m[2],
      cents: cents(m[1]),
    }),
  },
];

export function parseVenmoEmail(email: VenmoEmail): VenmoParseResult {
  const rejected = (
    reason: VenmoRejectionReason,
    subject: string | null = null,
  ): VenmoParseResult => ({
    outcome: 'rejected',
    reason,
    messageId: email.messageId,
    subject,
  });
  if (!isVenmoSender(email.from)) {
    // Claiming to be Venmo without its address is worth reporting; other
    // mail is simply not ours to read.
    return /venmo/i.test(email.from)
      ? rejected('unverified-sender')
      : { outcome: 'skipped' };
  }
  // The address can be forged; only the transport's DKIM check can say the
  // message really came from Venmo.
  if (!email.authenticated) return rejected('unverified-sender');
  if (email.subject.length > MAX_SUBJECT || email.text.length > MAX_TEXT) {
    return rejected('oversized-message');
  }
  const dated = ISO_WITH_OFFSET.exec(email.receivedAt);
  if (!dated || Number.isNaN(Date.parse(email.receivedAt))) {
    return rejected('unreadable-date');
  }
  const subject = email.subject.trim();
  const matches = templates.flatMap(template => {
    const match = template.subject.exec(subject);
    return match ? [{ template, match }] : [];
  });
  if (matches.length === 0) return rejected('unknown-template', email.subject);
  // A display name can contain another template's words ("You paid Bob paid
  // you $5.00"): when two readings fit, neither is trusted.
  if (matches.length > 1) return rejected('ambiguous-template', email.subject);
  const [{ template, match }] = matches;
  try {
    const body = splitBody(email.text);
    const common: Common = {
      messageId: email.messageId,
      receivedAt: email.receivedAt,
      date: dated[1],
      transactionId: id(body.fields),
      subject: email.subject,
    };
    return { outcome: 'event', event: template.read(match, body, common) };
  } catch (error) {
    if (error instanceof Rejected) return rejected(error.reason);
    throw error;
  }
}
