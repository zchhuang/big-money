import * as monthUtils from '#shared/months';

import { balanceOn } from './composition';
import { cutsWholeMove } from './spreadValuations';
import { addUp, earliestDay, WEALTH_CLASSES } from './wealthModel';
import type { Total, WealthAccount, WealthClass } from './wealthModel';

export type MovementAccount = {
  account: WealthAccount;
  start: number | null;
  /**
   * Of every link that held it in the period. The old one's can be known and
   * the new one's not, as when the bank has told only what it holds now.
   */
  change: Total;
  end: number | null;
};

export type MovementStep = {
  class: WealthClass;
  start: Total;
  change: Total;
  end: Total;
  /** Those that moved or may have, the largest change first. */
  accounts: MovementAccount[];
};

export type Movement = {
  /** The last day before the period. */
  from: string;
  /** Its last day, or today in one under way. */
  to: string;
  /** Null when no known account was there yet: not known is not zero. */
  start: number | null;
  /** An account was there at the start, at a balance nobody knows. */
  isStartUnknown: boolean;
  end: number | null;
  change: Total;
  steps: MovementStep[];
  /** What first counted in the period: the total moved, and nobody gained. */
  added: { value: number; names: string[] };
  /**
   * Where a bank account linked again started at another balance than it had
   * held: it moved the total, and no transaction says why.
   */
  unexplained: { value: number; names: string[] };
};

/** The first and last months that can be explained. */
export function movementBounds(
  accounts: readonly WealthAccount[],
  today: string,
) {
  const end = monthUtils.getMonth(today);
  const first = earliestDay(accounts.filter(entry => entry.balance !== null));
  const start = first === null ? end : monthUtils.getMonth(first);
  return { start: start > end ? end : start, end };
}

/** How net worth got from the start of a month to its end. */
export function buildMovement(
  accounts: readonly WealthAccount[],
  month: string,
  today: string,
): Movement {
  return buildMovementBetween(
    accounts,
    monthUtils.lastDayOfMonth(monthUtils.prevMonth(month)),
    month === monthUtils.getMonth(today)
      ? today
      : monthUtils.lastDayOfMonth(month),
  );
}

/**
 * How net worth got from the end of one day to the end of another, class by
 * class.
 * Start, every change, what was added and what is unexplained come to the end
 * exactly, for the accounts whose balance is known. A bank account that was
 * linked again is one account throughout, under the name it has now. One whose
 * market moves are known only by the month is held at its last balance over a
 * shorter period, with an unknown change.
 */
export function buildMovementBetween(
  accounts: readonly WealthAccount[],
  from: string,
  to: string,
): Movement {
  const current = accounts.filter(({ continuedBy }) => continuedBy === null);
  const rows = current.map(account => {
    const { balance, knownFrom } = account;
    const olds = accounts.filter(
      old => old.continuedBy?.id === account.id && old.days.length > 0,
    );
    const links = [account, ...olds];
    const handovers = new Set(olds.map(({ endedOn }) => endedOn));
    const first = earliestDay(links);
    // Before the first reading it was there, at a balance nobody knows.
    const isKnown = balance !== null && (knownFrom === null || knownFrom <= to);
    const daysOf = ({ days }: WealthAccount) =>
      isKnown ? days.filter(({ date }) => date > from && date <= to) : [];
    const inPeriod = links.flatMap(daysOf);
    const isCut = links.some(link => cutsWholeMove(link.wholeMoves, from, to));
    const openings = (isHandover: boolean) =>
      inPeriod
        .filter(({ date }) => handovers.has(date) === isHandover)
        .reduce((sum, { opening }) => sum + opening, 0);
    const heldOn = (date: string) =>
      links.reduce((sum, link) => sum + balanceOn(link, date), 0);
    // The links that held the account at some time in the period.
    const holders = links.filter(
      ({ days, endedOn }) =>
        olds.length === 0 ||
        ((days.at(0)?.date ?? to) <= to &&
          (endedOn === null || endedOn > from)),
    );
    return {
      account,
      isThere: isKnown ? first !== null && first <= to : !account.closed,
      start:
        isKnown && first !== null && first <= from
          ? heldOn(isCut ? to : from)
          : null,
      end: isKnown ? heldOn(to) : null,
      change: addUp(
        holders.map(link =>
          isKnown && link.hasHistory && !isCut
            ? daysOf(link).reduce(
                (sum, day) => sum + day.amount - day.opening,
                0,
              )
            : null,
        ),
      ),
      opening: openings(false),
      unexplained: openings(true),
    };
  });
  const there = rows.filter(({ isThere }) => isThere);

  const steps = WEALTH_CLASSES.flatMap((entry): MovementStep[] => {
    const members = there.filter(({ account }) => account.class === entry);
    if (members.length === 0) return [];
    return [
      {
        class: entry,
        start: startOf(members),
        change: addTotals(members),
        end: addUp(members.map(({ end }) => end)),
        accounts: members
          .filter(
            ({ change, unexplained }) =>
              change.value !== 0 || change.unknown > 0 || unexplained !== 0,
          )
          .sort(
            (a, b) =>
              Math.abs(b.change.value ?? 0) - Math.abs(a.change.value ?? 0),
          )
          .map(({ account, start, change, end }) => ({
            account,
            start,
            change,
            end,
          })),
      },
    ];
  });

  const change = addTotals(there);
  const start = startOf(there);
  const sumOf = (key: 'opening' | 'unexplained') => ({
    value: there.reduce((sum, row) => sum + row[key], 0),
    names: there.filter(row => row[key] !== 0).map(row => row.account.name),
  });
  return {
    from,
    to,
    start: start.value,
    isStartUnknown: start.unknown > 0,
    end: addUp(there.map(({ end }) => end)).value,
    change,
    steps,
    added: sumOf('opening'),
    unexplained: sumOf('unexplained'),
  };
}

/** An unknown change counts an account once, whatever its links. */
function addTotals(rows: ReadonlyArray<{ change: Total }>): Total {
  return {
    value: addUp(rows.map(({ change }) => change.value)).value,
    unknown: rows.filter(({ change }) => change.unknown > 0).length,
  };
}

/** Whether it was there when the month began, at a balance nobody knows. */
export function hasUnknownStart({
  account,
  start,
}: {
  account: WealthAccount;
  start: number | null;
}) {
  return (
    start === null && (account.balance === null || account.knownFrom !== null)
  );
}

// An account added during the period had no start; one whose balance is not
// known has an unknown one.
function startOf(
  rows: ReadonlyArray<{ account: WealthAccount; start: number | null }>,
): Total {
  const known = rows.filter(({ start }) => start !== null);
  return {
    value:
      known.length === 0
        ? null
        : known.reduce((sum, { start }) => sum + (start ?? 0), 0),
    unknown: rows.filter(hasUnknownStart).length,
  };
}
