// Which budgets are close to their limit or over it (W10,
// docs/big-money/ALERTS.md). Only the app can read the budget, so it works
// this out and reports it; the server keeps what was told and sends it on.
import { send } from '#server/main-app';
import { openBudget } from '#shared/ask/budget';
import { readSchedules } from '#shared/ask/upcoming';
import {
  getCategoryPaymentsQuery,
  getCrossings,
  isPlannedBill,
} from '#shared/budget-alerts';
import type { CategoryPayment } from '#shared/budget-alerts';
import { isSpendingDue } from '#shared/budget-month-line';
import { buildOverTime, toMonthCells } from '#shared/budget-over-time';
import { getCurrency } from '#shared/currencies';
import * as monthUtils from '#shared/months';
import type { BudgetAlertReport, BudgetAlertSettings } from '#types/models';

import { getAlertSettings, sendBudgetAlertReport } from './alerts';
import { session } from './session';

/** The same report is not sent twice within this time. */
const REPEAT_AFTER_MS = 60 * 60_000;
// Bank amounts are planned in USD until a budget names its currency.
const DEFAULT_CURRENCY = 'USD';

let last: { budget: string; report: string; at: number } | null = null;

type AskedBudget = ReturnType<typeof openBudget>;

async function readMonth(budget: AskedBudget) {
  const month = monthUtils.getMonth(budget.today);
  const budgetType =
    (await budget.prefs()).budgetType === 'tracking' ? 'tracking' : 'envelope';
  // Asking for the bounds also makes the sheet of a month that just began.
  await send('get-budget-bounds');
  const cells = await (budgetType === 'tracking'
    ? send('tracking-budget-month', { month })
    : send('envelope-budget-month', { month }));
  return buildOverTime({
    budgetType,
    groups: await budget.categories(),
    sheets: [toMonthCells(month, cells)],
    selected: month,
    current: month,
  });
}

/** What scheduled payments still take from this month. */
async function readDue(budget: AskedBudget) {
  const [{ schedules, scheduleAccounts, waiting }, accounts] =
    await Promise.all([readSchedules(budget), budget.accounts()]);
  const byId = new Map(schedules.map(schedule => [schedule.id, schedule]));
  const offBudget = new Set(
    accounts.filter(({ offbudget }) => offbudget).map(({ id }) => id),
  );
  return waiting(monthUtils.lastDayOfMonth(budget.today)).reduce(
    (total, occurrence) => {
      const schedule = byId.get(occurrence.scheduleId);
      return schedule &&
        isSpendingDue(occurrence, schedule, scheduleAccounts, offBudget)
        ? total - (occurrence.amount ?? 0)
        : total;
    },
    0,
  );
}

export async function readBudgetAlerts(
  settings: BudgetAlertSettings,
  today: string = monthUtils.currentDay(),
): Promise<BudgetAlertReport> {
  const budget = openBudget(send, {
    privacy: { rows: false, hideAccounts: false },
    syncedAt: null,
    today,
  });
  const code = (await budget.prefs()).defaultCurrencyCode || DEFAULT_CURRENCY;
  const scale = getCurrency(code).decimalPlaces;
  const crossings = getCrossings(
    await readMonth(budget),
    settings.month ? await readDue(budget) : 0,
    { today, unit: 10 ** scale, settings },
  );

  const close = crossings.flatMap(({ level, categoryId }) =>
    level === 'close' && categoryId ? [categoryId] : [],
  );
  const payments =
    close.length > 0
      ? await budget.rows<CategoryPayment>(
          getCategoryPaymentsQuery(close, today),
        )
      : [];
  return {
    today,
    currency: { code, scale },
    crossings: crossings.filter(
      crossing =>
        crossing.level === 'over' ||
        crossing.categoryId === null ||
        !isPlannedBill(crossing, payments, today),
    ),
  };
}

/**
 * Works out the budgets that are close or over, and tells the server when that
 * changed. Does nothing for a budget no server has, or with these alerts off.
 */
export async function reportBudgetAlerts(): Promise<{ sent: boolean }> {
  const current = await session();
  if ('error' in current) return { sent: false };
  const settings = await getAlertSettings();
  if ('error' in settings) return { sent: false };
  // A server from before these alerts has no such settings.
  const choices = settings.data.profile['budget.limit'];
  if (!choices?.enabled) {
    last = null;
    return { sent: false };
  }

  const budget = current.headers['X-Actual-File-Id'];
  const report = await readBudgetAlerts(choices);
  const text = JSON.stringify(report);
  if (
    last?.budget === budget &&
    last.report === text &&
    Date.now() - last.at < REPEAT_AFTER_MS
  ) {
    return { sent: false };
  }
  // The budget was changed for another one meanwhile: its names and figures
  // are not this one's.
  const now = await session();
  if ('error' in now || now.headers['X-Actual-File-Id'] !== budget) {
    return { sent: false };
  }
  const result = await sendBudgetAlertReport(report);
  if ('error' in result) return { sent: false };
  last = { budget, report: text, at: Date.now() };
  return { sent: true };
}
