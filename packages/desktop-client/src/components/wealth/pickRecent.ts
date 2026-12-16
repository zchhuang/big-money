import type { RecentChange } from '@actual-app/core/shared/wealth/addUpParts';
import type { WealthAccount } from '@actual-app/core/shared/wealth/wealthModel';

const RECENT_COUNT = 5;

/** Whether the totals count the row as a change of this account. */
function isCounted(
  { date, start }: RecentChange,
  account: WealthAccount | undefined,
) {
  // Without a known balance and past, none of its rows are in a total.
  if (!account || account.balance === null || !account.hasHistory) return false;
  // A bank account linked again can bring a row in through both links: from
  // the day the new one took over, only its rows count.
  if (account.endedOn !== null && date >= account.endedOn) return false;
  // Only the first day's marked rows are the starting balance.
  return (
    !start || !account.days.some(day => day.date === date && day.opening !== 0)
  );
}

/** The largest changes the totals count, newest first. */
export function pickRecent(
  changes: readonly RecentChange[],
  accounts: readonly WealthAccount[],
): RecentChange[] {
  const byId = new Map(accounts.map(account => [account.id, account]));
  return changes
    .filter(change => isCounted(change, byId.get(change.account)))
    .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))
    .slice(0, RECENT_COUNT)
    .sort((a, b) => b.date.localeCompare(a.date));
}
