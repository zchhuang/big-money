// The app's report of the budgets that are close to their limit or over it:
// checked, then applied as any source's report is.
import type { Money } from '#financial/models';

import type { AlertService } from './service';
import { budgetLimits, endedBudgetMonths } from './sources/budget-limit';
import type { BudgetCrossing } from './sources/budget-limit';

const MAX_CROSSINGS = 500;
const MAX_NAME = 200;
const ID = /^[\x21-\x7e]{1,100}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

type AppReport = { today: string; crossings: BudgetCrossing[] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isAmount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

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
  if (!isRecord(raw) || !isRecord(raw.currency)) return null;
  const { today, crossings } = raw;
  const { code, scale } = raw.currency;
  if (
    typeof today !== 'string' ||
    !DAY.test(today) ||
    // Every time zone's today is within a day of the server's. A device whose
    // clock is wrong would end this month's alerts, or start a later month's.
    !(Math.abs(Date.parse(today) + DAY_MS / 2 - now) <= 1.5 * DAY_MS) ||
    typeof code !== 'string' ||
    !/^[A-Z]{3}$/.test(code) ||
    typeof scale !== 'number' ||
    !Number.isInteger(scale) ||
    scale < 0 ||
    scale > 8 ||
    !Array.isArray(crossings) ||
    crossings.length > MAX_CROSSINGS
  ) {
    return null;
  }
  const read = crossings.map(entry =>
    readCrossing(entry, amount => ({ code, scale, minor: String(amount) })),
  );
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
