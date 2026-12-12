import type { HeldListReason } from '#types/models';

// The reasons the held list shows (W2.3 slice 2, plans/w2-3-held.md): the
// conflicts the user can act on. Not the user's own choices
// (`deleted-by-user`, `own-history`), and not `not-imported`, which only
// Actual's import knows. The sync warning counts these, so its count is the
// list's.
const LISTED: ReadonlySet<string> = new Set<HeldListReason>([
  'locked',
  'split',
  'missing-row',
  'duplicate-rows',
  'mapping-conflict',
  'account-unavailable',
  // An investment account's rows in an on-budget account (W5.1).
  'on-budget',
  // A month of an investment account with a holding not valued (W5.1).
  'value-incomplete',
]);

export function isListedHeldReason(reason: string): reason is HeldListReason {
  return LISTED.has(reason);
}
