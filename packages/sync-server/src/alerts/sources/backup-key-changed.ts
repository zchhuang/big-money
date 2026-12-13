// `backup.key-changed` (W8.2 M2.1): the server owner replaced the backup
// key. Pure: given when the key last changed, the one event to raise. Each
// change is its own key, so it is raised once and a later change raises
// another; the inbox keeps it like any event.
import type { EventReport } from '#alerts/models';

export function backupKeyChangedKey(changedAt: string) {
  return `backup:key-changed:${changedAt}`;
}

export function backupKeyChanged(
  /** When the owner last replaced the key; null if never. */
  changedAt: string | null,
): EventReport<'backup.key-changed'> {
  return {
    kind: 'event',
    type: 'backup.key-changed',
    current: changedAt
      ? [
          {
            type: 'backup.key-changed',
            dedupeKey: backupKeyChangedKey(changedAt),
            severity: 'info',
            variant: 'info',
            payload: { changedAt },
          },
        ]
      : [],
    ended: [],
    gone: [],
    marked: [],
    unmarked: [],
  };
}
