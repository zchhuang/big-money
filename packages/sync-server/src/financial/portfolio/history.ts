import type {
  PortfolioAccountPoint,
  PortfolioHistory,
  PortfolioHistoryPoint,
} from '@actual-app/core/types/models';

import type { Currency } from '#financial/models';

import { addsUp, heldIn, isSameCount, listsCash } from './checkpoints';
import type { Books } from './checkpoints';
import { isAlwaysOpen } from './day-change';
import { coversPeriod, datedBetween, moneyAdded, recordsOf } from './flows';
import type {
  Activity,
  ActivityCoverage,
  HoldingSnapshot,
  Security,
} from './models';
import { isSplitRecord, isSplitSizedPrice } from './split-size';
import { addDays } from './trading-days';
import { valueDays } from './valuation';

// The value history with the money added between its points (W5.1), for one
// account and for all of them. Pure.

/** A trade made this many calendar days ago, over a weekend, has settled. */
const SETTLES_IN = 4;
/** A record not posted this many calendar days on is taken as lost. */
const POSTED_IN = 7;

type Link = { since: number; added: bigint };

/**
 * The days money added is worked out between. From one checkpoint the next is
 * the first day whose records since then add up to what changed; the days
 * passed over have something not posted or not settled. With none in
 * `POSTED_IN` days a record is lost for good, and the count starts again from a
 * later quiet day: one with no record in the days before it, so that nothing
 * can be waiting. The first day must be quiet too.
 * `between` is null when two days do not add up.
 */
function checkpoints(
  dates: readonly string[],
  isQuiet: (day: number) => boolean,
  between: (before: number, now: number) => bigint | null,
): Array<Link | null> {
  const links: Array<Link | null> = dates.map(() => null);
  let from = 0;
  while (from < dates.length - 1) {
    const start = from;
    if (links[from] === null && !isQuiet(from)) {
      from++;
      continue;
    }
    const lastDay = addDays(dates[from + 1], POSTED_IN);
    let day = from + 1;
    for (; day < dates.length && dates[day] <= lastDay; day++) {
      const added = between(from, day);
      if (added === null) continue;
      links[day] = { since: from, added };
      from = day;
      break;
    }
    if (from !== start) continue;
    // The latest days may only be waiting.
    if (day === dates.length) break;
    from++;
  }
  return links;
}

/**
 * An account's value history (`valueHistory`), each checkpoint with the net
 * money put in since the one before.
 */
export function accountHistory(
  snapshots: readonly HoldingSnapshot[],
  activity: readonly Activity[],
  coverage: readonly ActivityCoverage[],
  securities: ReadonlyMap<string, Security>,
  holdingIds: ReadonlyMap<string, string>,
  currency: Currency,
): PortfolioAccountPoint[] {
  const books: Books = {
    securities,
    holdingIds,
    currency,
    hasCash: listsCash(snapshots, securities),
  };
  const bySource = new Map<string, Activity[]>();
  const days = valueDays(snapshots, securities, currency).map(day => {
    const { source } = day.snapshot;
    const key = `${source.provider}:${source.connectionId}`;
    // The connection this point came from: after a relink two of them report
    // the same days.
    const records = bySource.get(key) ?? recordsOf(activity, source);
    bySource.set(key, records);
    return {
      ...day,
      records,
      held: heldIn(day.snapshot, books),
      covered: coverage.find(
        entry =>
          entry.source.provider === source.provider &&
          entry.source.connectionId === source.connectionId,
      ),
    };
  });

  const idOf = (id: string) => holdingIds.get(id) ?? id;
  /**
   * Whether a holding shows the new price of a split without its record, or
   * the record without the price. Its value is wrong by the split
   * then, so the day is no checkpoint. A real move of that size looks the
   * same; the day after compares with the checkpoint before both.
   */
  function isSplitPending(index: number) {
    const before = days[index - 1];
    const now = days[index];
    if (!before) return false;
    const prices = new Map(
      before.snapshot.positions.map(({ securityId, price }) => [
        idOf(securityId),
        price,
      ]),
    );
    const split = new Set(
      datedBetween(now.records, before.date, now.date)
        .filter(isSplitRecord)
        .map(({ securityId }) => securityId && idOf(securityId)),
    );
    return now.snapshot.positions.some(({ securityId, price }) => {
      const id = idOf(securityId);
      const last = prices.get(id);
      if (!price || !last || isAlwaysOpen(securities.get(securityId))) {
        return false;
      }
      return split.has(id) !== isSplitSizedPrice(last, price);
    });
  }
  function isQuiet(index: number) {
    const { date, records, covered, snapshot } = days[index];
    const after = addDays(date, -SETTLES_IN);
    return (
      !isSplitPending(index) &&
      coversPeriod(
        covered,
        { from: addDays(after, 1), to: date },
        snapshot.observedAt,
      ) &&
      datedBetween(records, after, date).length === 0
    );
  }
  function between(from: number, to: number) {
    const before = days[from];
    const now = days[to];
    if (
      isSplitPending(to) ||
      !coversPeriod(
        now.covered,
        { from: addDays(before.date, 1), to: now.date },
        now.snapshot.observedAt,
      ) ||
      // From nothing to something, or back, is an account opened, closed or
      // dropped by its source. Which one is not known.
      (before.snapshot.positions.length === 0) !==
        (now.snapshot.positions.length === 0) ||
      !isSameUnvalued(before, now)
    ) {
      return null;
    }
    const records = datedBetween(now.records, before.date, now.date);
    return addsUp(before.held, now.held, records, books)
      ? moneyAdded(records, securities, currency)
      : null;
  }
  // A holding that gained or lost its price moved the value by its worth, and
  // one with no price, bought or sold, by what was paid.
  function isSameUnvalued(
    before: (typeof days)[number],
    now: (typeof days)[number],
  ) {
    const ids = now.unvalued.map(idOf);
    return (
      before.unvalued.map(idOf).join() === ids.join() &&
      ids.every(id =>
        isSameCount(
          before.held.shares.get(id) ?? 0n,
          now.held.shares.get(id) ?? 0n,
        ),
      )
    );
  }

  const links = checkpoints(
    days.map(({ date }) => date),
    isQuiet,
    between,
  );
  return days.map(({ date, total, unknownValues }, index) => {
    const link = links[index];
    return {
      date,
      value: total,
      unknownValues,
      added: link && {
        code: currency.code,
        scale: currency.scale,
        minor: link.added.toString(),
      },
      addedSince: link && days[link.since].date,
    };
  });
}

