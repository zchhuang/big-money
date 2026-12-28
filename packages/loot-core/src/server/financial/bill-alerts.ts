// Which bills need the person (W10.4, docs/big-money/ALERTS.md): the account
// one is paid from looks too low for it, or it is overdue. Schedules live in
// the budget, so the app works this out and the server keeps what was told.
import { send } from '#server/main-app';
import { openBudget } from '#shared/ask/budget';
import { readSchedules } from '#shared/ask/upcoming';
import { BILL_DAYS_AHEAD, findBillsToTell } from '#shared/bill-alerts';
import type { PayingAccount, ScheduledMove } from '#shared/bill-alerts';
import { getCurrency } from '#shared/currencies';
import * as monthUtils from '#shared/months';
import type { BillAlertReport } from '#types/models';

import { createAlertReporter } from './alert-reports';
import { sendBillAlertReport } from './alerts';

// Bank amounts are planned in USD until a budget names its currency.
const DEFAULT_CURRENCY = 'USD';

type AskedBudget = ReturnType<typeof openBudget>;

/**
 * What each account holds, and how far its data goes. One kept by hand is as
 * current as the person keeps it; one from a bank goes as far as the last sync
 * into this budget, not as far as what the server collected since.
 */
async function readAccounts(budget: AskedBudget, today: string) {
  const accounts = new Map<string, PayingAccount>();
  const fromBanks: (string | null)[] = [];
  for (const account of await budget.wealth()) {
    if (account.closed) continue;
    const check = account.isLinked
      ? await budget.send('financial-balance-check', { accountId: account.id })
      : null;
    const heardOn = check?.asOf
      ? monthUtils.dayFromDate(new Date(check.asOf))
      : null;
    if (account.isLinked !== false) fromBanks.push(heardOn);
    accounts.set(account.id, {
      isCash: account.class === 'cash',
      balance: account.balance,
      asOf: account.isLinked === false ? today : heardOn,
    });
  }
  const latest = fromBanks
    .filter(day => day !== null)
    .sort()
    .at(-1);
  return {
    accounts,
    heardOn: fromBanks.length === 0 ? today : (latest ?? null),
  };
}

export async function readBillAlerts(
  today: string = monthUtils.currentDay(),
): Promise<BillAlertReport> {
  const budget = openBudget(send, {
    privacy: { rows: true, hideAccounts: false },
    syncedAt: null,
    today,
  });
  const code = (await budget.prefs()).defaultCurrencyCode || DEFAULT_CURRENCY;
  const report = {
    today,
    currency: { code, scale: getCurrency(code).decimalPlaces },
  };
  const { schedules, scheduleAccounts, waiting, nameOf } =
    await readSchedules(budget);
  const occurrences = waiting(monthUtils.addDays(today, BILL_DAYS_AHEAD));
  if (occurrences.length === 0) return { ...report, bills: [], unchecked: [] };

  const [wealth, { accounts, heardOn }] = await Promise.all([
    budget.wealth(),
    readAccounts(budget, today),
  ]);
  const cards = new Set(
    wealth.filter(entry => entry.class === 'card').map(({ id }) => id),
  );
  const names = new Map(wealth.map(({ id, name }) => [id, name]));
  const byId = new Map(schedules.map(schedule => [schedule.id, schedule]));
  const isAbout = new Map<ScheduledMove, boolean>();
  const moves = occurrences.flatMap((occurrence): ScheduledMove[] => {
    const schedule = byId.get(occurrence.scheduleId);
    if (!schedule) return [];
    const { scheduleId, date, amount, flow } = occurrence;
    const target =
      scheduleAccounts.transferAccounts.get(schedule._payee ?? '') ?? null;
    const isOut = (amount ?? 0) <= 0;
    const move = {
      scheduleId,
      date,
      amount,
      account: schedule._account ?? null,
      target,
      // Paying a card is a transfer here, and a bill to the person.
      isBill:
        isOut &&
        (flow === 'payment' ||
          (flow === 'transfer' && target !== null && cards.has(target))),
    };
    isAbout.set(move, occurrence.isAbout);
    return [move];
  });

  const { found, unchecked } = findBillsToTell({
    moves,
    accounts,
    heardOn,
    today,
  });

  async function nameBill({ scheduleId, target }: ScheduledMove) {
    const schedule = byId.get(scheduleId)!;
    // A card's payment without a name of its own goes by the card's.
    return !schedule.name && target !== null
      ? (names.get(target) ?? nameOf(schedule))
      : nameOf(schedule);
  }
  return {
    ...report,
    bills: await Promise.all(
      found.map(async ({ move, reason, short }) => ({
        scheduleId: move.scheduleId,
        date: move.date,
        name: await nameBill(move),
        reason,
        amount: move.amount === null ? null : Math.abs(move.amount),
        isAbout: isAbout.get(move) ?? false,
        accountName:
          move.account === null ? null : (names.get(move.account) ?? null),
        short,
      })),
    ),
    unchecked: unchecked.map(({ scheduleId, date }) => ({ scheduleId, date })),
  };
}

/**
 * Works out the bills that need the person, and tells the server when that
 * changed. Does nothing for a budget no server has, or with these alerts off.
 */
export const reportBillAlerts = createAlertReporter({
  // A server from before these alerts has no such settings.
  read: async profile =>
    profile['bill.attention']?.enabled ? readBillAlerts() : null,
  send: sendBillAlertReport,
});
