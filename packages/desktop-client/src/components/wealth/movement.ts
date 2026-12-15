import * as monthUtils from '@actual-app/core/shared/months';

import { balanceOn } from './composition';
import { addUp, earliestDay, WEALTH_CLASSES } from './wealthModel';
import type { Total, WealthAccount, WealthClass } from './wealthModel';

export type MovementAccount = {
  account: WealthAccount;
  start: number | null;
  /** Null when its balance or its past is unknown. */
  change: number | null;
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
  /** The last day before the month. */
  from: string;
  /** Its last day, or today in the month under way. */
  to: string;
  /** Null when no known account was there yet: not known is not zero. */
  start: number | null;
  end: number | null;
  change: Total;
  steps: MovementStep[];
  /** What first counted in the month: the total moved, and nobody gained. */
  added: { value: number; names: string[] };
  /** The class behind at least half of what went the total's way. */
  mainClass: WealthClass | null;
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

/**
 * How net worth got from the start of a month to its end, class by class.
 * Start, every change and what was added come to the end exactly, for the
 * accounts whose balance is known.
 */
export function buildMovement(
  accounts: readonly WealthAccount[],
  month: string,
  today: string,
): Movement {
  const from = monthUtils.lastDayOfMonth(monthUtils.prevMonth(month));
  const to =
    month === monthUtils.getMonth(today)
      ? today
      : monthUtils.lastDayOfMonth(month);

  const rows = accounts.map(account => {
    const { balance, days, hasHistory, knownFrom } = account;
    const first = days.at(0)?.date;
    // Before the first reading it was there, at a balance nobody knows.
    const isKnown = balance !== null && (knownFrom === null || knownFrom <= to);
    const inMonth = days.filter(({ date }) => date > from && date <= to);
    return {
      account,
      isThere: isKnown ? first !== undefined && first <= to : !account.closed,
      start:
        isKnown && first !== undefined && first <= from
          ? balanceOn(account, from)
          : null,
      end: isKnown ? balanceOn(account, to) : null,
      change:
        isKnown && hasHistory
          ? inMonth.reduce((sum, day) => sum + day.amount - day.opening, 0)
          : null,
      opening: isKnown
        ? inMonth.reduce((sum, { opening }) => sum + opening, 0)
        : 0,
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
        change: addUp(members.map(({ change }) => change)),
        end: addUp(members.map(({ end }) => end)),
        accounts: members
          .filter(({ change }) => change !== 0)
          .sort((a, b) => Math.abs(b.change ?? 0) - Math.abs(a.change ?? 0))
          .map(({ account, start, change, end }) => ({
            account,
            start,
            change,
            end,
          })),
      },
    ];
  });

  const change = addUp(there.map(row => row.change));
  return {
    from,
    to,
    start: startOf(there).value,
    end: addUp(there.map(({ end }) => end)).value,
    change,
    steps,
    added: {
      value: there.reduce((sum, { opening }) => sum + opening, 0),
      names: there
        .filter(({ opening, account }) => opening !== 0 && account.openedOn)
        .map(({ account }) => account.name),
    },
    mainClass: mainClassOf(steps, change.value),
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

// An account added during the month had no start; one whose balance is not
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

function mainClassOf(steps: readonly MovementStep[], total: number | null) {
  if (!total) return null;
  const sameWay = steps
    .map(step => ({ class: step.class, value: step.change.value ?? 0 }))
    .filter(({ value }) => value * total > 0)
    .sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
  // One class alone needs no telling apart.
  if (sameWay.length < 2) return null;
  const all = sameWay.reduce((sum, { value }) => sum + value, 0);
  return sameWay[0].value / all >= 0.5 ? sameWay[0].class : null;
}
