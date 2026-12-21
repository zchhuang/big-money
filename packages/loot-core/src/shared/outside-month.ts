import type { SpendingKind } from './suggested-budget/models';

/**
 * Category groups kept outside the month (L064): their spending is never in a
 * monthly budget, a suggestion, an alert or "Where it went", and is counted in
 * the one-offs tally instead. A synced preference holding a JSON array of ids.
 */
export const OUTSIDE_MONTH_GROUPS_PREF = 'budget-outside-month-groups';

/**
 * Payments sorted in budget setup and left in their category: a JSON object of
 * transaction id to kind. Suggestions leave out what is not usual, and the
 * tally counts the one-offs and moved money among them.
 */
export const SORTED_SPENDING_PREF = 'budget-sorted-spending';

/**
 * New payments whose suggestion in Needs you was dismissed: a JSON array of
 * transaction ids. They stay unsorted, and are not asked about again.
 */
export const DISMISSED_SPENDING_PREF = 'budget-dismissed-spending';

const KINDS: readonly SpendingKind[] = ['usual', 'yearly', 'oneOff', 'moved'];

function parseJson(value: string | undefined): unknown {
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function parseIds(value: string | undefined): ReadonlySet<string> {
  const parsed = parseJson(value);
  return new Set(
    Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === 'string' && id !== '')
      : [],
  );
}

function serializeIds(ids: Iterable<string>): string {
  return JSON.stringify([...new Set(ids)].sort());
}

/** The ids of the groups outside the month. A broken value means none. */
export function parseOutsideMonthGroups(
  value: string | undefined,
): ReadonlySet<string> {
  return parseIds(value);
}

export function serializeOutsideMonthGroups(ids: Iterable<string>): string {
  return serializeIds(ids);
}

/** The payments whose suggestion was dismissed. A broken value means none. */
export function parseDismissedSpending(
  value: string | undefined,
): ReadonlySet<string> {
  return parseIds(value);
}

export function serializeDismissedSpending(ids: Iterable<string>): string {
  return serializeIds(ids);
}

export function isOutsideMonth(
  groupId: string | null | undefined,
  outside: ReadonlySet<string>,
): boolean {
  return groupId != null && outside.has(groupId);
}

/** What each sorted payment is. Entries that cannot be read are dropped. */
export function parseSortedSpending(
  value: string | undefined,
): Readonly<Record<string, SpendingKind>> {
  const parsed = parseJson(value);
  if (parsed == null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {};
  }
  return Object.fromEntries(
    Object.entries(parsed).filter(
      (entry): entry is [string, SpendingKind] =>
        entry[0] !== '' && KINDS.includes(entry[1] as SpendingKind),
    ),
  );
}

export function serializeSortedSpending(
  sorted: Readonly<Record<string, SpendingKind>>,
): string {
  return JSON.stringify(
    Object.fromEntries(
      Object.entries(sorted).sort(([a], [b]) => a.localeCompare(b)),
    ),
  );
}

/** Kept out of a usual month: everything sorted as other than usual. */
export function isLeftOutOfMonth(kind: SpendingKind | undefined): boolean {
  return kind != null && kind !== 'usual';
}
