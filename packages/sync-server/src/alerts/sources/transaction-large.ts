// `transaction.large`: an outflow at or above the threshold arrived (W10
// M4.1, docs/big-money/ALERTS.md). Pure: it judges facts the financial
// module and the alert store already expose, and reports one event type.
import type { AlertDraft, EventReport } from '#alerts/models';
import type { FinancialTransaction, Money } from '#financial/models';

import { connectionKey } from './connection-attention';

const TYPE = 'transaction.large';
const DAY_MS = 86_400_000;
/**
 * A transaction is judged only if its own date is this close to when it
 * arrived: loaded history and a bank's backfill arrive today with old dates.
 */
export const ARRIVAL_WINDOW_MS = 3 * DAY_MS;
/** The default until settings (M4.2): 500.00 USD. */
export const DEFAULT_THRESHOLD: Money = {
  code: 'USD',
  scale: 2,
  minor: '50000',
};
const WATCHED_ACCOUNTS = new Set(['bank', 'credit_card', 'wallet']);
const MERCHANT_MAX = 100;
/**
 * At most this many large transactions from one connection are raised one
 * by one in one evaluation; the rest are one batch alert, so a bank that
 * delivers a pile at once (or again) cannot flood the inbox or a phone.
 */
export const LARGE_PER_EVALUATION = 5;

export type LargeTransactionFacts = {
  /** When this evaluation began (epoch ms); names a batch alert. */
  evaluatedAt: number;
  /**
   * The profile's connections, and whether each has finished its initial
   * import (decided by the reader).
   */
  connections: {
    provider: string;
    connectionId: string;
    institutionName: string | null;
    isReady: boolean;
  }[];
  /** When this source first saw each connection ready (epoch ms). */
  marks: ReadonlyMap<string, number>;
  /** Transactions that arrived since the last evaluation, roughly. */
  arrived: { value: FinancialTransaction; firstSeenAt: string }[];
  /**
   * This type's open alerts: the stored key, and the transaction a single
   * alert is about (null for a batch).
   */
  open: readonly { key: string; transactionId: string | null }[];
  /**
   * Transactions an alert already stands for, open or opened in the window
   * `arrived` covers (singles, and those a batch covers): never raised
   * again.
   */
  known: ReadonlySet<string>;
  /** The stored dedupe key for a source key (a keyed digest). */
  keyOf: (key: string) => string;
  /** When the type was last turned on (epoch ms): nothing before is new. */
  notBefore: number | null;
  /** The transactions open alerts are about; a missing one is gone. */
  current: ReadonlyMap<string, FinancialTransaction>;
  /** Transactions in a proposed or linked transfer match. */
  liveTransfers: ReadonlySet<string>;
  accounts: ReadonlyMap<string, { name: string; type: string }>;
  threshold?: Money;
};

export function transactionKey(transactionId: string) {
  return `txn:${transactionId}`;
}

function batchKey(subject: string, evaluatedAt: number) {
  return `batch:${subject}:${evaluatedAt}`;
}

/** `a` scaled to `scale` decimals, as an exact integer. */
function minorAt(money: Money, scale: number) {
  return BigInt(money.minor) * 10n ** BigInt(scale - money.scale);
}

/** An outflow at least as large as the threshold, in its currency only. */
function isLarge(amount: Money, threshold: Money) {
  if (amount.code !== threshold.code) return false;
  const scale = Math.max(amount.scale, threshold.scale);
  return -minorAt(amount, scale) >= minorAt(threshold, scale);
}

/**
 * Why a transaction does not alert, or null when it does:
 * - removed (a reversed authorization), or a transfer between the person's
 *   own accounts (matched, or one the bank calls a transfer or card
 *   payment): its alert ends;
 * - in an account that is not spending (a loan or investment), in another
 *   currency, or smaller than the threshold.
 */
function draftFor(
  value: FinancialTransaction,
  facts: LargeTransactionFacts,
  dedupeKey: string,
): AlertDraft<'transaction.large'> | null {
  const threshold = facts.threshold ?? DEFAULT_THRESHOLD;
  const account = facts.accounts.get(value.accountId);
  if (
    value.status === 'removed' ||
    facts.liveTransfers.has(value.id) ||
    value.transferHint === true ||
    !account ||
    !WATCHED_ACCOUNTS.has(account.type) ||
    !isLarge(value.amount, threshold)
  ) {
    return null;
  }
  const pending = value.status === 'pending';
  return {
    type: TYPE,
    dedupeKey,
    severity: 'info',
    // Pending or posted lives in the sealed payload, not in a plain column.
    variant: 'event',
    payload: {
      kind: 'transaction',
      provider: value.source.provider,
      connectionId: value.source.connectionId,
      accountId: value.accountId,
      accountName: account.name,
      transactionId: value.id,
      amount: value.amount,
      merchant: (value.counterparty?.name ?? value.description)
        .trim()
        .slice(0, MERCHANT_MAX),
      date: value.date,
      pending,
    },
  };
}

