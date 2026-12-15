import type { DiscoverScheduleEntity } from '#types/models';
import type { SyncedPrefs } from '#types/prefs';

/** The single list older versions saved; still read, no longer written. */
const LEGACY_PREF = 'dismissed-schedule-candidates';
const DISMISSED_PREFIX = 'dismissed-schedule:';

/**
 * Weekly to monthly counts as one cadence. As history grows, the best match
 * for one merchant moves between weekly, every two weeks, a day of the month
 * and the 1st and 3rd weekday; a dismissed suggestion must not return for it.
 */
export function cadenceOf(frequency: unknown, interval: unknown) {
  if (frequency === 'yearly') return 'yearly';
  if (frequency === 'monthly' && typeof interval === 'number' && interval > 1) {
    return `monthly/${interval}`;
  }
  return 'frequent';
}

/** What a dismissal covers: an account, a merchant, a direction, a cadence. */
export function discoveryKey(
  schedule: DiscoverScheduleEntity,
  payee = schedule.payee,
): string {
  const amount =
    typeof schedule.amount === 'number'
      ? schedule.amount
      : schedule.amount.num1;
  return JSON.stringify([
    schedule.account,
    payee,
    Math.sign(amount),
    cadenceOf(schedule.date.frequency, schedule.date.interval),
  ]);
}

function readLegacyKeys(value: string | undefined): string[] {
  try {
    const parsed: unknown = JSON.parse(value ?? '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap(saved => {
      if (typeof saved !== 'string') return [];
      const key: unknown = JSON.parse(saved);
      // [account, payee, sign, frequency, interval, patterns]
      return Array.isArray(key) && key.length === 6
        ? [JSON.stringify([...key.slice(0, 3), cadenceOf(key[3], key[4])])]
        : [];
    });
  } catch {
    return [];
  }
}

/** The keys of every suggestion dismissed on any device. */
export function readDismissedKeys(prefs: SyncedPrefs): Set<string> {
  const keys = new Set(readLegacyKeys(prefs[LEGACY_PREF]));
  for (const [id, value] of Object.entries(prefs)) {
    if (id.startsWith(DISMISSED_PREFIX) && value === 'true') {
      keys.add(id.slice(DISMISSED_PREFIX.length));
    }
  }
  return keys;
}

export function isDismissed(
  schedule: DiscoverScheduleEntity,
  dismissed: Set<string>,
): boolean {
  return [discoveryKey(schedule), ...(schedule.mergedKeys ?? [])].some(key =>
    dismissed.has(key),
  );
}

/**
 * One preference per dismissal, so two devices that dismiss different
 * suggestions while apart keep both when they sync.
 */
export function dismissalPrefs(
  schedules: DiscoverScheduleEntity[],
): SyncedPrefs {
  return Object.fromEntries(
    schedules.map(schedule => [
      `${DISMISSED_PREFIX}${discoveryKey(schedule)}`,
      'true',
    ]),
  );
}

/** Undoes every dismissal in `prefs`. */
export function restoreDismissedPrefs(prefs: SyncedPrefs): SyncedPrefs {
  return Object.fromEntries(
    Object.entries(prefs).flatMap(([id, value]) => {
      if (id === LEGACY_PREF) return [[id, '[]']];
      return id.startsWith(DISMISSED_PREFIX) && value === 'true'
        ? [[id, 'false']]
        : [];
    }),
  );
}
