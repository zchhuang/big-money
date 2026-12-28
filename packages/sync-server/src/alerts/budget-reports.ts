// The app's report of the budgets that are close to their limit or over it:
// checked, then applied as any source's report is.
import type { Money } from '#financial/models';

import { isAmount, isRecord, readAppReport } from './app-reports';
import type { AlertService } from './service';
import { budgetLimits, endedBudgetMonths } from './sources/budget-limit';
import type { BudgetCrossing } from './sources/budget-limit';

const MAX_CROSSINGS = 500;
const MAX_NAME = 200;
const ID = /^[\x21-\x7e]{1,100}$/;

type AppReport = { today: string; crossings: BudgetCrossing[] };

function readCrossing(
  raw: unknown,
  money: (amount: number) => Money,
): BudgetCrossing | null {
  if (!isRecord(raw)) return null;
  const { categoryId, name, level, spent, limit, due } = raw;
  const isMonth = categoryId === null && name === null;
  const isCategory =
    typeof categoryId === 'string' &&
    ID.test(categoryId) &&
    typeof name === 'string';
  if (
    (!isMonth && !isCategory) ||
    (level !== 'close' && level !== 'over') ||
    !isAmount(spent) ||
    !isAmount(limit) ||
    !isAmount(due)
  ) {
    return null;
  }
  return {
    categoryId: isCategory ? categoryId : null,
    name: isCategory ? name.slice(0, MAX_NAME) : null,
    level,
    spent: money(spent),
    limit: money(limit),
    due: money(due),
  };
}

/** The report, or null when it is not one, or not of today anywhere. */
export function parseBudgetReport(raw: unknown, now: number): AppReport | null {
  const report = readAppReport(raw, now);
  if (!report) return null;
  const { today, money, body } = report;
  const { crossings } = body;
  if (!Array.isArray(crossings) || crossings.length > MAX_CROSSINGS) {
    return null;
  }
  const read = crossings.map(entry => readCrossing(entry, money));
  const valid = read.filter(entry => entry !== null);
  const ids = new Set(valid.map(({ categoryId }) => categoryId));
  return valid.length === read.length && ids.size === read.length
    ? { today, crossings: valid }
    : null;
}

/** Applies a budget's report, and returns the alerts that are news. */
export function applyBudgetReport(
  alerts: AlertService,
  budgetId: string,
  userId: string,
  { today, crossings }: AppReport,
  now: number,
): string[] {
  const report = budgetLimits({
    budgetId,
    today,
    crossings,
    known: alerts.eventsSince('budget.limit', 0),
    keyOf: key => alerts.keyFor('budget.limit', key),
    seen: new Set(alerts.marks('budget.limit').keys()),
  });
  return report ? alerts.apply(report, now, now, userId).surfaced : [];
}

/** What an evaluation, which cannot read a budget, has to say of them. */
export function readEndedBudgetMonths(
  alerts: Pick<AlertService, 'eventsSince'>,
  now: number,
) {
  const report = endedBudgetMonths(alerts.eventsSince('budget.limit', 0), now);
  return report ? [report] : [];
}