/**
 * New only when it arrived after its connection was first seen ready (so a
 * new link's or a re-link's initial import never alerts) and is dated
 * within the arrival window (so loaded history never alerts).
 */
function isNew(
  value: FinancialTransaction,
  firstSeenAt: string,
  facts: LargeTransactionFacts,
) {
  const mark = facts.marks.get(
    connectionKey(value.source.provider, value.source.connectionId),
  );
  const arrived = Date.parse(firstSeenAt);
  if (mark === undefined || !(arrived > mark)) return false;
  if (facts.notBefore !== null && !(arrived > facts.notBefore)) return false;
  const earliest = new Date(arrived - ARRIVAL_WINDOW_MS)
    .toISOString()
    .slice(0, 10);
  return value.date >= earliest;
}

type Fresh = {
  draft: AlertDraft<'transaction.large'>;
  value: FinancialTransaction;
  outflow: bigint;
};

export function largeTransactions(
  facts: LargeTransactionFacts,
): EventReport<'transaction.large'> {
  const listed = new Set(
    facts.connections.map(c => connectionKey(c.provider, c.connectionId)),
  );
  const marked = facts.connections
    .filter(c => c.isReady)
    .map(c => connectionKey(c.provider, c.connectionId))
    .filter(subject => !facts.marks.has(subject));
  const unmarked = [...facts.marks.keys()].filter(s => !listed.has(s));

  const current = new Map<string, AlertDraft<'transaction.large'>>();
  const ended: string[] = [];
  const gone: string[] = [];
  for (const { key, transactionId } of facts.open) {
    // A batch stands as raised until the sweep resolves it.
    if (transactionId === null) continue;
    const value = facts.current.get(transactionId);
    if (!value) {
      gone.push(key);
      continue;
    }
    // An open alert keeps the key it was raised under.
    const draft = draftFor(value, facts, key);
    if (draft) current.set(key, draft);
    else ended.push(key);
  }
  // New large transactions, per connection, largest first.
  const fresh = new Map<string, Fresh[]>();
  for (const { value, firstSeenAt } of facts.arrived) {
    if (facts.known.has(value.id) || !isNew(value, firstSeenAt, facts)) {
      continue;
    }
    const draft = draftFor(value, facts, facts.keyOf(transactionKey(value.id)));
    if (!draft) continue;
    const subject = connectionKey(
      value.source.provider,
      value.source.connectionId,
    );
    fresh.set(subject, [
      ...(fresh.get(subject) ?? []),
      { draft, value, outflow: -BigInt(value.amount.minor) },
    ]);
  }
  const names = new Map(
    facts.connections.map(c => [
      connectionKey(c.provider, c.connectionId),
      c.institutionName,
    ]),
  );
  for (const [subject, list] of fresh) {
    // Every one is in the threshold's currency, so minor units compare
    // once scaled; the same currency always has the same scale.
    list.sort((a, b) =>
      a.outflow !== b.outflow
        ? a.outflow > b.outflow
          ? -1
          : 1
        : a.value.id.localeCompare(b.value.id),
    );
    for (const { draft } of list.slice(0, LARGE_PER_EVALUATION)) {
      current.set(draft.dedupeKey, draft);
    }
    const rest = list.slice(LARGE_PER_EVALUATION);
    const first = rest[0]?.value;
    if (!first) continue;
    const key = facts.keyOf(batchKey(subject, facts.evaluatedAt));
    current.set(key, {
      type: TYPE,
      dedupeKey: key,
      severity: 'info',
      variant: 'event',
      payload: {
        kind: 'batch',
        provider: first.source.provider,
        connectionId: first.source.connectionId,
        institutionName: names.get(subject) ?? null,
        transactionIds: rest.map(item => item.value.id),
      },
    });
  }
  return {
    kind: 'event',
    type: TYPE,
    current: [...current.values()],
    ended,
    gone,
    marked,
    unmarked,
  };
}
