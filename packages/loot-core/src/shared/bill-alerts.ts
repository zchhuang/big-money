import * as monthUtils from './months';

/** How far ahead a bill is looked at. */
export const BILL_DAYS_AHEAD = 3;
/** A payment can take some days, and a weekend, to show up at the bank. */
const LATE_DAYS = 3;
/** A balance older than this does not say what the account holds. */
const BALANCE_DAYS = 3;

/** One date of a schedule that is still to be paid, or to come in. */
export type ScheduledMove = {
  scheduleId: string;
  /** YYYY-MM-DD */
  date: string;
  /** Signed, as on `account`; null when unknown. */
  amount: number | null;
  /** The account it leaves or arrives on; null when the schedule names none. */
  account: string | null;
  /** The account on its other side, for a transfer. */
  target: string | null;
  /** A payment to tell of. The rest only moves the balances. */
  isBill: boolean;
};

export type PayingAccount = {
  /** Holds money to pay with: not a card, a loan or an investment. */
  isCash: boolean;
  /** Null when it is not known. */
  balance: number | null;
  /** The day the budget last heard from its bank; null when not known. */
  asOf: string | null;
};

type BillDate = Pick<ScheduledMove, 'scheduleId' | 'date'>;

export type BillFound = {
  move: ScheduledMove;
  reason: 'low' | 'overdue';
  /** For `low`: what the account lacks once this is paid. Positive. */
  short: number | null;
};

const isInflow = ({ amount }: { amount: number }) => amount > 0;

/** What the moves do to one account, in order; money in comes first on a day. */
function movesOf(account: string, moves: readonly ScheduledMove[]) {
  return moves
    .flatMap(move => {
      if (move.amount === null) return [];
      if (move.account === account) return [{ move, amount: move.amount }];
      if (move.target === account) return [{ move, amount: -move.amount }];
      return [];
    })
    .sort(
      (a, b) =>
        a.move.date.localeCompare(b.move.date) ||
        Number(isInflow(b)) - Number(isInflow(a)),
    );
}

/**
 * The bills that need the person: the paying account looks too low for one
 * due in the next days, or one is overdue. A bill that will just be paid is
 * not in it. `unchecked` are those nothing can be said of now, because the
 * bank's data is behind: silence about them does not mean they are fine.
 */
export function findBillsToTell({
  moves,
  accounts,
  heardOn,
  today,
}: {
  /** Everything scheduled that is not paid, up to `BILL_DAYS_AHEAD`. */
  moves: readonly ScheduledMove[];
  accounts: ReadonlyMap<string, PayingAccount>;
  /** The day any bank was last heard from, for a bill that names no account. */
  heardOn: string | null;
  today: string;
}): { found: BillFound[]; unchecked: BillDate[] } {
  const found: BillFound[] = [];
  const unchecked: BillDate[] = [];
  const waitsUntil = (date: string) => monthUtils.addDays(date, LATE_DAYS);
  const isLate = ({ date }: ScheduledMove) => waitsUntil(date) < today;

  // One alert for a schedule however many of its dates went by: the oldest.
  const late = new Map<string, ScheduledMove>();
  for (const move of moves) {
    if (!move.isBill || !isLate(move)) continue;
    const known = late.get(move.scheduleId);
    if (!known || move.date < known.date) late.set(move.scheduleId, move);
  }
  for (const move of late.values()) {
    const heard =
      move.account === null
        ? heardOn
        : (accounts.get(move.account)?.asOf ?? null);
    // The bank had as long to show the payment as the person did to make it.
    if (heard !== null && waitsUntil(move.date) < heard) {
      found.push({ move, reason: 'overdue', short: null });
    } else {
      unchecked.push(move);
    }
  }

  const last = monthUtils.addDays(today, BILL_DAYS_AHEAD);
  const coming = moves.filter(move => !isLate(move) && move.date <= last);
  for (const [id, { isCash, balance, asOf }] of accounts) {
    if (!isCash) continue;
    const isBillHere = (move: ScheduledMove) =>
      move.isBill && move.account === id;
    if (
      balance === null ||
      asOf === null ||
      asOf < monthUtils.subDays(today, BALANCE_DAYS)
    ) {
      unchecked.push(...coming.filter(isBillHere));
      continue;
    }
    let left = balance;
    for (const { move, amount } of movesOf(id, coming)) {
      left += amount;
      if (left < 0 && isBillHere(move)) {
        found.push({ move, reason: 'low', short: -left });
      }
    }
  }
  return { found, unchecked };
}