/**
 * The run of checkpoints each point is in, and the money added since it
 * began. Two points of one run can be compared.
 */
function runsOf(history: readonly PortfolioAccountPoint[]) {
  const runs: Array<{ run: number; added: bigint } | null> = history.map(
    () => null,
  );
  const indexOf = new Map(history.map(({ date }, index) => [date, index]));
  history.forEach(({ added, addedSince }, index) => {
    const since = addedSince === null ? undefined : indexOf.get(addedSince);
    if (added === null || since === undefined) return;
    const start = runs[since] ?? { run: since, added: 0n };
    runs[since] = start;
    runs[index] = { run: start.run, added: start.added + BigInt(added.minor) };
  });
  return runs;
}

/**
 * The accounts' histories added up, one series per currency, by code. An
 * account keeps its value until its next point. Its first value is `started`:
 * it was there before it was first read, so the market did not make it and
 * nobody put it in that day. Null when an account's first value is unknown.
 * Money added is since the last day every account has a checkpoint with.
 */
export function portfolioHistory(
  accounts: ReadonlyArray<{
    currency: Currency;
    history: readonly PortfolioAccountPoint[];
  }>,
): PortfolioHistory[] {
  const byCurrency = new Map<string, Array<(typeof accounts)[number]>>();
  for (const account of accounts) {
    if (account.history.length === 0) continue;
    const key = `${account.currency.code}:${account.currency.scale}`;
    byCurrency.set(key, [...(byCurrency.get(key) ?? []), account]);
  }
  return [...byCurrency.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([, members]) => {
      const { code, scale } = members[0].currency;
      const money = (minor: bigint) => ({
        code,
        scale,
        minor: minor.toString(),
      });
      const dates = [
        ...new Set(members.flatMap(m => m.history.map(({ date }) => date))),
      ].sort();
      const runs = members.map(({ history }) => runsOf(history));
      const next = members.map(() => 0);
      // Where each account's history stood on each date; -1 before its first.
      const at: number[][] = [];

      function addedBetween(before: readonly number[], now: readonly number[]) {
        let added = 0n;
        for (const [member, index] of now.entries()) {
          // One first read in between starts from its first value.
          const from = Math.max(before[member], 0);
          if (index <= 0 || index === from) continue;
          const start = runs[member][from];
          const end = runs[member][index];
          if (!end) return 'never';
          if (!start) return before[member] < 0 ? 'never' : 'not-yet';
          if (start.run !== end.run) return 'never';
          added += end.added - start.added;
        }
        return added;
      }
      function lastCheckpoint(now: readonly number[]) {
        for (let index = at.length - 1; index >= 0; index--) {
          const added = addedBetween(at[index], now);
          if (added === 'never') return null;
          if (added !== 'not-yet') return { added, since: dates[index] };
        }
        return null;
      }

      const points = dates.map((date, position): PortfolioHistoryPoint => {
        let value: bigint | null = null;
        let started: bigint | null = 0n;
        let unknownValues = 0;
        members.forEach(({ history }, index) => {
          if (history[next[index]]?.date === date) {
            const point = history[next[index]];
            if (next[index] === 0) {
              started =
                started === null || point.value === null
                  ? null
                  : started + BigInt(point.value.minor);
            }
            next[index]++;
          }
          const current = history[next[index] - 1];
          if (!current) return;
          unknownValues += current.unknownValues;
          if (current.value !== null) {
            value = (value ?? 0n) + BigInt(current.value.minor);
          }
        });
        const now = next.map(count => count - 1);
        const link = position === 0 ? null : lastCheckpoint(now);
        at.push(now);
        return {
          date,
          value: value === null ? null : money(value),
          unknownValues,
          // Nothing is before the first day.
          added: position === 0 ? money(0n) : link && money(link.added),
          addedSince: link && link.since,
          started: started === null ? null : money(started),
        };
      });
      return { currency: { code, scale }, points };
    });
}
