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

export type LargeTransactionFacts = {
  /** The profile's connections, and whether each has collected once. */
  connections: { provider: string; connectionId: string; isReady: boolean }[];
  /** When this source first saw each connection ready (epoch ms). */
  marks: ReadonlyMap<string, number>;
  /** Transactions that arrived since the last evaluation, roughly. */
  arrived: { value: FinancialTransaction; firstSeenAt: string }[];
  /** Keys of this type's open alerts. */
  open: readonly string[];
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

function idOf(key: string) {
  return key.startsWith('txn:') ? key.slice('txn:'.length) : null;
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
    dedupeKey: transactionKey(value.id),
    severity: 'info',
    variant: pending ? 'pending' : 'posted',
    payload: {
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
  marks: ReadonlyMap<string, number>,
) {
  const mark = marks.get(
    connectionKey(value.source.provider, value.source.connectionId),
  );
  const arrived = Date.parse(firstSeenAt);
  if (mark === undefined || !(arrived > mark)) return false;
  const earliest = new Date(arrived - ARRIVAL_WINDOW_MS)
    .toISOString()
    .slice(0, 10);
  return value.date >= earliest;
}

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
  for (const key of facts.open) {
    const id = idOf(key);
    const value = id === null ? undefined : facts.current.get(id);
    if (!value) {
      gone.push(key);
      continue;
    }
    const draft = draftFor(value, facts);
    if (draft) current.set(key, draft);
    else ended.push(key);
  }
  for (const { value, firstSeenAt } of facts.arrived) {
    const key = transactionKey(value.id);
    if (current.has(key) || !isNew(value, firstSeenAt, facts.marks)) continue;
    const draft = draftFor(value, facts);
    if (draft) current.set(key, draft);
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
