import * as monthUtils from '#shared/months';
import type { AccountEntity, FinancialAccountEntity } from '#types/models';

import { cutsWholeMove } from './spreadValuations';
import type { WholeMove } from './spreadValuations';

/** The groups of the balance sheet, assets first. */
export const ASSET_CLASSES = [
  'cash',
  'investment',
  'property',
  'other',
] as const;
export const LIABILITY_CLASSES = ['card', 'loan'] as const;
export const WEALTH_CLASSES = [...ASSET_CLASSES, ...LIABILITY_CLASSES] as const;
export type WealthClass = (typeof WEALTH_CLASSES)[number];

export const WEALTH_RANGES = ['1W', '1M', '3M', '6M', '1Y', 'All'] as const;
export type WealthRange = (typeof WEALTH_RANGES)[number];

/** One account's rows on one day, added up. */
export type LedgerDay = {
  account: AccountEntity['id'];
  /** YYYY-MM-DD. */
  date: string;
  amount: number;
  /**
   * The part of `amount` that is the account's starting balance: money that
   * was there before the account was, so never a gain.
   */
  opening: number;
};

/** One side of a transfer between two accounts of the budget. */
export type TransferLeg = {
  id: string;
  account: AccountEntity['id'];
  date: string;
  amount: number;
  transfer_id: string;
};

export type WealthAccount = {
  id: AccountEntity['id'];
  name: string;
  closed: boolean;
  class: WealthClass;
  /**
   * A bank account fills it; otherwise it is kept by hand. Null when the
   * server's list could not be read, so nobody can say.
   */
  isLinked: boolean | null;
  /** Null is unknown, never zero. */
  balance: number | null;
  /**
   * Set when the budget's rows and the bank's last reading disagree, with
   * both figures, the day of the reading, and which of them `balance` is.
   */
  disagreement: {
    here: number;
    bank: number;
    readOn: string;
    counts: 'here' | 'bank' | null;
  } | null;
  /** The balance leaves something out, such as holdings with no price. */
  isPartial: boolean;
  /**
   * False when only today's balance is known: a connected loan with no
   * transactions is one starting row that follows the bank's latest figure.
   */
  hasHistory: boolean;
  /**
   * The day it starts to count: when its starting balance was entered, or
   * `knownFrom`. Null when it counts from its first row.
   */
  openedOn: string | null;
  /**
   * The day of the bank's reading, when that is all there is to go by: what
   * the account held before it is unknown.
   */
  knownFrom: string | null;
  /** The account that took over, when its bank account was linked again. */
  continuedBy: { id: AccountEntity['id']; name: string } | null;
  /** The first day the one that took over counts instead. */
  endedOn: string | null;
  /** Accounts that may be the same bank account; all of them still count. */
  maybeSameAs: ReadonlyArray<AccountEntity['id']>;
  /** The last day a row changed it. */
  lastChangedOn: string | null;
  /** Moves in the market known only by the month, not by the day. */
  wholeMoves: WholeMove[];
  days: LedgerDay[];
};

const CLASS_OF_TYPE: Record<FinancialAccountEntity['type'], WealthClass> = {
  bank: 'cash',
  wallet: 'cash',
  credit_card: 'card',
  loan: 'loan',
  investment: 'investment',
  other: 'other',
};

export function isWealthClass(value: unknown): value is WealthClass {
  return WEALTH_CLASSES.some(entry => entry === value);
}

