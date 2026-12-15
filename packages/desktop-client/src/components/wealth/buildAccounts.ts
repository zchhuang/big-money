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

const addAmounts = (days: readonly LedgerDay[]) =>
  days.reduce((total, day) => total + day.amount, 0);

/**
 * What the bank says the account holds, where the account page's balance
 * check finds that the rows differ. Pending rows count on top, as they do in
 * an account that agrees.
 */
function bankFigure(check: WealthLedger['checks'][string]): number | null {
  return check === null || check.bankBalance === null || !check.difference
    ? null
    : check.bankBalance + check.pending;
}

/**
 * The days with money the rows do not explain held since the first one, as a
 * starting balance is: it ends on the right figure and is nobody's gain.
 */
function withEarlierBalance(
  days: readonly LedgerDay[],
  account: string,
  amount: number,
  today: string,
): LedgerDay[] {
  const [first, ...rest] = days;
  return first === undefined
    ? [{ account, date: today, amount, opening: amount }]
    : [
        {
          ...first,
          amount: first.amount + amount,
          opening: first.opening + amount,
        },
        ...rest,
      ];
}

/** Whether the first balance that was not zero was below it. */
function startedOwed(days: readonly LedgerDay[]) {
  return (days.find(({ amount }) => amount !== 0)?.amount ?? 0) < 0;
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
  sources: WealthSources;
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

  const filled = new Set(ledger.sourceRows.map(row => row.account));
  const built = accounts.map((account): WealthAccount => {
    const rows = daysByAccount.get(account.id) ?? [];
    const linked = links.get(account.id) ?? [];
    const start = starts.get(account.id) ?? null;
    const check = ledger.checks[account.id] ?? null;
    const isClosed = account.closed === 1;
    // Without the server's list, an account a bank ever filled may be one
    // half of a re-linked pair, or stale: its balance is not known.
    const isUnread = sources.accounts === null;
    const wasFilled = check !== null || filled.has(account.id);
    const isLinked = linked.length > 0 ? true : isUnread ? null : false;
    const total = addAmounts(rows);

    const bank = isLinked && !isClosed ? bankFigure(check) : null;
    const hasBankFigure = (check?.bankBalance ?? null) !== null;
    // Without a starting balance, rows say what moved, not what it holds.
    const isKnown = isUnread
      ? isClosed || (!wasFilled && start !== null)
      : !isLinked || isClosed || start !== null || hasBankFigure;
    const balance = isKnown ? (bank ?? total) : null;
    const missing = balance === null ? 0 : balance - total;
    const days =
      missing === 0
        ? rows
        : withEarlierBalance(rows, account.id, missing, ledger.today);

    const wealthClass = classifyAccount({
      linkedTypes: linked.map(entry => entry.type),
      chosen: choices[account.id],
      isOffBudget: account.offbudget === 1,
      startedOwed: startedOwed(rows),
    });
    const opening = days.find(day => day.opening !== 0) ?? null;
    const isWaiting =
      check !== null && (check.openingWaiting || check.valuationWaiting);
    return {
      id: account.id,
      name: account.name,
      closed: isClosed,
      class: wealthClass,
      isLinked,
      balance,
      disagreement:
        bank !== null && missing !== 0 && !isWaiting
          ? { here: total, bank }
          : null,
      isPartial: (sources.portfolio?.accounts ?? []).some(
        entry =>
          entry.actualAccountId === account.id && entry.unknownValues > 0,
      ),
      hasHistory:
        !isLinked ||
        ((rows.length > 0 || missing === 0) &&
          (wealthClass !== 'loan' ||
            rows.some(day => day.amount !== day.opening))),
      openedOn: opening?.date ?? null,
      continuedBy: null,
      endedOn: null,
      maybeSameAs: [],
      lastChangedOn: rows.at(-1)?.date ?? null,
      days,
    };
  });
  return joinRelinked(built, ledger.sourceRows, sources);
}

/**
 * Connected accounts that count nowhere in this budget. One linked again
 * still counts through the link it had before.
 */
export function countUnmapped({
  accounts,
  connections,
}: WealthSources): number {
  if (accounts === null) return 0;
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
