// What the app says it did with a round: whether it asked at all, and how many
// suggestions it made or applied. Only the app knows, as the budget is its
// own. Counts and codes from closed sets; anything else is refused.
import { APP_STEPS, APP_STOPS, APP_TRIGGERS } from '#logging/events';
import type { FieldsOf } from '#logging/events';
import { count, oneOf, shortId } from '#logging/fields';
import type { Field } from '#logging/fields';

import { isRecord } from './providers/json';

const FIELDS = new Map<string, Field<unknown>>(
  Object.entries({
    step: oneOf(...APP_STEPS),
    trigger: oneOf(...APP_TRIGGERS),
    waiting: count,
    by_rule: count,
    suggested: count,
    applied: count,
    failed: count,
    left: count,
    stopped: oneOf(...APP_STOPS),
    round: shortId,
  } satisfies Record<keyof FieldsOf<'ai.app'>, Field<unknown>>),
);

/** Null for a report that is not one. */
export function readAppReport(raw: unknown): FieldsOf<'ai.app'> | null {
  if (!isRecord(raw) || raw.step === undefined || raw.trigger === undefined) {
    return null;
  }
  const isReport = Object.entries(raw).every(
    ([name, value]) =>
      value === null || (FIELDS.get(name)?.render(value) ?? null) !== null,
  );
  return isReport ? raw : null;
}
