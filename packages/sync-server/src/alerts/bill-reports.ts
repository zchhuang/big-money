// The app's report of the bills that need the person: checked, then applied as
// any source's report is.
import type { Money } from '#financial/models';

import { isAmount, isDay, isRecord, readAppReport } from './app-reports';
import type { AlertService } from './service';
import { billAttention } from './sources/bill-attention';
import type { BillDate, BillFound } from './sources/bill-attention';

/** More than a budget has at once, and a bound on the payload. */
const MAX_BILLS = 500;
const MAX_NAME = 200;
const ID = /^[\x21-\x7e]{1,100}$/;

type BillReport = { today: string; bills: BillFound[]; unchecked: BillDate[] };

function readDate(raw: unknown): BillDate | null {
  if (!isRecord(raw)) return null;
  const { scheduleId, date } = raw;
  return typeof scheduleId === 'string' && ID.test(scheduleId) && isDay(date)
    ? { scheduleId, date }
    : null;
}

function isAmountOrNull(value: unknown): value is number | null {
  return value === null || isAmount(value);
}

function isTextOrNull(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function readBill(
  raw: unknown,
  money: (amount: number) => Money,
): BillFound | null {
  const bill = readDate(raw);
  if (!bill || !isRecord(raw)) return null;
  const { name, reason, amount, isAbout, accountName, short } = raw;
  if (
    typeof name !== 'string' ||
    (reason !== 'low' && reason !== 'overdue') ||
    !isAmountOrNull(amount) ||
    typeof isAbout !== 'boolean' ||
    !isTextOrNull(accountName) ||
    !isAmountOrNull(short) ||
    // How much is lacking is what a low account is told with.
    (reason === 'low') !== (short !== null)
  ) {
    return null;
  }
  return {
    ...bill,
    name: name.slice(0, MAX_NAME),
    reason,
    amount: amount === null ? null : money(amount),
    isAbout,
    accountName: accountName && accountName.slice(0, MAX_NAME),
    short: short === null ? null : money(short),
  };
}

/** Every entry read, or null when one is not valid or is there twice. */
function readAll<T extends BillDate>(
  raw: unknown,
  read: (entry: unknown) => T | null,
): T[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_BILLS) return null;
  const valid = raw.map(read).filter(entry => entry !== null);
  const dates = new Set(valid.map(bill => `${bill.scheduleId} ${bill.date}`));
  return dates.size === raw.length ? valid : null;
}

/** The report, or null when it is not one, or not of today anywhere. */
export function parseBillReport(raw: unknown, now: number): BillReport | null {
  const report = readAppReport(raw, now);
  if (!report) return null;
  const { today, money, body } = report;
  const bills = readAll(body.bills, entry => readBill(entry, money));
  const unchecked = readAll(body.unchecked, readDate);
  return bills && unchecked ? { today, bills, unchecked } : null;
}

/** Applies a budget's report, and returns the alerts that are news. */
export function applyBillReport(
  alerts: AlertService,
  budgetId: string,
  userId: string,
  { today, bills, unchecked }: BillReport,
  now: number,
): string[] {
  const report = billAttention({
    budgetId,
    today,
    bills,
    unchecked,
    known: alerts.eventsSince('bill.attention', 0),
    keyOf: key => alerts.keyFor('bill.attention', key),
    seen: new Set(alerts.marks('bill.attention').keys()),
  });
  return report ? alerts.apply(report, now, now, userId).surfaced : [];
}
