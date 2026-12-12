// Venmo emails as a source for the financial module: parsed events become
// one wallet account's transactions in a SourceBatch. Normalizes only; it
// never writes the ledger (sync-server AGENTS.md).

import type {
  Json,
  SourceAdapter,
  SourceBatch,
  SourceRejection,
  SourceTransaction,
} from '#financial/models';

import { VENMO_SENDERS } from './models';
import type {
  VenmoEmail,
  VenmoEvent,
  VenmoFunding,
  VenmoRejectionReason,
} from './models';
import { parseVenmoEmail } from './parse';

/**
 * Bumped (below 100) whenever the parser or this adapter would read the same
 * email differently; it is folded into the batch version.
 */
export const PARSER_VERSION = 1;
const PROVIDER = 'venmo';
const WALLET = 'venmo-balance';
const USD = { code: 'USD', scale: 2 };

export type VenmoWarning = {
  messageId: string;
  reason: 'missing-transaction-id' | 'funding-unstated';
};

export type VenmoReport = {
  /** The sender addresses trusted as Venmo. */
  senders: readonly string[];
  /** Emails read. */
  read: number;
  /** Emails not from Venmo, and not claiming to be. */
  skipped: number;
  rejected: {
    messageId: string;
    reason: VenmoRejectionReason;
    /** Only for an unknown template, so a new one can be recognized. */
    subject: string | null;
  }[];
  /** Recorded, but as unverified: they need a look. */
  warnings: VenmoWarning[];
  /** Requests move no money, so they make no transaction. */
  requests: VenmoEvent[];
};

function money(cents: bigint, sign: 1 | -1) {
  return { ...USD, minor: (cents * BigInt(sign)).toString() };
}

function describeAccount(account: VenmoFunding) {
  return `${account.kind === 'bank' ? 'bank account' : 'card'} ending in ${account.last4}`;
}

function provenance(event: VenmoEvent, email: VenmoEmail, leg?: string): Json {
  return {
    kind: event.kind,
    parser: PARSER_VERSION,
    messageId: email.messageId,
    receivedAt: email.receivedAt,
    from: email.from,
    subject: email.subject,
    ...(leg ? { leg } : {}),
  };
}

function family(event: VenmoEvent) {
  switch (event.kind) {
    case 'refund':
      return 'refund';
    case 'transfer_out':
      return 'transfer';
    default:
      return 'payment';
  }
}

/**
 * Which of two emails about one record is newer: the later `Date`, then a
 * completed transfer over an initiated one, then the higher message ID, so
 * the choice never depends on the order mail arrives in.
 */
type Rank = [number, number, string];
function rank(event: VenmoEvent): Rank {
  const completed =
    event.kind === 'transfer_out' && event.status === 'completed' ? 1 : 0;
  return [Date.parse(event.receivedAt), completed, event.messageId];
}
function isNewer(a: Rank, b: Rank) {
  if (a[0] !== b[0]) return a[0] > b[0];
  if (a[1] !== b[1]) return a[1] > b[1];
  return a[2] > b[2];
}

/** The wallet transactions one event makes, and anything worth a look. */
function transactions(
  event: VenmoEvent,
  email: VenmoEmail,
): { records: SourceTransaction[]; warnings: VenmoWarning[] } {
  const warnings: VenmoWarning[] = [];
  // The family keeps a refund that quotes its payment's ID from replacing
  // that payment; only a transfer's own emails share a record.
  const externalId = event.transactionId
    ? `venmo:${family(event)}:${event.transactionId}`
    : `email:${event.messageId}`;
  if (!event.transactionId) {
    warnings.push({
      messageId: event.messageId,
      reason: 'missing-transaction-id',
    });
  }
  const base = {
    sourceAccountId: WALLET,
    date: event.date,
    verification: event.transactionId ? 'verified' : 'unverified',
  } as const;
  const withNote = (name: string, note: string | null) =>
    note ? `${name} · ${note}` : name;

  switch (event.kind) {
    case 'payment_sent': {
      if (event.funding === null) {
        warnings.push({
          messageId: event.messageId,
          reason: 'funding-unstated',
        });
      }
      const payment: SourceTransaction = {
        ...base,
        externalId,
        amount: money(event.cents, -1),
        description: withNote(event.counterparty, event.note),
        status: 'posted',
        // Without its funding source, a payment may have come from a bank
        // and be counted twice: it needs a look.
        verification: event.funding === null ? 'unverified' : base.verification,
        raw: provenance(event, email),
      };
      if (event.funding === null || event.funding === 'balance') {
        return { records: [payment], warnings };
      }
      // Paid from a bank or card: the money came in and went straight out,
      // so the wallet nets to zero and the bank's debit matches the leg in.
      const funding: SourceTransaction = {
        ...base,
        externalId: `${externalId}:funding`,
        amount: money(event.cents, 1),
        description: `From ${describeAccount(event.funding)}`,
        status: 'posted',
        transferHint: true,
        raw: provenance(event, email, 'funding'),
      };
      return { records: [payment, funding], warnings };
    }
    case 'payment_received':
      return {
        records: [
          {
            ...base,
            externalId,
            amount: money(event.cents, 1),
            description: withNote(event.counterparty, event.note),
            status: 'posted',
            raw: provenance(event, email),
          },
        ],
        warnings,
      };
    case 'refund':
      return {
        records: [
          {
            ...base,
            externalId,
            amount: money(event.cents, 1),
            description: `Refund from ${event.counterparty}`,
            status: 'posted',
            raw: provenance(event, email),
          },
        ],
        warnings,
      };
    case 'transfer_out': {
      const transfer: SourceTransaction = {
        ...base,
        externalId,
        amount: money(event.cents, -1),
        description: event.destination
          ? `Transfer to ${describeAccount(event.destination)}`
          : 'Transfer to bank',
        status: event.status === 'completed' ? 'posted' : 'pending',
        transferHint: true,
        raw: provenance(event, email),
      };
      if (event.feeCents === null) return { records: [transfer], warnings };
      const fee: SourceTransaction = {
        ...base,
        externalId: `${externalId}:fee`,
        amount: money(event.feeCents, -1),
        description: 'Instant transfer fee',
        status: 'posted',
        raw: provenance(event, email, 'fee'),
      };
      return { records: [transfer, fee], warnings };
    }
    default:
      // A request moves no money.
      return { records: [], warnings: [] };
  }
}

