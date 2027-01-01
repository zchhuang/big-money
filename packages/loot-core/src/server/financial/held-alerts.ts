// What bank sync holds back that waits for the person (W10.4,
// docs/big-money/ALERTS.md). It depends on the budget's own rows, so the app
// works this out and the server keeps what was told.
import * as db from '#server/db';
import { send } from '#server/main-app';
import { waitsForPerson } from '#shared/held';
import * as monthUtils from '#shared/months';
import type { HeldAlertReport, HeldRow } from '#types/models';

import { createAlertReporter } from './alert-reports';
import { sendHeldAlertReport } from './alerts';

/** The most the server takes at once. */
const MAX_TOPICS = 500;

/**
 * What is told once. A closed account holds back every transaction its bank
 * still sends: that is one thing to tell, not one more each day.
 */
function topicOf({ reason, account, key }: HeldRow) {
  return reason === 'account-unavailable' && account !== null
    ? `closed:${account}`
    : key;
}

/** Null when the server cannot say what the bank wants. */
export async function readHeldAlerts(
  today: string = monthUtils.currentDay(),
): Promise<HeldAlertReport | null> {
  const review = await send('financial-held-review');
  if ('error' in review) return null;
  const names = new Map(
    (await db.getAccounts()).map(({ id, name }) => [id, name]),
  );
  const topics = new Map<string, HeldAlertReport['held'][number]>();
  for (const row of review.data.rows.filter(waitsForPerson)) {
    const topic = topicOf(row);
    const found = topics.get(topic);
    topics.set(topic, {
      topic,
      accountName: names.get(row.account ?? '') ?? null,
      count: (found?.count ?? 0) + 1,
    });
  }
  return { today, held: [...topics.values()].slice(0, MAX_TOPICS) };
}

/**
 * Works out what is held back, and tells the server when that changed. Does
 * nothing for a budget no server has, or with these alerts off.
 */
export const reportHeldAlerts = createAlertReporter({
  // A server from before these alerts has no such settings.
  read: async profile =>
    profile['held.attention']?.enabled ? readHeldAlerts() : null,
  send: sendHeldAlertReport,
});
