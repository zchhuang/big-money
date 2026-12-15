// `backup.key-changed` (W8.2 M2.1): the server owner replaced the backup
// key. Pure: given when the key last changed, the one event to raise. Each
// change is its own key, so it is raised once and a later change raises
// another; the inbox keeps it like any event. Reported only within the
// event window: once housekeeping expires and later purges it, reporting it
// again would open it again.
import { EVENT_OPEN_MS } from '#alerts/models';
import type { EventReport } from '#alerts/models';

export function backupKeyChangedKey(changedAt: string) {
  return `backup:key-changed:${changedAt}`;
}

export function backupKeyChanged(
  /** When the owner last replaced the key; null if never. */
  changedAt: string | null,
  evaluatedAt: number,
): EventReport<'backup.key-changed'> {
  const report: EventReport<'backup.key-changed'> = {
    kind: 'event',
    type: 'backup.key-changed',
    current: [],
    ended: [],
    gone: [],
    marked: [],
    unmarked: [],
  };
  // NaN (an unreadable time) is not within the window either.
  if (
    changedAt === null ||
    !(evaluatedAt - Date.parse(changedAt) < EVENT_OPEN_MS)
  ) {
    return report;
  }
  report.current.push({
    type: 'backup.key-changed',
    dedupeKey: backupKeyChangedKey(changedAt),
    severity: 'info',
    variant: 'info',
    payload: { changedAt },
  });
  return report;
}
