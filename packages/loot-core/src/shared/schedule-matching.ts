import * as monthUtils from './months';

// What makes a way of matching unlikely, in periods, beside the days between
// each payment and its date. Chosen against each other:
/**
 * Passing over a date. With `SHARED`, more than one period and less than two:
 * a missed date just before one paid twice was paid late, but a date missed
 * long ago does not pull every payment since back by one.
 */
const PASSED_OVER = 0.43;
/** Two whole payments on one date, rather than one each on two dates. */
const SHARED = 1.2;
/** Another part of a payment made in parts. */
const IN_PARTS = 0.1;
/** Being for no date at all. */
const ALONE = 1.5;

/** How far ahead of its date a payment can be, in periods. */
const MOST_EARLY = 0.72;
/** How far behind, when nothing nearer is free. */
const MOST_LATE = 2;
/** Parts of a payment do not come to much more than the whole. */
const WHOLE = 1.25;

type Payment = { id: string; date: string; amount: number };

type Match<T> = {
  cost: number;
  /** The last payment matched, and those before it. */
  payment: T | null;
  /** Where its date is in `dates`; null before the first. */
  at: number | null;
  /** What was paid towards that date so far. */
  amount: number;
  before: Match<T> | null;
};

type Options<T> = {
  payments: readonly T[];
  dates: readonly string[];
  /** How far apart the dates are, about. */
  periodDays: number;
  /** The first date there ever was; null when that is not known. */
  firstDate: string | null;
  /** The date the app is waiting on, which a payment can be very late for. */
  waitingDate: string | null;
  /** What is expected each time; null when unknown. */
  expectedAmount: number | null;
};

/**
 * The earliest and latest dates that can be for any of the payments. Dates
 * outside these change nothing, so every caller gets the same answer.
 */
export function getMatchingRange(
  payments: ReadonlyArray<Pick<Payment, 'date'>>,
  periodDays: number,
): { start: string; end: string } | null {
  if (payments.length === 0) {
    return null;
  }
  const days = payments.map(({ date }) => date).sort();
  return {
    start: monthUtils.subDays(days[0], Math.ceil(periodDays * MOST_LATE)),
    end: monthUtils.addDays(
      days[days.length - 1],
      Math.floor(periodDays * MOST_EARLY),
    ),
  };
}

/**
 * Decides which due date each payment is for, over all of a schedule's
 * payments at once and in order. Of every way to match them it takes the
 * likeliest: the one where payments are nearest their dates, allowing for a
 * habit of paying some days early or late, with the fewest dates passed over
 * and the fewest paid twice. A payment far from every date is for none.
 *
 * `dates` must cover `getMatchingRange` and be in order.
 */
export function matchPayments<T extends Payment>(
  options: Options<T>,
): { byDate: Map<string, T[]>; others: T[] } {
  const payments = [...options.payments].sort(
    (a, b) => compare(a.date, b.date) || compare(a.id, b.id),
  );
  const inOrder = { ...options, payments };

  const best = cheapest(
    getHabits(inOrder).map(habit => matchWithHabit(inOrder, habit)),
  );
  const byDate = new Map<string, T[]>();
  for (
    let step = best;
    step?.payment != null && step.at != null;
    step = step.before
  ) {
    const date = options.dates[step.at];
    byDate.set(date, [step.payment, ...(byDate.get(date) ?? [])]);
  }
  payOldestOwed(byDate, inOrder);

  const matched = new Set([...byDate.values()].flat());
  return { byDate, others: payments.filter(payment => !matched.has(payment)) };
}

/**
 * How many days late (early, below zero) the payments may usually be: on
 * time, or the middle of how far they are from the date before, or after.
 */
function getHabits({ payments, dates }: Options<Payment>): number[] {
  const late: number[] = [];
  const early: number[] = [];
  let next = 0;
  for (const { date } of payments) {
    while (next < dates.length && dates[next] <= date) {
      next++;
    }
    if (next > 0) {
      late.push(toDay(date) - toDay(dates[next - 1]));
    }
    if (next < dates.length) {
      early.push(toDay(date) - toDay(dates[next]));
    }
  }
  return [...new Set([0, getMiddle(late), getMiddle(early)])];
}

function getMiddle(numbers: number[]) {
  return numbers.sort((a, b) => a - b)[numbers.length >> 1] ?? 0;
}

