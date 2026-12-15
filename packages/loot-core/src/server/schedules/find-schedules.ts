// @ts-strict-ignore
import * as d from 'date-fns';
import { v4 as uuidv4 } from 'uuid';

import { aqlQuery } from '#server/aql';
import * as db from '#server/db';
import { fromDateRepr, toDateRepr } from '#server/models';
import { RSchedule } from '#server/util/rschedule';
import { currentDay, dayFromDate, parseDate } from '#shared/months';
import { q } from '#shared/query';
import { getApproxNumberThreshold } from '#shared/rules';
import { cadenceOf } from '#shared/schedule-discovery';
import { recurConfigToRSchedule } from '#shared/schedules';
import { groupBy } from '#shared/util';
import type { DiscoverScheduleEntity } from '#types/models';

import {
  daysAround,
  findLongPeriodSchedules,
  matchScheduleOccurrences,
} from './discovery';
import type {
  DiscoveryCandidate,
  DiscoveryTransaction,
  LongCadences,
} from './discovery';

function takeDates(config) {
  const schedule = new RSchedule({ rrules: recurConfigToRSchedule(config) });
  return schedule
    .occurrences({ take: 3 })
    .toArray()
    .map(d => d.date);
}

/** An account's scannable transactions by day, in the order the query gave. */
type History = Map<string, DiscoveryTransaction[]>;

function getTransactions(date, history: History) {
  // Newest first, as the ledger query orders them: the first match wins.
  return daysAround(dayFromDate(date))
    .reverse()
    .flatMap(day => history.get(day) ?? []);
}

function schedulesForPattern(baseStart, numDays, baseConfig, history: History) {
  let schedules = [];

  for (let i = 0; i < numDays; i++) {
    const start = d.addDays(baseStart, i);
    let config;
    if (typeof baseConfig === 'function') {
      config = baseConfig(start);

      if (config === false) {
        // Skip this one
        continue;
      }
    } else {
      config = { ...baseConfig, start };
    }

    // Our recur config expects a day string, not a native date format
    config.start = dayFromDate(config.start);

    const data = [];
    const dates = takeDates(config);
    for (const date of dates) {
      data.push({
        date: dayFromDate(date),
        transactions: getTransactions(date, history),
      });
    }

    schedules = schedules.concat(matchScheduleOccurrences(data, config));
  }
  return schedules;
}

function weekly(startDate, history: History) {
  return schedulesForPattern(
    d.subWeeks(parseDate(startDate), 4),
    7 * 2,
    { frequency: 'weekly' },
    history,
  );
}

function every2weeks(startDate, history: History) {
  return schedulesForPattern(
    // 6 weeks would cover 3 instances, but we also scan an addition
    // week back
    d.subWeeks(parseDate(startDate), 7),
    7 * 2,
    { frequency: 'weekly', interval: 2 },
    history,
  );
}

function monthly(startDate, history: History) {
  return schedulesForPattern(
    d.subMonths(parseDate(startDate), 4),
    31 * 2,
    start => {
      // 28 is the max number of days that all months are guaranteed
      // to have. We don't want to go any higher than that because
      // we'll end up skipping months that don't have that day.
      // The use cases of end of month days will be covered with the
      // `monthlyLastDay` pattern;
      if (d.getDate(start) > 28) {
        return false;
      }
      return { start, frequency: 'monthly' };
    },
    history,
  );
}

function monthlyLastDay(startDate, history: History) {
  // We do two separate calls because this pattern doesn't fit into
  // how `schedulesForPattern` works
  const s1 = schedulesForPattern(
    d.subMonths(parseDate(startDate), 3),
    1,
    { frequency: 'monthly', patterns: [{ type: 'day', value: -1 }] },
    history,
  );

  const s2 = schedulesForPattern(
    d.subMonths(parseDate(startDate), 4),
    1,
    { frequency: 'monthly', patterns: [{ type: 'day', value: -1 }] },
    history,
  );

  return s1.concat(s2);
}

function monthly1stor3rd(startDate, history: History) {
  return schedulesForPattern(
    d.subWeeks(parseDate(startDate), 8),
    14,
    start => {
      const day = d.format(start, 'iiii');
      const dayValue = day.slice(0, 2).toUpperCase();

      return {
        start,
        frequency: 'monthly',
        patterns: [
          { type: dayValue, value: 1 },
          { type: dayValue, value: 3 },
        ],
      };
    },
    history,
  );
}

function monthly2ndor4th(startDate, history: History) {
  return schedulesForPattern(
    d.subWeeks(parseDate(startDate), 8),
    14,
    start => {
      const day = d.format(start, 'iiii');
      const dayValue = day.slice(0, 2).toUpperCase();

      return {
        start,
        frequency: 'monthly',
        patterns: [
          { type: dayValue, value: 2 },
          { type: dayValue, value: 4 },
        ],
      };
    },
    history,
  );
}

type Ledger = {
  /** The latest transaction that is not in the future. */
  latestDate: string;
  history: Map<string, DiscoveryTransaction[]>;
};

