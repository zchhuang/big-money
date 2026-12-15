import type { RecentChange } from './queries';
import type { WealthAccount } from './wealthModel';

const RECENT_COUNT = 5;

/**
 * The largest changes, newest first. A bank account linked again can bring a
 * row in through both links: from the day the new one took over, only its
 * rows count, as in the total.
 */
export function pickRecent(
  changes: readonly RecentChange[],
  accounts: readonly WealthAccount[],
): RecentChange[] {
  const ends = new Map(accounts.map(({ id, endedOn }) => [id, endedOn]));
  return changes
    .filter(({ account, date }) => {
      const end = ends.get(account) ?? null;
      return end === null || date < end;
    })
    .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))
    .slice(0, RECENT_COUNT)
    .sort((a, b) => b.date.localeCompare(a.date));
}
