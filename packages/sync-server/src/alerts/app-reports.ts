// What the reports of the app share: whose day it is, and in which currency.
import type { Money } from '#financial/models';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Whole minor units, not below zero. */
export function isAmount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export function isTextOrNull(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

export function isDay(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    DAY.test(value) &&
    !Number.isNaN(Date.parse(value))
  );
}

/** The day a report is of; null when it is not of today anywhere. */
export function readReportDay(raw: unknown, now: number): string | null {
  // Every time zone's today is within a day of the server's. A device whose
  // clock is wrong would end alerts that hold, or raise some too early.
  return isRecord(raw) &&
    isDay(raw.today) &&
    Math.abs(Date.parse(raw.today) + DAY_MS / 2 - now) <= 1.5 * DAY_MS
    ? raw.today
    : null;
}

/** Null when it is not a report, or not of today anywhere. */
export function readAppReport(
  raw: unknown,
  now: number,
): {
  today: string;
  money: (amount: number) => Money;
  /** The report itself; the rest of it is still to be checked. */
  body: Record<string, unknown>;
} | null {
  if (!isRecord(raw) || !isRecord(raw.currency)) return null;
  const today = readReportDay(raw, now);
  const { code, scale } = raw.currency;
  if (
    today === null ||
    typeof code !== 'string' ||
    !/^[A-Z]{3}$/.test(code) ||
    typeof scale !== 'number' ||
    !Number.isInteger(scale) ||
    scale < 0 ||
    scale > 8
  ) {
    return null;
  }
  return {
    today,
    money: amount => ({ code, scale, minor: String(amount) }),
    body: raw,
  };
}
