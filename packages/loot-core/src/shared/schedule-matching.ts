import * as monthUtils from './months';

/** What each day early counts for, against one a day late: most are late. */
const EARLY = 2;
/** What sharing a date with another payment costs, in periods. */
const SHARED = 0.6;
/** What being for no date at all costs, in periods. */
const ALONE = 1.5;

type Payment = { id: string; date: string };

type Match<T> = {
  cost: number;
  /** The last payment matched, and those before it. */
  payment: T | null;
  date: string | null;
  before: Match<T> | null;
};

/**
 * The earliest and latest dates that can be for any of the payments. Dates
 * outside these change nothing, so every caller gets the same answer.
 */
export function getMatchingRange(
  payments: readonly Payment[],
  periodDays: number,
): { start: string; end: string } | null {
  if (payments.length === 0) {
    return null;
  }
  const days = payments.map(({ date }) => date).sort();
  return {
    start: monthUtils.subDays(days[0], periodDays * 2),
    end: monthUtils.addDays(days[days.length - 1], periodDays),
  };
}

/**
 * Decides which due date each payment is for, over all of a schedule's
 * payments at once. In order, each payment goes to the date it is nearest, a
 * day early counting as two days late. Two share a date only when no free
 * one is about as near: a bill paid in parts, or twice. A payment far from
 * every date is for none.
 *
 * `dates` must cover `getMatchingRange` and be in order.
 */
export function matchPayments<T extends Payment>({
  payments,
  dates,
  periodDays,
  waitingDate,
}: {
  payments: readonly T[];
  dates: readonly string[];
  /** How far apart the dates are, about. */
  periodDays: number;
  /** The date the schedule is waiting on, which a payment can be very late for. */
  waitingDate: string | null;
}): { byDate: Map<string, T[]>; others: T[] } {
  const inOrder = [...payments].sort(
    (a, b) => compare(a.date, b.date) || compare(a.id, b.id),
  );

  // The best way to match the payments so far, for each date the last one
  // can be on. Later payments only go to that date or a later one.
  let matches: Array<Match<T>> = [
    { cost: 0, payment: null, date: null, before: null },
  ];
  let firstNear = 0;
  for (const payment of inOrder) {
    const earliest = monthUtils.subDays(payment.date, periodDays * 2);
    const latest = monthUtils.addDays(payment.date, periodDays);
    // Payments come in order, so dates too early for one are for the rest.
    while (firstNear < dates.length && dates[firstNear] < earliest) {
      firstNear++;
    }
    const near =
      waitingDate != null && waitingDate < earliest ? [waitingDate] : [];
    for (let at = firstNear; at < dates.length && dates[at] <= latest; at++) {
      near.push(dates[at]);
    }

    const next: Array<Match<T>> = near.flatMap(date => {
      const daysLate = monthUtils.differenceInCalendarDays(payment.date, date);
      const distance =
        daysLate < 0 ? -daysLate * EARLY : Math.min(daysLate, periodDays);
      const best = cheapest(
        matches
          .filter(match => match.date == null || match.date <= date)
          .map(match => ({
            match,
            cost:
              match.cost +
              distance +
              (match.date === date ? SHARED * periodDays : 0),
          })),
      );
      return best
        ? [{ cost: best.cost, payment, date, before: best.match }]
        : [];
    });
    // For no date: what came before stands as it was.
    const alone = matches.map(match => ({
      ...match,
      cost: match.cost + ALONE * periodDays,
    }));
    matches = keepCheapest([...next, ...alone]);
  }

  const byDate = new Map<string, T[]>();
  let step: Match<T> | null = cheapest(matches);
  while (step?.payment != null && step.date != null) {
    byDate.set(step.date, [step.payment, ...(byDate.get(step.date) ?? [])]);
    step = step.before;
  }
  const matched = new Set([...byDate.values()].flat());
  return { byDate, others: inOrder.filter(payment => !matched.has(payment)) };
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
  const byDate = new Map<string | null, Match<T>>();
  for (const match of matches) {
    const other = byDate.get(match.date);
    if (other == null || match.cost < other.cost) {
      byDate.set(match.date, match);
    }
  }
  return [...byDate.values()];
}
