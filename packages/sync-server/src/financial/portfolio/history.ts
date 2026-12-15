import type {
  PortfolioAccountPoint,
  PortfolioHistory,
  PortfolioHistoryPoint,
} from '@actual-app/core/types/models';

import type { Currency } from '#financial/models';

import { holdingsChange, listsCash } from './explanation';
import { moneyAdded } from './flows';
import type {
  Activity,
  ActivityCoverage,
  HoldingSnapshot,
  Security,
} from './models';
import { valueDays } from './valuation';

// The value history with the money added between its points (W5.1), for one
// account and for all of them. Pure.

/**
 * An account's value history (`valueHistory`), each point with the net money
 * put in since the one before.
 */
export function accountHistory(
  snapshots: readonly HoldingSnapshot[],
  activity: readonly Activity[],
  coverage: readonly ActivityCoverage[],
  securities: ReadonlyMap<string, Security>,
  currency: Currency,
): PortfolioAccountPoint[] {
  const days = valueDays(snapshots, securities, currency);
  const hasCash = listsCash(snapshots, securities);
  const held = ({ snapshot, cash }: (typeof days)[number]) => ({
    snapshot,
    cash: hasCash && cash ? BigInt(cash.minor) : null,
  });
  return days.map((day, index) => {
    const { date, snapshot, total, unknownValues } = day;
    const previous = days.at(index - 1);
    let added: bigint | null = null;
    // From nothing to something, or back, is an account opened, closed or
    // dropped by its source. Which one is not known.
    if (
      index > 0 &&
      previous &&
      (previous.snapshot.positions.length === 0) ===
        (snapshot.positions.length === 0) &&
      // A holding that gained or lost its price moved the value by its worth.
      previous.unknownValues === unknownValues
    ) {
      added = moneyAdded(
        activity,
        // The connection this point came from: after a relink two of them
        // report the same days.
        coverage.find(
          ({ source }) =>
            source.provider === snapshot.source.provider &&
            source.connectionId === snapshot.source.connectionId,
        ),
        securities,
        currency,
        {
          after: previous.date,
          upTo: date,
          heldAt: snapshot.observedAt,
          isFirstStep: index === 1,
          change: holdingsChange(held(previous), held(day), securities),
        },
      );
    }
    return {
      date,
      value: total,
      unknownValues,
      added:
        added === null
          ? null
          : {
              code: currency.code,
              scale: currency.scale,
              minor: added.toString(),
            },
    };
  });
}

/**
 * The accounts' histories added up, one series per currency, by code. An
 * account keeps its value until its next point. Its first value is `started`:
 * it was there before it was first read, so the market did not make it and
 * nobody put it in that day. Null when an account's first value is unknown.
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
      const next = members.map(() => 0);
      const points = dates.map((date): PortfolioHistoryPoint => {
        let value: bigint | null = null;
        let added: bigint | null = 0n;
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
            } else {
              added =
                added === null || point.added === null
                  ? null
                  : added + BigInt(point.added.minor);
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
        return {
          date,
          value: value === null ? null : money(value),
          unknownValues,
          added: added === null ? null : money(added),
          started: started === null ? null : money(started),
        };
      });
      return { currency: { code, scale }, points };
    });
}
