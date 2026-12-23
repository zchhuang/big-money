import * as monthUtils from '#shared/months';
import type { AccountEntity } from '#types/models';

import { joinRelinked } from './joinRelinked';
import { spreadValuations } from './spreadValuations';
import { alignTransfers, classifyAccount } from './wealthModel';
import type { LedgerDay, WealthAccount } from './wealthModel';
import { isConnected, isReporting, linksByAccount } from './wealthSources';
import type {
  ConnectionReading,
  WealthLedger,
  WealthSources,
} from './wealthSources';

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

// A reading older than this says what the account held, not what it holds.
const READING_DAYS = 3;

/**
 * The bank's last reading, where there is one, and the day it was taken.
 * Pending rows count on top, as they do in the budget's own total.
 */
function bankReading(check: WealthLedger['checks'][string], today: string) {
  if (check === null || check.bankBalance === null || check.asOf === null) {
    return null;
  }
  const day = monthUtils.dayFromDate(new Date(check.asOf));
  return {
    amount: check.bankBalance + check.pending,
    day: day > today ? today : day,
    agrees: !check.difference,
  };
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
  sources: WealthSources<ConnectionReading>;
  /** The person's class for each account kept by hand. */
  choices: Readonly<Record<AccountEntity['id'], unknown>>;
}): WealthAccount[] {
  const links = linksByAccount(sources);
  const starts = startingBalances(ledger.startingRows);
  const { totals, wholeMoves } = spreadValuations(ledger, sources);
  const days = alignTransfers(
    totals.map((total): LedgerDay => {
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

    const reading =
      isLinked && !isClosed ? bankReading(check, ledger.today) : null;
    const disagrees =
      reading !== null && !reading.agrees && reading.amount !== total;
    // The starting balance is what makes rows add up to a balance: with one,
    // the budget's total always counts. A bank's figure can be behind, such
    // as while a transfer is on its way.
    const hasTotal =
      !isLinked ||
      isClosed ||
      start !== null ||
      (reading !== null && !disagrees);
    const isCurrent =
      reading !== null &&
      reading.day >= monthUtils.subDays(ledger.today, READING_DAYS) &&
      linked.every(entry => isReporting(entry, sources.connections));
    const known =
      !isUnread && !hasTotal && reading !== null && isCurrent ? reading : null;
    const isKnown = isUnread
      ? isClosed || (!wasFilled && start !== null)
      : hasTotal;
    const balance = known ? known.amount : isKnown ? total : null;
    // What it held before the reading is unknown, so it starts there, as an
    // account with a starting balance would: that is nobody's gain.
    const days = known
      ? [
          {
            account: account.id,
            date: known.day,
            amount: known.amount,
            opening: known.amount,
          },
        ]
      : rows;

    const wealthClass = classifyAccount({
      linkedTypes: linked.map(entry => entry.type),
      chosen: choices[account.id],
      name: account.name,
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
        reading !== null && disagrees && !isWaiting
          ? {
              here: total,
              bank: reading.amount,
              readOn: reading.day,
              counts: known ? 'bank' : isKnown ? 'here' : null,
            }
          : null,
      isPartial: (sources.portfolio?.accounts ?? []).some(
        entry =>
          entry.actualAccountId === account.id && entry.unknownValues > 0,
      ),
      hasHistory:
        known === null &&
        (!isLinked ||
          wealthClass !== 'loan' ||
          rows.some(day => day.amount !== day.opening)),
      openedOn: known?.day ?? opening?.date ?? null,
      knownFrom: known?.day ?? null,
      continuedBy: null,
      endedOn: null,
      maybeSameAs: [],
      lastChangedOn: rows.at(-1)?.date ?? null,
      wholeMoves: known ? [] : (wholeMoves.get(account.id) ?? []),
      days,
    };
  });
  return joinRelinked(built, ledger.sourceRows, sources);
}

/**
 * Connected accounts that count nowhere in this budget. One linked again
 * still counts through the link it had before.
 */
export function countUnmapped(
  sources: WealthSources<ConnectionReading>,
): number {
  return unmappedAccounts(sources).length;
}

/** Those of them still waiting for a choice: not left out on purpose. */
export function countWaiting(
  sources: WealthSources<ConnectionReading>,
): number {
  return unmappedAccounts(sources).filter(account => !account.leftOut).length;
}

function unmappedAccounts({
  accounts,
  connections,
}: WealthSources<ConnectionReading>) {
  if (accounts === null) return [];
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
  );
}
