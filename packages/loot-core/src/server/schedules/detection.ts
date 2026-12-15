import * as connection from '#platform/server/connection';
import { logger } from '#platform/server/log';
import { aqlQuery } from '#server/aql';
import * as db from '#server/db';
import * as prefs from '#server/prefs';
import { currentDay } from '#shared/months';
import * as Platform from '#shared/platform';
import { q } from '#shared/query';
import { getApproxNumberThreshold } from '#shared/rules';
import {
  discoveryKey,
  isDismissed,
  readDismissedKeys,
} from '#shared/schedule-discovery';
import type {
  AccountEntity,
  DiscoverScheduleEntity,
  ScheduleEntity,
} from '#types/models';
import type { SyncedPrefs } from '#types/prefs';
import type { ServerEvents } from '#types/server-events';

import { findSchedules } from './find-schedules';

// Looks for recurring payments without being asked: after a sync or an import
// brings in transactions, and once a day otherwise. It only ever suggests; a
// schedule is created by the person, from the review window.

/** Wait this long after the last change: a sync writes in many batches. */
export const DETECTION_DELAY_MS = 3000;

/** Changes when a budget opens or closes, so a late scan cannot write to it. */
let session: object | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let running: Promise<DiscoverScheduleEntity[]> | null = null;
/** The day of the last daily scan tried, so a failing one is not retried at every sync. */
let triedOn: string | null = null;

/** Runs while a budget is open; the returned function stops it. */
export function startDetection() {
  session = {};
  triedOn = null;
  return () => {
    session = null;
    running = null;
    if (timer) clearTimeout(timer);
    timer = null;
  };
}

type ScheduleMatch = Pick<
  ScheduleEntity,
  '_payee' | '_account' | '_amount' | '_date'
>;

function hasSchedule(
  suggestion: DiscoverScheduleEntity,
  schedules: ScheduleMatch[],
) {
  const { amount } = suggestion;
  if (typeof amount !== 'number') return false;
  return schedules.some(schedule => {
    // A one-time schedule says nothing about a payment that keeps coming.
    if (typeof schedule._date !== 'object' || !schedule._date?.frequency) {
      return false;
    }
    if (schedule._payee !== suggestion.payee) return false;
    if (schedule._account && schedule._account !== suggestion.account) {
      return false;
    }
    if (schedule._amount == null) return true;
    const [low, high] =
      typeof schedule._amount === 'number'
        ? [schedule._amount, schedule._amount]
        : [schedule._amount.num1, schedule._amount.num2].sort((a, b) => a - b);
    const threshold = getApproxNumberThreshold(amount);
    return amount >= low - threshold && amount <= high + threshold;
  });
}

/** Leaves out what a schedule already tracks, even one with no linked rows. */
async function withoutSchedules(suggestions: DiscoverScheduleEntity[]) {
  if (suggestions.length === 0) return [];
  const { data: schedules }: { data: ScheduleMatch[] } = await aqlQuery(
    q('schedules').select(['_payee', '_account', '_amount', '_date']),
  );
  return suggestions.filter(suggestion => !hasSchedule(suggestion, schedules));
}

/**
 * Moves suggestions to the payee theirs was merged into, if any. The merged
 * payee keeps the dismissals of every payee merged into it.
 */
async function withCurrentPayees(suggestions: DiscoverScheduleEntity[]) {
  const merged = await db.all<db.DbPayeeMapping>(
    'SELECT id, targetId FROM payee_mapping WHERE id != targetId',
  );
  return suggestions.map(suggestion => {
    const payee =
      merged.find(({ id }) => id === suggestion.payee)?.targetId ??
      suggestion.payee;
    return {
      ...suggestion,
      payee,
      _conditions: suggestion._conditions.map(condition =>
        condition.field === 'payee' && condition.op === 'is'
          ? { ...condition, value: payee }
          : condition,
      ),
      mergedKeys: merged
        .filter(({ targetId }) => targetId === payee)
        .map(({ id }) => discoveryKey(suggestion, id)),
    };
  });
}

