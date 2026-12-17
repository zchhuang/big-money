import * as monthUtils from '#shared/months';
import { q } from '#shared/query';
import {
  readOwedAccounts,
  toScheduleAccounts,
} from '#shared/schedule-accounts';
import { getScheduleMonth, sumOccurrences } from '#shared/schedule-month';
import type {
  ScheduleOccurrence,
  ScheduleTransaction,
} from '#shared/schedule-month';
import { getLinkedTransactionsQuery } from '#shared/schedules';
import type { ScheduleEntity } from '#types/models';

import type { AskBudget } from './budget';
import { askError } from './models';
import type { Answered } from './models';

/** How far ahead to look for the next pay. */
const PAYDAY_DAYS = 62;
const MAX_DAYS = 366;
const MAX_LISTED = 60;

export async function readSchedules(budget: AskBudget) {
  const [accounts, payees, prefs, labels, schedules, transactions] =
    await Promise.all([
      budget.accounts(),
      budget.payees(),
      budget.prefs(),
      budget.labels(),
      budget.rows<ScheduleEntity>(
        q('schedules').filter({ completed: false }).select('*'),
      ),
      budget.rows<ScheduleTransaction>(getLinkedTransactionsQuery()),
    ]);
  const owed = await readOwedAccounts(
    budget.query,
    accounts.filter(({ offbudget }) => offbudget === 1).map(({ id }) => id),
  );
  const scheduleAccounts = toScheduleAccounts({
    accounts,
    payees,
    owed,
    choiceOf: id => prefs[`wealth-class-${id}`],
  });
  const payeeNames = new Map(payees.map(({ id, name }) => [id, name]));

  /** A schedule's own name; its payee's only when payees are shared. */
  async function nameOf({ name, _payee }: ScheduleEntity) {
    const own = await budget.text(name);
    if (own) return own;
    const transfer = scheduleAccounts.transferAccounts.get(_payee ?? '');
    if (transfer) return `To or from ${labels.get(transfer) ?? 'an account'}`;
    return (
      (budget.privacy.rows
        ? await budget.text(payeeNames.get(_payee ?? ''))
        : null) ?? 'Unnamed schedule'
    );
  }

  /** What is still to come or late, up to and with a day. */
  function waiting(until: string): ScheduleOccurrence[] {
    return monthUtils
      .rangeInclusive(
        monthUtils.getMonth(budget.today),
        monthUtils.getMonth(until),
      )
      .flatMap(
        month =>
          getScheduleMonth({
            schedules,
            transactions,
            accounts: scheduleAccounts,
            month,
            today: budget.today,
          }).occurrences,
      )
      .filter(
        ({ date, state }) =>
          date <= until &&
          (state === 'overdue' || state === 'due' || state === 'upcoming'),
      );
  }

  return { schedules, transactions, scheduleAccounts, waiting, nameOf };
}

/** Payments due, and money expected, up to a day or the next pay. */
export async function upcoming(
  budget: AskBudget,
  {
    until,
    untilPayday = false,
  }: { until?: string; untilPayday?: boolean } = {},
): Promise<Answered> {
  const { today } = budget;
  if (until !== undefined && until < today) {
    throw askError(`${until} is before today, ${today}.`);
  }
  if (until !== undefined && until > monthUtils.addDays(today, MAX_DAYS)) {
    throw askError('That is more than a year ahead.');
  }
  const { schedules, waiting, nameOf } = await readSchedules(budget);
  const { money } = await budget.currency();
  const leftOut = [
    'Only what is set up as a schedule; other bills are not known.',
  ];

  const payday = untilPayday
    ? (waiting(monthUtils.addDays(today, PAYDAY_DAYS))
        .filter(({ flow, date }) => flow === 'income' && date > today)
        .map(({ date }) => date)
        .sort()
        .at(0) ?? null)
    : null;
  if (untilPayday && payday === null) {
    leftOut.push(
      'No income is scheduled, so the next payday is unknown; this runs to the date given or the end of the month.',
    );
  }
  const end =
    payday ?? until ?? monthUtils.lastDayOfMonth(monthUtils.getMonth(today));
  const found = waiting(end);
  const byId = new Map(schedules.map(entry => [entry.id, entry]));
  const total = (list: readonly ScheduleOccurrence[]) => {
    const { amount, count, isAbout, unknownCount } = sumOccurrences(list);
    return {
      amount: count > 0 && unknownCount === count ? null : money(amount),
      count,
      ...(isAbout ? { isEstimate: true } : {}),
      ...(unknownCount > 0 ? { amountsUnknown: unknownCount } : {}),
    };
  };
  const payments = found.filter(({ flow }) => flow === 'payment');
  if (found.length > MAX_LISTED) {
    leftOut.push(`Only the first ${MAX_LISTED} are listed; totals count all.`);
  }
  return {
    period: { from: today, to: end },
    leftOut,
    data: {
      ...(untilPayday ? { nextPayday: payday } : {}),
      payments: total(payments),
      overdue: total(payments.filter(({ state }) => state === 'overdue')),
      income: total(found.filter(({ flow }) => flow === 'income')),
      items: await Promise.all(
        [...found]
          .sort((a, b) => a.date.localeCompare(b.date))
          .slice(0, MAX_LISTED)
          .map(async ({ scheduleId, date, state, flow, amount, isAbout }) => {
            const schedule = byId.get(scheduleId);
            return {
              date,
              name: schedule ? await nameOf(schedule) : null,
              kind: flow,
              state,
              amount: money(amount),
              ...(isAbout ? { isEstimate: true } : {}),
            };
          }),
      ),
    },
  };
}

/** Scheduled payments whose last amount differs from the one before. */
export async function priceChanges(
  budget: AskBudget,
  { months = 12 }: { months?: number } = {},
): Promise<Answered> {
  const { today } = budget;
  const from = monthUtils.subDays(today, Math.round(months * 30.44));
  const { schedules, transactions, nameOf } = await readSchedules(budget);
  const { money } = await budget.currency();
  let steady = 0;
  let tooFew = 0;
  const changed = [];
  for (const schedule of schedules) {
    const paid = transactions
      .filter(
        ({ schedule: id, amount, date }) =>
          id === schedule.id && amount < 0 && date <= today,
      )
      .sort((a, b) => a.date.localeCompare(b.date));
    const last = paid.at(-1);
    if (!last || paid.length < 2) {
      tooFew++;
      continue;
    }
    // The last payment of another amount, and the first of the new one.
    const index = paid
      .map(({ amount }) => amount !== last.amount)
      .lastIndexOf(true);
    const changedOn = paid[index + 1].date;
    if (index === -1 || changedOn < from) {
      steady++;
      continue;
    }
    const before = paid[index];
    changed.push({
      name: await nameOf(schedule),
      before: money(0 - before.amount),
      now: money(0 - last.amount),
      difference: money(before.amount - last.amount),
      percent: Math.round((last.amount / before.amount - 1) * 1000) / 10,
      changedOn,
      // Such as an electricity bill: another amount is nothing new.
      ...(schedule._amountOp === 'is' ? {} : { usuallyVaries: true }),
    });
  }
  return {
    period: { from, to: today },
    leftOut: [
      'Only payments set up as a schedule, with two or more payments linked to it.',
      ...(tooFew > 0
        ? [`${tooFew} schedule(s) have too few linked payments to compare.`]
        : []),
    ],
    data: {
      unchanged: steady,
      changed: changed.sort(
        (a, b) => (b.difference ?? 0) - (a.difference ?? 0),
      ),
    },
  };
}
