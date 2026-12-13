import type { HeldListReason } from '#types/models';

// The reasons the held list shows (W2.3 slice 2, plans/w2-3-held.md): the
// conflicts the user can act on. Not the user's own choices
// (`deleted-by-user`, `own-history`), and not `not-imported`, which only
// Actual's import knows. The sync warning counts these, so its count is the
// list's. Not `on-budget` either: an investment account on budget is about
// the mapping, not a row, so it has a warning of its own (W5.1).
const LISTED: ReadonlySet<string> = new Set<HeldListReason>([
  'locked',
  'split',
  'missing-row',
  'duplicate-rows',
  'mapping-conflict',
  'account-unavailable',
  // A month of an investment account with a holding not valued (W5.1).
  'value-incomplete',
]);

export function isListedHeldReason(reason: string): reason is HeldListReason {
  return LISTED.has(reason);
}