function isOverdue(latestDate: string, due: Date, period: number) {
  const late = d.differenceInCalendarDays(parseDate(latestDate), due);
  return late > period / 2 + 2;
}

/** The usual days between the last few charges, or null with too few. */
function recentRhythm(charges: string[]) {
  const recent = [...new Set(charges)].sort().slice(-5);
  if (recent.length < 3) return null;
  const gaps = recent
    .slice(1)
    .map((date, i) =>
      d.differenceInCalendarDays(parseDate(date), parseDate(recent[i])),
    )
    .sort((a, b) => a - b);
  return {
    days: gaps[Math.floor(gaps.length / 2)],
    lastDate: recent[recent.length - 1],
  };
}

/**
 * Whether a series ended: its next payment is overdue by more than half a
 * period plus the two days a date may move. Measured against the account's
 * latest transaction, not today, so an account that has not synced for a while
 * keeps its suggestions.
 */
function hasStopped(
  candidate: DiscoveryCandidate,
  { latestDate, history }: Ledger,
): boolean {
  const schedule = new RSchedule({
    rrules: recurConfigToRSchedule(candidate.date),
  });
  // Some patterns are sampled weeks back, so later charges may have kept the
  // series going. One on any other day is a separate purchase.
  const paidDays = new Set(
    schedule
      .occurrences({
        start: parseDate(candidate.evidence.lastDate),
        end: d.addDays(parseDate(latestDate), 2),
      })
      .toArray()
      .flatMap(occurrence => daysAround(dayFromDate(occurrence.date))),
  );
  const threshold = getApproxNumberThreshold(candidate.amount);
  const charges = (history.get(candidate.payee) ?? [])
    .filter(t => Math.abs(t.amount - candidate.amount) <= threshold)
    .map(t => t.date);
  const lastCharge = charges.reduce(
    (last, date) => (paidDays.has(date) && date > last ? date : last),
    candidate.evidence.lastDate,
  );
  // A charge may come two days early: that date is paid, not expected next.
  const [expected, following] = schedule
    .occurrences({
      start: d.startOfDay(d.addDays(parseDate(lastCharge), 3)),
      take: 2,
    })
    .toArray()
    .map(occurrence => occurrence.date);
  const period = d.differenceInCalendarDays(following, expected);

  if (isOverdue(latestDate, expected, period)) return true;

  // Weekly charges also fit every two weeks and once a month. Hold them to
  // the rhythm they really had too, or they would look on time for weeks.
  const rhythm = recentRhythm(charges);
  return (
    rhythm !== null &&
    rhythm.days < period * 0.6 &&
    isOverdue(
      latestDate,
      d.addDays(parseDate(rhythm.lastDate), rhythm.days),
      rhythm.days,
    )
  );
}

/** Whether two matches describe one series: alike in cadence and amount. */
function isSameSeries(a: DiscoveryCandidate, b: DiscoveryCandidate) {
  const threshold = getApproxNumberThreshold(b.amount);
  return (
    cadenceOf(a.date.frequency, a.date.interval) ===
      cadenceOf(b.date.frequency, b.date.interval) &&
    a.amount >= b.evidence.minAmount - threshold &&
    a.amount <= b.evidence.maxAmount + threshold
  );
}

/**
 * The best match that has not stopped, given the best first. Only the best
 * match of each series is judged: a stopped one also matches a day later, or
 * at a slower rhythm, which would look less overdue. Another amount or a
 * yearly charge at the same merchant is a series of its own.
 */
function bestLiveMatch<T extends DiscoveryCandidate>(
  candidates: T[],
  ledgers: Map<string, Ledger>,
): T | undefined {
  const judged: T[] = [];
  for (const candidate of candidates) {
    if (judged.some(best => isSameSeries(candidate, best))) continue;
    if (!hasStopped(candidate, ledgers.get(candidate.account))) {
      return candidate;
    }
    judged.push(candidate);
  }
  return undefined;
}

