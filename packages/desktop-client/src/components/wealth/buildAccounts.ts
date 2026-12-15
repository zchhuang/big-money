import type { AccountEntity } from '@actual-app/core/types/models';

import { joinRelinked } from './joinRelinked';
import { alignTransfers, classifyAccount } from './wealthModel';
import type { LedgerDay, WealthAccount } from './wealthModel';
import { isConnected, linksByAccount } from './wealthSources';
import type { WealthLedger, WealthSources } from './wealthSources';

// The starting balance is every marked row on the first day that has one.
// A later marked row is not a start (the demo's mortgage marks them all).
function startingBalances(rows: WealthLedger['startingRows']) {
  const starts = new Map<string, { date: string; amount: number }>();
  for (const { account, date, amount } of rows) {
    const known = starts.get(account);
    if (!known || date < known.date) starts.set(account, { date, amount });
    else if (date === known.date) known.amount += amount;
  }
  return starts;
}

/** The budget's accounts as the balance sheet and the chart read them. */
export function buildAccounts({
  accounts,
  ledger,
  sources,
  choices,
}: {
  accounts: readonly AccountEntity[];
  ledger: WealthLedger;
  sources: WealthSources | null;
  /** The person's class for each account kept by hand. */
  choices: Readonly<Record<AccountEntity['id'], unknown>>;
}): WealthAccount[] {
  const links = linksByAccount(sources);
  const starts = startingBalances(ledger.startingRows);
  const days = alignTransfers(
    ledger.totals.map((total): LedgerDay => {
      const start = starts.get(total.account);
      return {
        ...total,
        opening: start?.date === total.date ? start.amount : 0,
      };
    }),
    ledger.transfers,
    ledger.today,
  );
  const daysByAccount = new Map<string, LedgerDay[]>();
  for (const day of days) {
    const list = daysByAccount.get(day.account);
    if (list) list.push(day);
    else daysByAccount.set(day.account, [day]);
  }

  const built = accounts.map((account): WealthAccount => {
    const own = daysByAccount.get(account.id) ?? [];
    const linked = links.get(account.id) ?? [];
    const isLinked = linked.length > 0;
    const start = starts.get(account.id) ?? null;
    const total = own.reduce((amount, day) => amount + day.amount, 0);
    const bankBalance = ledger.checks[account.id]?.bankBalance ?? null;
    // Without a starting balance, a connected account's rows say what moved,
    // not what it holds, unless the bank's figure agrees there was none.
    const isKnown =
      !isLinked ||
      account.closed === 1 ||
      start !== null ||
      bankBalance !== null;
    const wealthClass = classifyAccount({
      linkedTypes: linked.map(entry => entry.type),
      chosen: choices[account.id],
      isOffBudget: account.offbudget === 1,
      balance: total,
    });
    const hasRowsAfterStart = own.some(day => day.amount !== day.opening);
    return {
      id: account.id,
      name: account.name,
      closed: account.closed === 1,
      class: wealthClass,
      isLinked,
      balance: isKnown ? total : null,
      isPartial: (sources?.portfolio?.accounts ?? []).some(
        entry =>
          entry.actualAccountId === account.id && entry.unknownValues > 0,
      ),
      hasHistory: !isLinked || wealthClass !== 'loan' || hasRowsAfterStart,
      openedOn: start && start.amount !== 0 ? start.date : null,
      continuedBy: null,
      maybeSameAs: [],
      lastChangedOn: own.at(-1)?.date ?? null,
      days: own,
    };
  });
  return joinRelinked(built, ledger.sourceRows, sources);
}

/**
 * Connected accounts that count nowhere in this budget. One linked again
 * still counts through the link it had before.
 */
export function countUnmapped(sources: WealthSources | null): number {
  if (!sources) return 0;
  const { accounts, connections } = sources;
  const continuing = new Set(
    accounts
      .filter(entry => entry.actualAccountId !== null)
      .map(entry => entry.supersededBy),
  );
  return accounts.filter(
    account =>
      account.actualAccountId === null &&
      isConnected(account, connections) &&
      !continuing.has(account.id),
  ).length;
}
