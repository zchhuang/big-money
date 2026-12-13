// `balance.low`: a watched account's latest current balance is below the
// threshold the profile set for it (W10 M4.2, docs/big-money/ALERTS.md).
// Pure: a condition source, judged on every evaluation.
import type { AlertDraft, SourceReport } from '#alerts/models';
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
};

/** `a` below `b`, exactly, in the same currency. */
function isBelow(a: Money, b: Money) {
  const scale = Math.max(a.scale, b.scale);
  return (
    BigInt(a.minor) * 10n ** BigInt(scale - a.scale) <
    BigInt(b.minor) * 10n ** BigInt(scale - b.scale)
  );
}

export function lowBalances(
  facts: LowBalanceFacts,
): SourceReport<'balance.low'> {
  const subjects: string[] = [];
  const raised: AlertDraft<'balance.low'>[] = [];
  const unknown: string[] = [];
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
    if (!isBelow(balance.current, threshold)) continue;
    raised.push({
      type: 'balance.low',
      dedupeKey: key,
      severity: 'warning',
      variant: 'low',
      payload: {
        accountId,
        accountName: account.name,
        balance: balance.current,
        threshold,
        asOf: balance.asOf,
      },
    });
  }
  return { type: 'balance.low', subjects, raised, unknown };
}
