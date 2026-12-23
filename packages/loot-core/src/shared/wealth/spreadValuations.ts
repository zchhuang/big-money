import * as monthUtils from '#shared/months';
import type { PortfolioDailyValue } from '#types/models';

import type { WealthLedger, WealthSources } from './wealthSources';

/**
 * A move in value known only as a whole: made after `from`, up to and with
 * `to`, on days nobody can name.
 */
export type WholeMove = { from: string; to: string };

type Spread = {
  /** The same rows and the same sums, each market move on its own day. */
  totals: WealthLedger['totals'];
  /** By budget account: the months that could not be told apart by day. */
  wholeMoves: Map<string, WholeMove[]>;
};

// The budget counts hundredths; any other scale is left as the month it is.
const BUDGET_SCALE = 2;
const VALUATION = /^big-money:valuation:([^:]+):(\d{4}-\d{2})$/;

/**
 * Each day's part of a month's row, from the values the server read. Null
 * unless they explain the row exactly: one that was reconciled, edited or
 * written from other figures stays whole.
 */
function dailyParts(
  row: WealthLedger['sourceRows'][number],
  month: string,
  values: readonly PortfolioDailyValue[],
) {
  // As the server counts: from the close of the month before, or from the
  // first value there is, which is the starting balance.
  const firstOfMonth = `${month}-01`;
  const before = values.filter(({ date }) => date < firstOfMonth).at(-1);
  const inMonth = values.filter(
    ({ date }) => date >= firstOfMonth && date <= row.date,
  );
  const start = before ?? inMonth.shift();
  if (!start || (inMonth.at(-1) ?? start).date !== row.date) return null;
  let previous = Number(start.minor);
  const parts = inMonth.map(({ date, minor }) => {
    const amount = Number(minor) - previous;
    previous = Number(minor);
    return { date, amount };
  });
  const sum = previous - Number(start.minor);
  return sum === row.amount ? parts : null;
}

/**
 * The budget holds a month's market move as one row, dated on the month's last
 * read (docs/big-money/FINANCIAL_DATA.md, Tracking accounts). Taken as it is, a
 * day would show the whole month's move and the days before it none, so each
 * row is told apart by the values the server read day by day.
 */
export function spreadValuations(
  ledger: Pick<WealthLedger, 'totals' | 'startingRows' | 'sourceRows'> & {
    today: string;
  },
  { portfolio }: Pick<WealthSources<never>, 'portfolio'>,
): Spread {
  const { today } = ledger;
  const daily = new Map(
    (portfolio?.accounts ?? [])
      .filter(({ currency }) => currency.scale === BUDGET_SCALE)
      .map(({ accountId }) => [
        accountId,
        portfolio?.dailyValues?.[accountId] ?? [],
      ]),
  );
  const totals = new Map(
    ledger.totals.map(total => [`${total.account}|${total.date}`, total]),
  );
  const wholeMoves: Spread['wholeMoves'] = new Map();
  // A row dated tomorrow counts today, as in the totals.
  const counted = (date: string) => (date > today ? today : date);
  function add(account: string, day: string, amount: number) {
    const date = counted(day);
    const key = `${account}|${date}`;
    const known = totals.get(key);
    totals.set(key, {
      account,
      date,
      amount: (known?.amount ?? 0) + amount,
    });
  }

  for (const row of ledger.sourceRows) {
    const [, sourceId, month] = VALUATION.exec(row.imported_id) ?? [];
    if (!month || row.amount === 0) continue;
    const parts = dailyParts(row, month, daily.get(sourceId) ?? []);
    if (parts) {
      add(row.account, row.date, -row.amount);
      for (const { date, amount } of parts) add(row.account, date, amount);
      continue;
    }
    const opened = ledger.startingRows
      .filter(({ account }) => account === row.account)
      .reduce<string | null>(
        (first, { date }) => (first === null || date < first ? date : first),
        null,
      );
    const monthBefore = monthUtils.subDays(`${month}-01`, 1);
    const to = counted(row.date);
    const from =
      opened !== null && opened > monthBefore && opened <= to
        ? opened
        : monthBefore;
    wholeMoves.set(row.account, [
      ...(wholeMoves.get(row.account) ?? []),
      { from, to },
    ]);
  }
  return {
    totals: [...totals.values()].sort((a, b) =>
      a.date < b.date ? -1 : a.date > b.date ? 1 : 0,
    ),
    wholeMoves,
  };
}

/**
 * Whether the days after `since`, up to `until`, hold only part of a move that
 * covers more days than they do. How much of it was theirs is then unknown. A
 * longer period takes the whole move: it is off by a few days, not by most of it.
 */
export function cutsWholeMove(
  moves: readonly WholeMove[],
  since: string,
  until: string,
): boolean {
  const days = monthUtils.differenceInCalendarDays(until, since);
  return moves.some(
    ({ from, to }) =>
      to > since &&
      from < until &&
      (from < since || to > until) &&
      monthUtils.differenceInCalendarDays(to, from) > days,
  );
}
