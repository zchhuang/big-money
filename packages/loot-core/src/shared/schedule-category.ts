import type { CategoryEntity, ScheduleEntity } from '#types/models';

import type { ScheduleTransaction } from './schedule-month';

/**
 * The category a schedule's payments go to, as schedules store none: the one
 * its rule sets, or else the one its last payment has. Null when neither says,
 * or when the last payment was split between several.
 */
export function getScheduleCategory(
  schedule: Pick<ScheduleEntity, 'id' | '_actions'>,
  /** All that are linked to it; others are passed over. */
  transactions: readonly ScheduleTransaction[],
  /** Those a payment can still be in. */
  known: ReadonlySet<CategoryEntity['id']>,
): CategoryEntity['id'] | null {
  const set = new Set(
    (schedule._actions ?? []).flatMap(action =>
      action.op === 'set' &&
      action.field === 'category' &&
      typeof action.value === 'string' &&
      known.has(action.value)
        ? [action.value]
        : [],
    ),
  );
  if (set.size > 0) {
    return only(set);
  }

  const categorized = transactions.filter(
    ({ schedule: id, category }) =>
      id === schedule.id && category != null && known.has(category),
  );
  const last = categorized.reduce(
    (latest, { date }) => (date > latest ? date : latest),
    '',
  );
  return only(
    new Set(
      categorized.flatMap(({ date, category }) =>
        date === last && category != null ? [category] : [],
      ),
    ),
  );
}

function only(ids: ReadonlySet<string>) {
  const [first] = ids;
  return ids.size === 1 ? first : null;
}
