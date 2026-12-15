import type { AccountEntry, FinancialAccount } from './models';

type Connection = FinancialAccount['connections'][number];

/** What is known of one account's old or new link, for its reader. */
export type Relinked = {
  /** The account that took over, only when that is certain. */
  supersededBy: string | null;
  /** Accounts that may be the same bank account: the owner has to say. */
  maybeSameAs: string[];
};

/**
 * Which accounts are one bank account linked again. Pure: the caller gives
 * every account of one profile and says what each connection still reports.
 *
 * Certain takes all of: one fingerprint (institution, kind and last digits),
 * one name and currency, an old account nothing reports any more, a new one
 * something does, and no other account it could be. Anything less is only a
 * maybe, so nobody's money is left out on a likeness. Two accounts that ever
 * shared a connection were two accounts there, so they are never certain; nor
 * is one of several old accounts that the owner told apart. Two accounts the
 * owner called different, or that one connection reports side by side, are
 * neither.
 */
export function findRelinked(
  entries: readonly AccountEntry[],
  stillReports: (accountId: string, connection: Connection) => boolean,
): Map<string, Relinked> {
  const isLive = new Map(
    entries.map(({ account }) => [
      account.id,
      account.connections.some(entry => stillReports(account.id, entry)),
    ]),
  );
  const live = (entry: AccountEntry) => isLive.get(entry.account.id) === true;

  function areSiblings(a: AccountEntry, b: AccountEntry) {
    return a.account.connections.some(
      one =>
        b.account.connections.some(
          other =>
            other.provider === one.provider &&
            other.connectionId === one.connectionId,
        ) &&
        // A connection that swapped one for the other reports only one.
        stillReports(a.account.id, one) === stillReports(b.account.id, one),
    );
  }
  const shareConnection = (a: AccountEntry, b: AccountEntry) =>
    a.account.connections.some(one =>
      b.account.connections.some(
        other =>
          other.provider === one.provider &&
          other.connectionId === one.connectionId,
      ),
    );
  const isDistinct = (a: AccountEntry, b: AccountEntry) =>
    (a.definition.distinctFrom ?? []).includes(b.account.id) ||
    (b.definition.distinctFrom ?? []).includes(a.account.id);
  const sharesLabel = (a: AccountEntry, b: AccountEntry) =>
    a.definition.name.trim().toLowerCase() ===
      b.definition.name.trim().toLowerCase() &&
    a.definition.type === b.definition.type &&
    a.definition.currency.code === b.definition.currency.code &&
    a.definition.currency.scale === b.definition.currency.scale;

  function isLike(a: AccountEntry, b: AccountEntry) {
    if (a === b || isDistinct(a, b) || areSiblings(a, b)) return false;
    const one = a.definition.fingerprint;
    const other = b.definition.fingerprint;
    if (one !== undefined && other !== undefined) return one === other;
    // Without the last digits a name is all there is: worth asking only when
    // one link ended and the other goes on.
    return live(a) !== live(b) && sharesLabel(a, b);
  }

  const like = new Map(
    entries.map(entry => [
      entry,
      entries.filter(other => isLike(entry, other)),
    ]),
  );
  function successorOf(old: AccountEntry): AccountEntry | null {
    if (live(old) || old.definition.fingerprint === undefined) return null;
    const [next, ...others] = (like.get(old) ?? []).filter(live);
    if (
      next === undefined ||
      others.length > 0 ||
      next.definition.fingerprint === undefined ||
      !sharesLabel(old, next) ||
      shareConnection(old, next)
    ) {
      return null;
    }
    // The bank may have several accounts with these last digits. One that was
    // reported beside either of the two, or that the owner told apart from
    // either, is another account: the new one is one of them, and nothing
    // says which.
    const hasRival = entries.some(
      other =>
        other !== old &&
        other !== next &&
        other.definition.fingerprint === old.definition.fingerprint &&
        [old, next].some(
          entry => isDistinct(other, entry) || shareConnection(other, entry),
        ),
    );
    return hasRival ? null : next;
  }

  const successors = new Map(entries.map(entry => [entry, successorOf(entry)]));
  return new Map(
    entries.map(entry => {
      const next = successors.get(entry) ?? null;
      return [
        entry.account.id,
        {
          supersededBy: next?.account.id ?? null,
          maybeSameAs: (like.get(entry) ?? [])
            .filter(other => {
              if (next === other || successors.get(other) === entry) {
                return false;
              }
              // Two old links of one account that both ended in the same one.
              return next === null || successors.get(other) !== next;
            })
            .map(other => other.account.id),
        },
      ];
    }),
  );
}