async function withOpenAccounts(suggestions: DiscoverScheduleEntity[]) {
  const { data: accounts }: { data: Array<Pick<AccountEntity, 'id'>> } =
    await aqlQuery(q('accounts').filter({ closed: false }).select('id'));
  const open = new Set(accounts.map(({ id }) => id));
  return suggestions.filter(({ account }) => open.has(account));
}

async function scan() {
  const startedIn = session;
  const day = currentDay();
  const suggestions = await withCurrentPayees(
    await withoutSchedules(await findSchedules()),
  );
  // The scan spans many queries: its budget may have closed meanwhile.
  if (startedIn && startedIn === session) {
    await prefs.savePrefs({ scheduleDetection: { day, suggestions } });
    connection.send('schedule-suggestions-updated');
  }
  return suggestions;
}

/**
 * Scans the budget and keeps the result for the count. Never twice at once: a
 * second caller gets the scan already running.
 */
export async function detectSchedules() {
  if (running) return running;
  const started = scan();
  running = started;
  try {
    return await started;
  } finally {
    if (running === started) running = null;
  }
}

/** What waits for a decision: neither dismissed nor already scheduled. */
export async function getScheduleSuggestions() {
  const found = prefs.getPrefs()?.scheduleDetection?.suggestions ?? [];
  if (found.length === 0) return [];
  // Read now rather than at the scan, so a decision made here or on another
  // device counts at once.
  const saved = await db.all<db.DbPreference>(
    'SELECT id, value FROM preferences',
  );
  const synced: SyncedPrefs = Object.fromEntries(
    saved.map(({ id, value }) => [id, value]),
  );
  const dismissed = readDismissedKeys(synced);
  // Payees and accounts may have changed since the scan too.
  const current = await withCurrentPayees(await withOpenAccounts(found));
  return withoutSchedules(
    current.filter(suggestion => !isDismissed(suggestion, dismissed)),
  );
}

function scheduleDetection() {
  if (!session) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void runInBackground();
  }, DETECTION_DELAY_MS);
}

async function runInBackground() {
  const startedIn = session;
  try {
    // A scan already running may have read past the rows that asked for this
    // one, so it is followed, not joined.
    await running?.catch(() => null);
    if (session === startedIn) await detectSchedules();
  } catch (error) {
    // Nobody asked for this scan, so its failure stays out of their way. The
    // next import or sync tries again.
    logger.warn('Recurring payment detection failed', error);
  }
}

function hasImportedTransactions({
  data,
  prevData,
}: Extract<ServerEvents['sync-event'], { type: 'applied' }>) {
  const rows = data?.get('transactions');
  const before = prevData?.get('transactions');
  if (!(rows instanceof Map)) return false;
  for (const [id, row] of rows) {
    const isNew = !(before instanceof Map && before.has(id));
    if (isNew && (row.financial_id || row.imported_description)) return true;
  }
  return false;
}

/**
 * Every way transactions arrive (bank sync, file import, another device) ends
 * in an `applied` event, and only imported rows carry the bank's own id or
 * payee text. A transaction typed by hand waits for the daily scan.
 */
export function onSyncEvent(event: ServerEvents['sync-event']) {
  // In e2e runs the count would appear partway through unrelated screenshots;
  // those tests call `schedule/discover`, which updates it too.
  if (!session || Platform.isPlaywright) return;
  if (event.type === 'applied') {
    if (hasImportedTransactions(event)) scheduleDetection();
    return;
  }
  const isComplete =
    event.type === 'success' ||
    event.type === 'error' ||
    event.type === 'unauthorized';
  if (
    isComplete &&
    !timer &&
    triedOn !== currentDay() &&
    prefs.getPrefs()?.scheduleDetection?.day !== currentDay()
  ) {
    triedOn = currentDay();
    scheduleDetection();
  }
}
