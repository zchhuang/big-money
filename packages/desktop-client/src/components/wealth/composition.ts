import * as monthUtils from '@actual-app/core/shared/months';

import {
  addUp,
  earliestDay,
  holdsLatestOnly,
  WEALTH_CLASSES,
} from './wealthModel';
import type { WealthAccount, WealthClass, WealthRange } from './wealthModel';

/** Zero outward: what is owned stacks up, what is owed stacks down. */
export const STACK_ORDER = [
  'investment',
  'cash',
  'other',
  'loan',
  'card',
] as const satisfies readonly WealthClass[];

export type CompositionMonth = {
  month: string;
  /** Its last day, or today in the month under way. */
  date: string;
  /** Null when no account of the class was there, or none could be read. */
  values: Record<WealthClass, number | null>;
  total: number | null;
  /** An account was still to be counted. */
  isPartial: boolean;
  /** Classes that count a later balance, the only one known. */
  held: WealthClass[];
};

export type Composition = {
  months: CompositionMonth[];
  /** Months between two bars: 1, or more when the history is long. */
  step: number;
};

const MONTHS: Record<WealthRange, number | null> = {
  '1M': 1,
  '3M': 3,
  '6M': 6,
  '1Y': 12,
  All: null,
};

// The most bars that stay readable side by side.
const MAX_BARS = 24;

/** What the account held at the end of a day. */
export function balanceOn({ days }: WealthAccount, date: string) {
  return days.reduce(
    (total, day) => (day.date <= date ? total + day.amount : total),
    0,
  );
}

/**
 * Each class at the end of each month, up to today. Accounts whose balance
 * is unknown are left out of every month. Before a class had an account its
 * value is null: not yet known is not zero.
 */
export function buildComposition(
  accounts: readonly WealthAccount[],
  range: WealthRange,
  today: string,
): Composition {
  const known = accounts.filter(account => account.balance !== null);
  const first = earliestDay(known);
  if (first === null) return { months: [], step: 1 };

  const current = monthUtils.getMonth(today);
  const earliest = monthUtils.getMonth(first);
  const count = MONTHS[range];
  const wanted =
    count === null ? earliest : monthUtils.subMonths(current, count - 1);
  const all = monthUtils.rangeInclusive(
    wanted < earliest ? earliest : wanted,
    current,
  );
  const step = [1, 3, 12].find(size => all.length / size <= MAX_BARS) ?? 12;
  const shown = all.filter((_, index) => (all.length - 1 - index) % step === 0);

  const lastJoin = known.reduce(
    (latest, { openedOn }) =>
      openedOn !== null && openedOn > latest ? openedOn : latest,
    '',
  );
  const months = shown.map(month => {
    const date = month === current ? today : monthUtils.lastDayOfMonth(month);
    const there = known.filter(({ days, isLinked, continuedBy }) => {
      const start = days.at(0)?.date;
      if (start !== undefined) return start <= date;
      // No rows add up to zero. Of a bank account only today's zero is known.
      return continuedBy === null && (isLinked === false || date === today);
    });
    const valueOf = (members: WealthAccount[]) =>
      members.length === 0
        ? null
        : addUp(members.map(account => balanceOn(account, date))).value;
    const values = Object.fromEntries(
      WEALTH_CLASSES.map(entry => [
        entry,
        valueOf(there.filter(account => account.class === entry)),
      ]),
    ) as CompositionMonth['values'];
    return {
      month,
      date,
      values,
      total: valueOf(there),
      isPartial: date < lastJoin,
      held: WEALTH_CLASSES.filter(
        entry =>
          date < today &&
          there.some(
            account => account.class === entry && holdsLatestOnly(account),
          ),
      ),
    };
  });
  return { months, step };
}