/**
 * A source for one mailbox's Venmo email. `report()` describes the latest
 * read: what was skipped, rejected, flagged, and the requests seen.
 */
export type VenmoReadOptions = {
  connectionId: string;
  emails: VenmoEmail[];
  /**
   * The mailbox's own position when the mail was fetched (Gmail's
   * `historyId`). It must never decrease for a connection: the batch version
   * comes from it, not from `Date` headers, which a sender sets and which a
   * read of older mail would send backwards.
   */
  cursor: number;
  /** When the mail was fetched. */
  observedAt: string;
};

/** Room for the parser version inside the batch version. */
const PARSER_SLOTS = 100;

/**
 * A source for one mailbox's Venmo email. `report()` describes the latest
 * read: what was skipped, rejected, flagged, and the requests seen.
 */
export function venmoEmailSource({
  connectionId,
  emails,
  cursor,
  observedAt,
}: VenmoReadOptions): { adapter: SourceAdapter; report: () => VenmoReport } {
  // Same mail, same cursor and parser: same version and content. A new
  // parser reads the same mail at a higher version, so its changes replace
  // the old reading instead of conflicting with it.
  const version = cursor * PARSER_SLOTS + PARSER_VERSION;
  if (
    !Number.isSafeInteger(cursor) ||
    cursor < 0 ||
    !Number.isSafeInteger(version)
  ) {
    throw new Error('invalid-venmo-cursor');
  }
  let latest: VenmoReport = {
    senders: VENMO_SENDERS,
    read: 0,
    skipped: 0,
    rejected: [],
    warnings: [],
    requests: [],
  };
  const adapter: SourceAdapter = {
    read() {
      const report: VenmoReport = {
        senders: VENMO_SENDERS,
        read: emails.length,
        skipped: 0,
        rejected: [],
        warnings: [],
        requests: [],
      };
      const rejected: SourceRejection[] = [];
      // Each record, and each event's warnings, from the newest email about
      // it, so "completed" replaces "initiated" and a fee one email gave is
      // kept when a later one leaves it out.
      const records = new Map<
        string,
        { rank: Rank; record: SourceTransaction }
      >();
      const warnings = new Map<
        string,
        { rank: Rank; warnings: VenmoWarning[] }
      >();
      for (const email of emails) {
        const result = parseVenmoEmail(email);
        if (result.outcome === 'skipped') {
          report.skipped++;
          continue;
        }
        if (result.outcome === 'rejected') {
          report.rejected.push({
            messageId: result.messageId,
            reason: result.reason,
            subject: result.subject,
          });
          rejected.push({
            kind: 'transaction',
            externalId: `email:${result.messageId}`,
            reason: result.reason,
          });
          continue;
        }
        const { event } = result;
        if (
          event.kind === 'request_sent' ||
          event.kind === 'request_received'
        ) {
          report.requests.push(event);
          continue;
        }
        const made = transactions(event, email);
        const at = rank(event);
        for (const record of made.records) {
          const seen = records.get(record.externalId);
          if (!seen || isNewer(at, seen.rank)) {
            records.set(record.externalId, { rank: at, record });
          }
        }
        const key = made.records[0].externalId;
        const seen = warnings.get(key);
        if (!seen || isNewer(at, seen.rank)) {
          warnings.set(key, { rank: at, warnings: made.warnings });
        }
      }
      for (const entry of warnings.values()) {
        report.warnings.push(...entry.warnings);
      }
      latest = report;
      if (records.size === 0 && rejected.length === 0) return [];
      const batch: SourceBatch = {
        source: { provider: PROVIDER, connectionId },
        version,
        observedAt,
        accounts: [
          {
            externalId: WALLET,
            definition: { name: 'Venmo', type: 'wallet', currency: USD },
          },
        ],
        transactions: [...records.values()].map(entry => entry.record),
        coverage: { kind: 'partial', removed: [] },
        rejected,
      };
      return [batch];
    },
  };
  return { adapter, report: () => latest };
}
