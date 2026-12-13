import type { HoldingSnapshot } from './models';

// Which snapshot is an account's holdings at a moment (W5.1). Pure. The
// overview (the latest) and the value history (every moment) both use it,
// so the history always ends on the total the overview shows.

function sourceKey({ source }: HoldingSnapshot) {
  return JSON.stringify([source.provider, source.connectionId]);
}

/**
 * The snapshot current at `at` (epoch ms; the latest when omitted). Each
 * source's own current snapshot is the last one it had read by then, since
 * version counters of different sources do not compare. Across sources (an
 * account several connections feed, a relink), the one whose last known
 * read by then is latest wins. Reads are discrete: a snapshot is known to
 * have been read when it was first read (`observedAt`) and when it was last
 * read again (`confirmedAt`), and nothing in between, so by `at` its last
 * known read is `confirmedAt` once that has passed, else `observedAt`. A tie
 * goes to the snapshot first read later, then to the greater ID.
 */
export function currentSnapshot(
  snapshots: readonly HoldingSnapshot[],
  at = Number.POSITIVE_INFINITY,
): HoldingSnapshot | null {
  const bySource = new Map<string, HoldingSnapshot>();
  for (const snapshot of snapshots) {
    if (Date.parse(snapshot.observedAt) > at) continue;
    const known = bySource.get(sourceKey(snapshot));
    if (!known || snapshot.version > known.version) {
      bySource.set(sourceKey(snapshot), snapshot);
    }
  }
  let current: HoldingSnapshot | null = null;
  let currentRead = Number.NEGATIVE_INFINITY;
  for (const snapshot of bySource.values()) {
    const confirmed = Date.parse(snapshot.confirmedAt);
    const read = confirmed <= at ? confirmed : Date.parse(snapshot.observedAt);
    if (
      !current ||
      read > currentRead ||
      (read === currentRead && isLater(snapshot, current))
    ) {
      current = snapshot;
      currentRead = read;
    }
  }
  return current;
}

function isLater(a: HoldingSnapshot, b: HoldingSnapshot) {
  const first = Date.parse(a.observedAt) - Date.parse(b.observedAt);
  return first !== 0 ? first > 0 : a.id > b.id;
}

/**
 * Every moment the current snapshot may change (a snapshot first read, or
 * read for the last time), oldest first, with the snapshot current then.
 * Consecutive moments with the same snapshot are given once.
 */
export function snapshotChanges(
  snapshots: readonly HoldingSnapshot[],
): Array<{ at: string; snapshot: HoldingSnapshot }> {
  const moments = [
    ...new Set(snapshots.flatMap(s => [s.observedAt, s.confirmedAt])),
  ].sort((a, b) => Date.parse(a) - Date.parse(b));
  const changes: Array<{ at: string; snapshot: HoldingSnapshot }> = [];
  for (const at of moments) {
    const snapshot = currentSnapshot(snapshots, Date.parse(at));
    if (snapshot && changes.at(-1)?.snapshot !== snapshot) {
      changes.push({ at, snapshot });
    }
  }
  return changes;
}