async function findStartDate(schedule) {
  const conditions = schedule._conditions;
  const dateCond = conditions.find(c => c.field === 'date');
  const amountCond = conditions.find(c => c.field === 'amount');
  let currentConfig = dateCond.value;

  // Read the merchant's history once and step back through it in memory: a
  // query per step costs one for every month of a long-running bill.
  const { data } = await aqlQuery(
    q('transactions')
      .filter({ account: schedule.account, payee: schedule.payee })
      .select(['date', 'amount']),
  );
  const threshold =
    amountCond.op === 'isapprox'
      ? getApproxNumberThreshold(amountCond.value)
      : 0;
  const matchingDates = new Set(
    data
      .filter(t => Math.abs(t.amount - amountCond.value) <= threshold)
      .map(t => t.date),
  );

  function hasTransactionAt(config) {
    const [first] = new RSchedule({ rrules: recurConfigToRSchedule(config) })
      .occurrences({ take: 1 })
      .toArray();
    const day = dayFromDate(first.date);
    const days = dateCond.op === 'isapprox' ? daysAround(day) : [day];
    return days.some(date => matchingDates.has(date));
  }

  while (true) {
    const prevConfig = currentConfig;
    currentConfig = { ...prevConfig };

    switch (currentConfig.frequency) {
      case 'weekly':
        currentConfig.start = dayFromDate(
          d.subWeeks(
            parseDate(currentConfig.start),
            currentConfig.interval || 1,
          ),
        );

        break;
      case 'monthly':
        currentConfig.start = dayFromDate(
          d.subMonths(
            parseDate(currentConfig.start),
            currentConfig.interval || 1,
          ),
        );
        break;
      case 'yearly':
        currentConfig.start = dayFromDate(
          d.subYears(
            parseDate(currentConfig.start),
            currentConfig.interval || 1,
          ),
        );
        break;
      default:
        throw new Error('findStartDate: invalid frequency');
    }

    if (!hasTransactionAt(currentConfig)) {
      // No data, revert back to the last valid value and stop
      currentConfig = prevConfig;
      break;
    }
  }

  return {
    ...schedule,
    date: currentConfig,
    _conditions: conditions.map(c =>
      c.field === 'date' ? { ...c, value: currentConfig } : c,
    ),
  };
}

export async function findSchedules(): Promise<DiscoverScheduleEntity[]> {
  // Patterns to look for:
  // * Weekly
  // * Every two weeks
  // * Monthly on day X
  // * Monthly on every 1st or 3rd day
  // * Monthly on every 2nd or 4th day
  //
  // Search for them approx (+- 2 days) but track which transactions
  // and find the best one...

  const { data: accounts } = await aqlQuery(
    q('accounts').filter({ closed: false }).select('*'),
  );

  let allSchedules = [];

  const longCadences: LongCadences = new Map();
  const ledgers = new Map<string, Ledger>();

  for (const account of accounts) {
    // This runs unattended: let waiting requests through between accounts.
    await new Promise(resolve => setTimeout(resolve, 0));

    // Find latest transaction-ish to start with
    const latestTrans = await db.first<Pick<db.DbViewTransaction, 'date'>>(
      'SELECT date FROM v_transactions WHERE account = ? AND parent_id IS NULL ORDER BY date DESC LIMIT 1',
      [account.id],
    );

    if (latestTrans) {
      const latestDate = fromDateRepr(latestTrans.date);
      const { data: history } = await aqlQuery(
        q('transactions')
          .filter({
            account: account.id,
            schedule: null,
            'payee.transfer_acct': null,
            date: { $lte: latestDate },
          })
          .select('*')
          .options({ splits: 'none' }),
      );
      const historyByDate: History = groupBy(history, 'date');
      // A row entered ahead of time must not make everything look overdue.
      const latestPast = await db.first<Pick<db.DbViewTransaction, 'date'>>(
        'SELECT date FROM v_transactions WHERE account = ? AND parent_id IS NULL AND date <= ? ORDER BY date DESC LIMIT 1',
        [account.id, toDateRepr(currentDay())],
      );
      ledgers.set(account.id, {
        latestDate: latestPast ? fromDateRepr(latestPast.date) : currentDay(),
        history: groupBy(history, 'payee'),
      });
      allSchedules = allSchedules.concat(
        findLongPeriodSchedules(history, longCadences),
        weekly(latestDate, historyByDate),
        every2weeks(latestDate, historyByDate),
        monthly(latestDate, historyByDate),
        monthlyLastDay(latestDate, historyByDate),
        monthly1stor3rd(latestDate, historyByDate),
        monthly2ndor4th(latestDate, historyByDate),
      );
    }
  }

  const grouped = allSchedules.map(s => ({
    ...s,
    group: JSON.stringify([s.account, s.payee, Math.sign(s.amount)]),
  }));
  const schedules = [...groupBy(grouped, 'group').entries()].flatMap(
    ([, schedules]) => {
      schedules.sort(
        (s1, s2) =>
          s2.evidence.lastDate.localeCompare(s1.evidence.lastDate) ||
          s2.rank - s1.rank,
      );
      const winner = bestLiveMatch(schedules, ledgers);
      if (!winner) return [];

      // Convert to schedule and return it
      return {
        id: uuidv4(),
        account: winner.account,
        payee: winner.payee,
        date: winner.date,
        amount: winner.amount,
        evidence: winner.evidence,
        _conditions: [
          { op: 'is', field: 'account', value: winner.account },
          { op: 'is', field: 'payee', value: winner.payee },
          {
            op: winner.exactDate ? 'is' : 'isapprox',
            field: 'date',
            value: winner.date,
          },
          {
            op: winner.exactAmount ? 'is' : 'isapprox',
            field: 'amount',
            value: winner.amount,
          },
        ],
      };
    },
  );

  const finalized: Awaited<ReturnType<typeof findStartDate>> = [];
  for (const schedule of schedules) {
    finalized.push(await findStartDate(schedule));
  }
  return finalized;
}
