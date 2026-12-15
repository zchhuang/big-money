import type { WealthAccount } from './wealthModel';
import { isConnected, linksByAccount } from './wealthSources';
import type { WealthLedger, WealthSources } from './wealthSources';

const SOURCE_ROW = /^big-money:(?:opening|valuation):([^:]+)/;

/**
 * Counts a bank account once when it was linked again into an account of its
 * own. The old account stops on the day the new one starts: its balance is
 * handed over there, which is not a change in net worth.
 *
 * Which accounts are the same is the server's answer (`sameBankAccountAs`),
 * never a guess from names or amounts. The old one is found even after its
 * mapping is gone, through the rows its bank data wrote.
 */
export function joinRelinked(
  accounts: readonly WealthAccount[],
  sourceRows: WealthLedger['sourceRows'],
  sources: WealthSources | null,
): WealthAccount[] {
  if (!sources) return [...accounts];
  const filledBy = new Map<string, Set<string>>();
  function fills(accountId: string, sourceId: string) {
    const ids = filledBy.get(accountId);
    if (ids) ids.add(sourceId);
    else filledBy.set(accountId, new Set([sourceId]));
  }
  const links = linksByAccount(sources);
  for (const [accountId, linked] of links) {
    for (const { id } of linked) fills(accountId, id);
  }
  for (const { account, imported_id } of sourceRows) {
    const id = SOURCE_ROW.exec(imported_id)?.[1];
    if (id) fills(account, id);
  }
  const sameAs = new Map(
    sources.accounts.map(({ id, sameBankAccountAs = [] }) => [
      id,
      sameBankAccountAs,
    ]),
  );
  function isSame(a: WealthAccount, b: WealthAccount) {
    const others = filledBy.get(b.id);
    return [...(filledBy.get(a.id) ?? [])].some(id =>
      (sameAs.get(id) ?? []).some(other => others?.has(other)),
    );
  }

  const startOf = (account: WealthAccount) =>
    account.openedOn ?? account.days.at(0)?.date ?? '';
  const isLive = (account: WealthAccount) =>
    (links.get(account.id) ?? []).some(entry =>
      isConnected(entry, sources.connections),
    );
  // Who takes over from whom: a live link, then any link, then the later one.
  function comesAfter(a: WealthAccount, b: WealthAccount) {
    if (isLive(a) !== isLive(b)) return isLive(a);
    if (a.isLinked !== b.isLinked) return a.isLinked;
    if (startOf(a) !== startOf(b)) return startOf(a) > startOf(b);
    return a.id > b.id;
  }

  const result = new Map(accounts.map(account => [account.id, account]));
  for (const old of accounts) {
    // One whose balance is unknown has nothing to take over with yet.
    const later = accounts.filter(
      other =>
        other.id !== old.id &&
        other.balance !== null &&
        isSame(old, other) &&
        comesAfter(other, old),
    );
    if (later.length === 0) continue;
    const [last] = later.filter(
      other => !later.some(next => next !== other && comesAfter(next, other)),
    );
    const end = later.map(startOf).sort()[0];
    const before = old.days.filter(day => day.date < end);
    const held = before.reduce((total, day) => total + day.amount, 0);
    const takenOver = result.get(old.id) ?? old;
    result.set(old.id, {
      ...takenOver,
      class: last.class,
      balance: 0,
      isPartial: false,
      hasHistory: true,
      openedOn: before.length > 0 ? takenOver.openedOn : null,
      continuedBy: last.name,
      days:
        held === 0
          ? before
          : [
              ...before,
              { account: old.id, date: end, amount: -held, opening: -held },
            ],
    });
    // The bank account was already there when the next one started.
    if (before.length > 0) {
      for (const { id } of later) {
        const next = result.get(id);
        if (next) result.set(id, { ...next, openedOn: null });
      }
    }
  }
  return [...result.values()];
}