/** The likeliest way to match, for someone who usually pays `habit` days late. */
function matchWithHabit<T extends Payment>(
  {
    payments,
    dates,
    periodDays,
    firstDate,
    waitingDate,
    expectedAmount,
  }: Options<T>,
  habit: number,
): Match<T> {
  const range = getMatchingRange(payments, periodDays);
  // Dates before the first payment were passed over only if the payments go
  // back as far as the schedule does.
  const isWhole = range && firstDate != null && firstDate >= range.start;
  const firstDay = isWhole ? firstDate : (payments[0]?.date ?? '');
  const start = dates.filter(date => date < firstDay).length;
  const days = dates.map(toDay);
  const waitingAt = waitingDate == null ? -1 : dates.indexOf(waitingDate);

  // The best way to match the payments so far, for each date the last one
  // can be on. Later payments only go to that date or a later one.
  let matches: Array<Match<T>> = [
    {
      cost: getDistanceCost(habit, periodDays),
      payment: null,
      at: null,
      amount: 0,
      before: null,
    },
  ];
  const getPassedCost = ({ at }: Match<T>, until: number) => {
    const from = at == null ? start : at + 1;
    return Math.max(0, until - from) * PASSED_OVER * periodDays;
  };
  let firstNear = 0;
  for (const payment of payments) {
    const paidOn = toDay(payment.date);
    const earliest = paidOn - Math.ceil(periodDays * MOST_LATE);
    const latest = paidOn + Math.floor(periodDays * MOST_EARLY);
    // Payments come in order, so dates too early for one are for the rest.
    while (firstNear < days.length && days[firstNear] < earliest) {
      firstNear++;
    }
    const near = waitingAt >= 0 && waitingAt < firstNear ? [waitingAt] : [];
    for (let at = firstNear; at < days.length && days[at] <= latest; at++) {
      near.push(at);
    }

    const getStepCost = (match: Match<T>, at: number) => {
      if (match.at === at) {
        const isPart =
          expectedAmount != null &&
          Math.abs(match.amount + payment.amount) <=
            Math.abs(expectedAmount) * WHOLE;
        return (isPart ? IN_PARTS : SHARED) * periodDays;
      }
      return getPassedCost(match, at);
    };

    const next = near.flatMap((at): Array<Match<T>> => {
      const daysLate = paidOn - days[at];
      const best = cheapest(
        matches
          .filter(match => match.at == null || match.at <= at)
          .map(match => ({
            match,
            cost:
              match.cost +
              getDistanceCost(daysLate - habit, periodDays) +
              getStepCost(match, at),
          })),
      );
      return best
        ? [
            {
              cost: best.cost,
              payment,
              at,
              amount:
                payment.amount + (best.match.at === at ? best.match.amount : 0),
              before: best.match,
            },
          ]
        : [];
    });
    // For no date: what came before stands as it was.
    const alone = matches.map(match => ({
      ...match,
      cost: match.cost + ALONE * periodDays,
    }));
    matches = keepCheapest([...next, ...alone]);
  }
  // Dates before the last payment were passed over too, if it is for none.
  const lastDay = payments.at(-1)?.date ?? '';
  const end = dates.filter(date => date < lastDay).length;
  return matches
    .map(match => ({ ...match, cost: match.cost + getPassedCost(match, end) }))
    .reduce((best, match) => (match.cost < best.cost ? match : best));
}

/**
 * What being this far from where a payment usually falls counts for. Squared,
 * so that one far off is unlikelier than several a little off; past a whole
 * period it hardly grows, as an old debt can be paid any time.
 */
function getDistanceCost(days: number, periodDays: number) {
  const periods = Math.abs(days) / periodDays;
  const counted =
    periods <= 1 ? periods : Math.min(1 + (periods - 1) / 8, 1.15);
  return counted ** 2 * periodDays;
}

/**
 * A second whole payment for a date pays the oldest one still owed instead,
 * however long ago that was.
 */
function payOldestOwed<T extends Payment>(
  byDate: Map<string, T[]>,
  { dates, waitingDate, expectedAmount }: Options<T>,
) {
  if (waitingDate == null) {
    return;
  }
  for (const date of dates) {
    const payments = byDate.get(date) ?? [];
    const total = payments.reduce((sum, { amount }) => sum + amount, 0);
    const isInParts =
      expectedAmount != null &&
      Math.abs(total) <= Math.abs(expectedAmount) * WHOLE;
    if (payments.length < 2 || isInParts) {
      continue;
    }
    const owed = dates.find(
      other => other >= waitingDate && other < date && !byDate.has(other),
    );
    if (owed == null) {
      continue;
    }
    byDate.set(owed, [payments[0]]);
    byDate.set(date, payments.slice(1));
  }
}

/** A date as a count of days, as the matching compares thousands of them. */
function toDay(date: string) {
  return Date.parse(date) / 86_400_000;
}

function compare(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function cheapest<C extends { cost: number }>(options: readonly C[]): C | null {
  return options.reduce<C | null>(
    (best, option) => (best == null || option.cost < best.cost ? option : best),
    null,
  );
}

/** One match per date it ends on: the rest can never be the best. */
function keepCheapest<T>(matches: ReadonlyArray<Match<T>>): Array<Match<T>> {
  const byDate = new Map<number | null, Match<T>>();
  for (const match of matches) {
    const other = byDate.get(match.at);
    if (other == null || match.cost < other.cost) {
      byDate.set(match.at, match);
    }
  }
  return [...byDate.values()];
}
