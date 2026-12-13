// `balance.low`: a watched account's latest current balance is below the
// threshold the profile set for it (W10 M4.2, docs/big-money/ALERTS.md).
// Pure: a condition source, judged on every evaluation.
import type {
  AlertDraft,
  BalanceLowPayload,
  SourceReport,
} from '#alerts/models';
import type { Money } from '#financial/models';

export type LowBalanceFacts = {
  /** The accounts the profile watches, each with its threshold. */
  watched: readonly { accountId: string; threshold: Money }[];
  /** This profile's accounts; a watched account missing here is gone. */
  accounts: ReadonlyMap<string, { name: string }>;
  /** Each account's latest current balance. */
  balances: ReadonlyMap<string, { current: Money; asOf: string }>;
  /** The alert's dedupe key for an account (a keyed digest). */
  keyOf: (accountId: string) => string;
  /** Open `balance.low` alerts, by their stored keys and payloads. */
  open: readonly { key: string; payload: BalanceLowPayload }[];
};

/** The margin is 5% of the threshold, or 25 units of its currency if more. */
const MARGIN_PERCENT = 5n;
const MARGIN_UNITS = 25n;

/** `a` below `b`, exactly, in the same currency. */
function isBelow(a: Money, b: Money) {
  const scale = Math.max(a.scale, b.scale);
  return (
    BigInt(a.minor) * 10n ** BigInt(scale - a.scale) <
    BigInt(b.minor) * 10n ** BigInt(scale - b.scale)
  );
}

/**
 * The balance an open alert has to reach to resolve: above the threshold
 * by a margin, so a balance moving around the threshold raises one alert,
 * not one each time it dips (and, with phone delivery, one notification).
 */
export function recoversAt(threshold: Money): Money {
  const minor = BigInt(threshold.minor);
  const percent = (minor * MARGIN_PERCENT) / 100n;
  const units = MARGIN_UNITS * 10n ** BigInt(threshold.scale);
  return {
    ...threshold,
    minor: (minor + (percent > units ? percent : units)).toString(),
  };
}

function draft(
  key: string,
  payload: BalanceLowPayload,
): AlertDraft<'balance.low'> {
  return {
    type: 'balance.low',
    dedupeKey: key,
    severity: 'warning',
    variant: 'low',
    payload,
  };
}

export function lowBalances(
  facts: LowBalanceFacts,
): SourceReport<'balance.low'> {
  const subjects: string[] = [];
  const raised: AlertDraft<'balance.low'>[] = [];
  const unknown: string[] = [];
  const ended: AlertDraft<'balance.low'>[] = [];
  const watched = new Set(facts.watched.map(w => w.accountId));
  const open = new Set(facts.open.map(alert => alert.key));
  for (const { key, payload } of facts.open) {
    // Still there but no longer watched: resolved, and the inbox says why.
    // An account that is gone has its alert deleted with it, below.
    if (watched.has(payload.accountId)) continue;
    if (!facts.accounts.has(payload.accountId)) continue;
    ended.push(draft(key, { ...payload, ended: 'unwatched' }));
  }
  for (const { accountId, threshold } of facts.watched) {
    const account = facts.accounts.get(accountId);
    // Gone (removed): its alert is deleted with it.
    if (!account) continue;
    const key = facts.keyOf(accountId);
    subjects.push(key);
    const balance = facts.balances.get(accountId);
    // No balance yet, or one in another currency: nothing to judge.
    if (!balance || balance.current.code !== threshold.code) {
      unknown.push(key);
      continue;
    }
    const payload: BalanceLowPayload = {
      accountId,
      accountName: account.name,
      balance: balance.current,
      threshold,
      recoversAt: recoversAt(threshold),
      asOf: balance.asOf,
    };
    const isOpen = open.has(key);
    // Below the threshold opens an alert; an open one stays open until the
    // balance clears the margin.
    if (
      isBelow(balance.current, threshold) ||
      (isOpen && isBelow(balance.current, payload.recoversAt))
    ) {
      raised.push(draft(key, payload));
    } else if (isOpen) {
      // Recovered: it resolves with the balance that cleared it.
      ended.push(draft(key, { ...payload, ended: 'recovered' }));
    }
  }
  return { type: 'balance.low', subjects, raised, unknown, ended };
}
