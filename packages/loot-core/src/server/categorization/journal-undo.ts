import type { ReviewState } from '#shared/categorization/types';

/** What Review's journal holds about some transactions, at one moment. */
export type JournalRecord = Pick<
  ReviewState,
  'entries' | 'decisions' | 'savedRules'
>;

/** A copy of what the journal holds about these transactions now. */
export function recordJournal(
  state: ReviewState,
  ids: ReadonlySet<string>,
): JournalRecord {
  return structuredClone({
    entries: state.entries.filter(e => ids.has(e.transactionId)),
    decisions: state.decisions.filter(d => ids.has(d.transactionId)),
    savedRules: state.savedRules,
  });
}

/**
 * Puts back what the journal held about these transactions, as the app's
 * undo or redo does to their categories. What it holds about any other
 * transaction is left as it is.
 */
export function restoreJournal(
  state: ReviewState,
  ids: ReadonlySet<string>,
  record: JournalRecord,
) {
  const copy = structuredClone(record);
  state.entries = [
    ...state.entries.filter(e => !ids.has(e.transactionId)),
    ...copy.entries,
  ];
  state.decisions = [
    ...state.decisions.filter(d => !ids.has(d.transactionId)),
    ...copy.decisions,
  ];
  if (copy.savedRules) {
    state.savedRules = copy.savedRules;
  } else {
    delete state.savedRules;
  }
}
