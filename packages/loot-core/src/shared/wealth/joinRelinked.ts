import type { WealthAccount } from './wealthModel';
import { linksByAccount } from './wealthSources';
import type {
  ConnectionReading,
  WealthLedger,
  WealthSources,
} from './wealthSources';

const SOURCE_ROW = /^big-money:(?:opening|valuation):([^:]+)/;

/** The bank accounts whose rows each budget account holds, now or before. */
function sourcesByAccount(
  sourceRows: WealthLedger['sourceRows'],
  links: ReturnType<typeof linksByAccount>,
) {
  const result = new Map<string, Set<string>>();
  function add(accountId: string, sourceId: string) {
    const ids = result.get(accountId);
    if (ids) ids.add(sourceId);
    else result.set(accountId, new Set([sourceId]));
  }
  for (const [accountId, linked] of links) {
    for (const { id } of linked) add(accountId, id);
  }
  for (const { account, imported_id } of sourceRows) {
    const id = SOURCE_ROW.exec(imported_id)?.[1];
    if (id) add(account, id);
  }
  return result;
}

const startOf = (account: WealthAccount) =>
  account.openedOn ?? account.days.at(0)?.date ?? '';

/** The old account, stopped on the day `next` starts. */
function endAt(
  old: WealthAccount,
  end: string,
  next: WealthAccount,
): WealthAccount {
  const before = old.days.filter(day => day.date < end);
  const held = before.reduce((total, day) => total + day.amount, 0);
  return {
    ...old,
    class: next.class,
    balance: 0,
    isPartial: false,
    hasHistory: true,
    openedOn: before.length > 0 ? old.openedOn : null,
    knownFrom: null,
    continuedBy: { id: next.id, name: next.name },
    endedOn: end,
    disagreement: null,
    days:
      held === 0
        ? before
        : [
            ...before,
            { account: old.id, date: end, amount: -held, opening: -held },
          ],
  };
}

/**
 * Counts a bank account once when it was linked again into an account of its
 * own. The old account stops on the day the next one starts: its balance is
 * handed over there, which is not a change in net worth.
 *
 * The server says which accounts those are, and only when it is certain
 * (`supersededBy`). A likeness it is not certain of (`maybeSameAs`) merges
 * nothing: both count, marked for the person to check. The old account is
 * found even after its mapping is gone, through the rows its bank data wrote.
 */
export function joinRelinked(
  accounts: readonly WealthAccount[],
  sourceRows: WealthLedger['sourceRows'],
  sources: WealthSources<ConnectionReading>,
): WealthAccount[] {
  if (sources.accounts === null) return [...accounts];
  const links = linksByAccount(sources);
  const filledBy = sourcesByAccount(sourceRows, links);
  const bankAccounts = new Map(
    sources.accounts.map(entry => [entry.id, entry]),
  );
  const budgetAccountOf = (sourceId: string) =>
    bankAccounts.get(sourceId)?.actualAccountId ?? null;

  // The old accounts each one took over from.
  const earlier = new Map<string, WealthAccount[]>();
  for (const old of accounts) {
    // One that something else fills now goes on.
    const isEnded = (links.get(old.id) ?? []).every(
      entry => (entry.supersededBy ?? null) !== null,
    );
    if (!isEnded) continue;
    for (const id of filledBy.get(old.id) ?? []) {
      const nextId = budgetAccountOf(bankAccounts.get(id)?.supersededBy ?? '');
      const next = accounts.find(account => account.id === nextId);
      // One whose balance is unknown has nothing to take over with yet.
      if (!next || next.id === old.id || next.balance === null) continue;
      earlier.set(next.id, [...(earlier.get(next.id) ?? []), old]);
      break;
    }
  }

  const result = new Map(accounts.map(account => [account.id, account]));
  for (const [nextId, olds] of earlier) {
    const next = result.get(nextId);
    if (!next) continue;
    // Newest first, so each ends where the one after it starts.
    const ordered = [...olds].sort((a, b) =>
      startOf(b).localeCompare(startOf(a)),
    );
    let end = startOf(next);
    let successor = next;
    for (const old of ordered) {
      const ending = endAt(old, end, next);
      result.set(old.id, ending);
      if (ending.days.some(day => day.date < end)) {
        // The bank account was already there when this one started.
        result.set(successor.id, {
          ...(result.get(successor.id) ?? successor),
          openedOn: null,
          knownFrom: null,
        });
        end = startOf(old);
        successor = old;
      }
    }
  }

  // Both sides still count, so each names the other.
  return [...result.values()].map(account => {
    if (!countsNow(account)) return account;
    const alike = new Set(
      [...(filledBy.get(account.id) ?? [])].flatMap(
        id => bankAccounts.get(id)?.maybeSameAs ?? [],
      ),
    );
    const maybeSameAs = [...result.values()].filter(
      other =>
        other.id !== account.id &&
        countsNow(other) &&
        [...(filledBy.get(other.id) ?? [])].some(id => alike.has(id)),
    );
    return maybeSameAs.length === 0
      ? account
      : { ...account, maybeSameAs: maybeSameAs.map(other => other.id) };
  });
}

function countsNow(account: WealthAccount) {
  return (
    account.continuedBy === null && !account.closed && account.balance !== 0
  );
}