// Whole words only. IRA and HSA in capitals: Ira is also a name.
const INVESTMENT_NAMES = [
  /\b(?:401\s?\(?k|403\s?\(?b|roth|brokerage)\b/i,
  /\b(?:IRA|HSA)\b/,
];
const BANK_NAMES = /\b(?:checking|savings)\b/i;
// Property is off budget, so only an off-budget account's name counts.
const PROPERTY_NAMES =
  /\b(?:house|home|condo|apartment|townhouse|property|real estate|land|rental)\b/i;

/**
 * Where an account goes. The bank says what a connected account is. For one
 * kept by hand, the person's choice, else a guess from what the budget knows:
 * a name that says it is an investment and not checking or savings, whether it is on budget, and whether
 * it started out owed, as a loan from a 401(k) does. A checking account that
 * is overdrawn today started with money, so it stays cash. Off budget, a name
 * such as house, condo or land says it is property.
 */
export function classifyAccount({
  linkedTypes,
  chosen,
  name,
  isOffBudget,
  startedOwed,
}: {
  linkedTypes: ReadonlyArray<FinancialAccountEntity['type']>;
  chosen: unknown;
  name: string;
  isOffBudget: boolean;
  startedOwed: boolean;
}): WealthClass {
  if (linkedTypes.length > 0) return CLASS_OF_TYPE[linkedTypes[0]];
  if (isWealthClass(chosen)) return chosen;
  if (
    !startedOwed &&
    !BANK_NAMES.test(name) &&
    INVESTMENT_NAMES.some(words => words.test(name))
  ) {
    return 'investment';
  }
  if (startedOwed) return isOffBudget ? 'loan' : 'card';
  if (!isOffBudget) return 'cash';
  return !BANK_NAMES.test(name) && PROPERTY_NAMES.test(name)
    ? 'property'
    : 'other';
}

/**
 * Ledger days with both sides of each transfer on the later day, so money
 * on its way between two accounts never looks lost. A side whose other half
 * is still to come stays where it is.
 */
export function alignTransfers(
  days: readonly LedgerDay[],
  legs: readonly TransferLeg[],
  today: string,
): LedgerDay[] {
  const key = (account: string, date: string) => `${account}|${date}`;
  const result = new Map(
    days.map(day => [key(day.account, day.date), { ...day }]),
  );
  function add(account: string, date: string, amount: number) {
    const day = result.get(key(account, date));
    if (day) day.amount += amount;
    else result.set(key(account, date), { account, date, amount, opening: 0 });
  }
  const byId = new Map(legs.map(leg => [leg.id, leg]));
  for (const leg of legs) {
    const other = byId.get(leg.transfer_id);
    if (
      !other ||
      other.transfer_id !== leg.id ||
      other.account === leg.account ||
      other.amount + leg.amount !== 0 ||
      leg.date >= other.date ||
      other.date > today
    ) {
      continue;
    }
    add(leg.account, leg.date, -leg.amount);
    add(leg.account, other.date, leg.amount);
  }
  // Thousands of days; localeCompare takes several times as long.
  return [...result.values()].sort((a, b) =>
    a.date < b.date ? -1 : a.date > b.date ? 1 : 0,
  );
}

function sum(values: readonly number[]) {
  return values.reduce((total, value) => total + value, 0);
}

/**
 * How much the account changed after `since`, up to `today`. Its starting
 * balance is not a change. Null when the balance or its past is unknown.
 */
export function changeSince(
  account: WealthAccount,
  since: string,
  today: string,
): number | null {
  if (
    account.balance === null ||
    !account.hasHistory ||
    cutsWholeMove(account.wholeMoves, since, today)
  ) {
    return null;
  }
  return sum(
    account.days
      .filter(day => day.date > since)
      .map(day => day.amount - day.opening),
  );
}

/** Whether its past is today's balance, held back over days nobody knows. */
export function holdsLatestOnly({
  balance,
  hasHistory,
  knownFrom,
}: WealthAccount): boolean {
  return balance !== null && !hasHistory && knownFrom === null;
}

/** Figures added up, and how many accounts had none to add. */
export type Total = { value: number | null; unknown: number };

/** The sum of what is known; null when nothing is. Zero for no accounts. */
export function addUp(values: ReadonlyArray<number | null>): Total {
  const known = values.filter(value => value !== null);
  return {
    value: known.length === 0 && values.length > 0 ? null : sum(known),
    unknown: values.length - known.length,
  };
}

export type ClassSummary = {
  class: WealthClass;
  balance: Total;
  change: Total;
  /** Those the change counts only in part: they were added after it starts. */
  joins: WealthJoin[];
  /** The accounts to list: a closed one counts in the figures only. */
  accounts: WealthAccount[];
};

/** Each class that holds an account, in balance sheet order. */
export function summarizeClasses(
  accounts: readonly WealthAccount[],
  classes: readonly WealthClass[],
  since: string,
  today: string,
): ClassSummary[] {
  return classes.flatMap(entry => {
    const members = accounts.filter(account => account.class === entry);
    const listed = members.filter(
      account =>
        account.continuedBy === null &&
        (!account.closed || account.balance !== 0),
    );
    const change = addUp(
      members.map(account => changeSince(account, since, today)),
    );
    if (listed.length === 0 && !change.value) return [];
    return [
      {
        class: entry,
        balance: addUp(members.map(account => account.balance)),
        change,
        joins: joinsSince(members, since, today),
        accounts: listed,
      },
    ];
  });
}

export function summarizeTotal(
  accounts: readonly WealthAccount[],
  since: string,
  today: string,
) {
  return {
    balance: addUp(accounts.map(account => account.balance)),
    change: addUp(accounts.map(account => changeSince(account, since, today))),
  };
}

export type WealthPoint = {
  date: string;
  value: number;
  /** An account with a starting balance had not been added by this day. */
  isPartial: boolean;
  /**
   * What it gained or lost since the point before, without what was only
   * added. Null on the first point, and when part of it is unknown.
   */
  change: number | null;
};
export type WealthJoin = { date: string; names: string[] };
export type WealthSeries = {
  points: WealthPoint[];
  /** When accounts were added, and the total moved without a gain. */
  joins: WealthJoin[];
};

// Past this many days the line takes one point a week, ending today.
const DAILY_LIMIT = 190;

const MONTHS_IN = { '1M': 1, '3M': 3, '6M': 6, '1Y': 12 } as const;

/** The last day before the range: changes after it are the range's. */
export function rangeStart(
  range: WealthRange,
  today: string,
  earliest: string | null,
): string {
  const first = earliest ?? today;
  if (range === 'All') return first;
  const start =
    range === '1W'
      ? periodStart('week', today)
      : monthUtils.dayFromDate(
          monthUtils.parseDate(subtractMonths(today, MONTHS_IN[range])),
        );
  return start < first ? first : start;
}

/** Whether the history goes back as far as the range asks. */
export function coversRange(
  range: WealthRange,
  today: string,
  earliest: string | null,
): boolean {
  return (
    range !== 'All' &&
    earliest !== null &&
    rangeStart(range, today, earliest) > earliest
  );
}

function subtractMonths(day: string, months: number) {
  const month = monthUtils.subMonths(monthUtils.getMonth(day), months);
  const last = monthUtils.lastDayOfMonth(month);
  const same = `${month}-${day.slice(8)}`;
  return same > last ? last : same;
}

/**
 * Net worth from `start` to `today`. Accounts whose balance is unknown are
 * left out of every point.
 */
export function buildSeries(
  accounts: readonly WealthAccount[],
  start: string,
  today: string,
): WealthSeries {
  const known = accounts.filter(account => account.balance !== null);
  const opened = known.filter(account => account.openedOn !== null);
  const lastJoin = opened.reduce(
    (latest, { openedOn }) =>
      openedOn !== null && openedOn > latest ? openedOn : latest,
    '',
  );

  const byDate = new Map<string, number>();
  const gains = new Map<string, number>();
  for (const { days } of known) {
    for (const { date, amount, opening } of days) {
      byDate.set(date, (byDate.get(date) ?? 0) + amount);
      gains.set(date, (gains.get(date) ?? 0) + amount - opening);
    }
  }
  const wholeMoves = known.flatMap(account => account.wholeMoves);
  const dates = [...byDate.keys()].sort();

  const all = monthUtils.dayRangeInclusive(start, today);
  const step = all.length > DAILY_LIMIT ? 7 : 1;
  const joinDates = new Set(opened.map(account => account.openedOn));
  const shown = all.filter(
    (date, index) =>
      index === 0 ||
      (all.length - 1 - index) % step === 0 ||
      joinDates.has(date),
  );

  let value = 0;
  let next = 0;
  const points = shown.map((date, index) => {
    let gain = 0;
    while (next < dates.length && dates[next] <= date) {
      value += byDate.get(dates[next]) ?? 0;
      gain += gains.get(dates[next]) ?? 0;
      next++;
    }
    return {
      date,
      value,
      isPartial: date < lastJoin,
      change:
        index === 0 || cutsWholeMove(wholeMoves, shown[index - 1], date)
          ? null
          : gain,
    };
  });

  return { points, joins: joinsSince(accounts, start, today) };
}

/**
 * The accounts added after `since`, by the day. A change since then counts
 * them only from that day: what they gained before it is not known here.
 */
export function joinsSince(
  accounts: readonly WealthAccount[],
  since: string,
  today: string,
): WealthJoin[] {
  const joins = new Map<string, string[]>();
  for (const { balance, openedOn, name } of accounts) {
    if (
      balance !== null &&
      openedOn !== null &&
      openedOn > since &&
      openedOn <= today
    ) {
      joins.set(openedOn, [...(joins.get(openedOn) ?? []), name]);
    }
  }
  return [...joins]
    .map(([date, names]) => ({ date, names }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** The first day any account has a row. */
export function earliestDay(accounts: readonly WealthAccount[]): string | null {
  return accounts.reduce<string | null>((earliest, { days }) => {
    const first = days.at(0)?.date;
    if (first === undefined) return earliest;
    return earliest === null || first < earliest ? first : earliest;
  }, null);
}

/** What a change is measured over: today, the past 7 days, or this month. */
export const CHANGE_PERIODS = ['day', 'week', 'month'] as const;
export type ChangePeriod = (typeof CHANGE_PERIODS)[number];

/** The last day before the period that ends on `end`. */
export function periodStart(period: ChangePeriod, end: string): string {
  if (period === 'month') return monthStart(end);
  return monthUtils.subDays(end, period === 'week' ? 7 : 1);
}

/** The last day of the month before `today`'s. */
export function monthStart(today: string): string {
  return monthUtils.lastDayOfMonth(
    monthUtils.prevMonth(monthUtils.getMonth(today)),
  );
}

/**
 * The change as a percentage of the start, to one decimal. Null when the
 * start was not a whole, positive figure to compare with.
 */
export function percentChange(
  change: Total,
  first: Pick<WealthPoint, 'value' | 'isPartial'> | undefined,
): number | null {
  if (
    change.value === null ||
    change.unknown > 0 ||
    !first ||
    first.isPartial ||
    first.value <= 0
  ) {
    return null;
  }
  return Math.round((change.value / first.value) * 1000) / 10;
}
