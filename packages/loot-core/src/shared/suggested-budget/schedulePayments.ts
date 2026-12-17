import * as monthUtils from '#shared/months';
import type { ScheduleAccounts } from '#shared/schedule-kind';
import {
  getExpectedAmount,
  getNextExpected,
  getScheduleMonth,
} from '#shared/schedule-month';
import type { ScheduleTransaction } from '#shared/schedule-month';
import type { ScheduleEntity } from '#types/models';

import type { HistoryTransaction, LongBill, ScheduledPayment } from './models';

function getEveryMonths({ _date }: ScheduleEntity) {
  if (_date == null || typeof _date === 'string') return 1;
  const interval = _date.interval ?? 1;
  if (_date.frequency === 'yearly') return 12 * interval;
  return _date.frequency === 'monthly' ? interval : 1;
}

/** What its rule sets, else what its last payment or its payee's last had. */
function getCategory(
  { id, _actions, _payee }: ScheduleEntity,
  transactions: readonly HistoryTransaction[],
): string | null {
  const set = (_actions ?? []).find(
    action => action.op === 'set' && action.field === 'category',
  );
  if (set && 'value' in set && typeof set.value === 'string') return set.value;
  const latest = (matches: (entry: HistoryTransaction) => boolean) =>
    transactions
      .filter(entry => entry.category != null && matches(entry))
      .reduce<HistoryTransaction | null>(
        (last, entry) =>
          last == null || entry.date > last.date ? entry : last,
        null,
      )?.category ?? null;
  return (
    latest(entry => entry.schedule === id) ??
    (_payee == null ? null : latest(entry => entry.payee === _payee))
  );
}

/**
 * The schedules as a budget needs them: what is due in the month, paid or not,
 * and the bills that come less often than that. Moves between the budget's own
 * accounts, such as paying a card in it, are not spending.
 */
export function readSchedules({
  schedules,
  linked,
  accounts,
  offBudget,
  payeeNames,
  transactions,
  month,
  today,
}: {
  schedules: readonly ScheduleEntity[];
  linked: readonly ScheduleTransaction[];
  accounts: ScheduleAccounts;
  offBudget: ReadonlySet<string>;
  payeeNames: ReadonlyMap<string, string>;
  transactions: readonly HistoryTransaction[];
  month: string;
  today: string;
}): { scheduled: ScheduledPayment[]; bills: LongBill[] } {
  const spending = schedules.filter(schedule => {
    const target =
      schedule._payee == null
        ? undefined
        : accounts.transferAccounts.get(schedule._payee);
    return (
      (schedule._account == null || !offBudget.has(schedule._account)) &&
      (target == null || offBudget.has(target))
    );
  });
  const about = new Map(
    spending.map(schedule => [
      schedule.id,
      {
        name:
          schedule.name ||
          (schedule._payee == null
            ? null
            : (payeeNames.get(schedule._payee) ?? null)),
        category: getCategory(schedule, transactions),
      },
    ]),
  );

  const { occurrences } = getScheduleMonth({
    schedules: spending,
    transactions: linked,
    accounts,
    month,
    today,
  });
  return {
    scheduled: occurrences.flatMap(
      ({ scheduleId, date, state, amount }): ScheduledPayment[] =>
        // What is owed from an earlier month is not this month's to budget.
        state === 'unmatched' ||
        amount == null ||
        amount >= 0 ||
        !date.startsWith(month)
          ? []
          : [
              {
                scheduleId,
                date,
                amount: 0 - amount,
                ...about.get(scheduleId)!,
              },
            ],
    ),
    bills: spending.flatMap((schedule): LongBill[] => {
      const everyMonths = getEveryMonths(schedule);
      const amount = getExpectedAmount(schedule).amount ?? 0;
      const { name, category } = about.get(schedule.id)!;
      if (
        everyMonths < 2 ||
        amount >= 0 ||
        category == null ||
        schedule.completed
      ) {
        return [];
      }
      const next = getNextExpected({
        schedule,
        transactions: linked,
        accounts,
        after: monthUtils.subDays(today, 1),
      });
      return next == null
        ? []
        : [
            {
              key: schedule.id,
              name,
              payee: schedule._payee,
              scheduleId: schedule.id,
              category,
              amount: 0 - amount,
              everyMonths,
              nextDate: next.date,
            },
          ];
    }),
  };
}
