// The app's report of what bank sync holds back: checked, then applied as any
// source's report is.
import { isAmount, isRecord, isTextOrNull, readReportDay } from './app-reports';
import type { AlertService } from './service';
import { heldAttention } from './sources/held-attention';
import type { HeldFound } from './sources/held-attention';

/** A bound on the payload; the app sends no more than this. */
const MAX_HELD = 500;
const MAX_NAME = 200;
const TOPIC = /^[\x21-\x7e]{1,200}$/;

type HeldReport = { today: string; held: HeldFound[] };

function readHeld(raw: unknown): HeldFound | null {
  if (!isRecord(raw)) return null;
  const { topic, accountName, count } = raw;
  if (
    typeof topic !== 'string' ||
    !TOPIC.test(topic) ||
    !isTextOrNull(accountName) ||
    !isAmount(count) ||
    count === 0
  ) {
    return null;
  }
  return {
    topic,
    accountName: accountName && accountName.slice(0, MAX_NAME),
    count,
  };
}

/** The report, or null when it is not one, or not of today anywhere. */
export function parseHeldReport(raw: unknown, now: number): HeldReport | null {
  const today = readReportDay(raw, now);
  if (today === null || !isRecord(raw)) return null;
  if (!Array.isArray(raw.held) || raw.held.length > MAX_HELD) return null;
  const held = raw.held.map(readHeld).filter(entry => entry !== null);
  const topics = new Set(held.map(({ topic }) => topic));
  return topics.size === raw.held.length ? { today, held } : null;
}

/** Applies a budget's report, and returns the alert if it is news. */
export function applyHeldReport(
  alerts: AlertService,
  budgetId: string,
  userId: string,
  { today, held }: HeldReport,
  now: number,
): string[] {
  const report = heldAttention({
    budgetId,
    today,
    held,
    known: alerts.eventsSince('held.attention', 0),
    keyOf: key => alerts.keyFor('held.attention', key),
    seen: new Set(alerts.marks('held.attention').keys()),
  });
  return report ? alerts.apply(report, now, now, userId).surfaced : [];
}
