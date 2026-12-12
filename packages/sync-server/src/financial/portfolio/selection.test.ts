import { describe, expect, it } from 'vitest';

import type { HoldingSnapshot } from './models';
import { currentSnapshot, snapshotChanges } from './selection';

function snapshot(
  id: string,
  connectionId: string,
  observedAt: string,
  confirmedAt = observedAt,
): HoldingSnapshot {
  return {
    id,
    accountId: 'brokerage',
    source: { provider: 'fixture-broker', connectionId },
    version: 1,
    observedAt,
    confirmedVersion: 1,
    confirmedAt,
    positions: [],
  };
}
const day = (n: number) =>
  `2026-12-${String(n).padStart(2, '0')}T12:00:00.000Z`;
const endOfDay = (n: number) =>
  Date.parse(`2026-12-${String(n).padStart(2, '0')}T23:59:59.999Z`);

describe('currentSnapshot', () => {
  // A is read on day 1 and last read again on day 10; B once, on day 5.
  const a = snapshot('a', 'connection-a', day(1), day(10));
  const b = snapshot('b', 'connection-b', day(5));

  it('is the snapshot the history shows, on every day', () => {
    const changes = snapshotChanges([a, b]);
    expect(changes.map(c => [c.at, c.snapshot.id])).toEqual([
      [day(1), 'a'],
      [day(5), 'b'],
      [day(10), 'a'],
    ]);
    for (let n = 1; n <= 12; n++) {
      const shown = changes.filter(c => Date.parse(c.at) <= endOfDay(n)).at(-1);
      expect([n, currentSnapshot([a, b], endOfDay(n))?.id]).toEqual([
        n,
        shown?.snapshot.id,
      ]);
    }
    // B, read last on day 5, is current until A is read again on day 10.
    expect(currentSnapshot([a, b], endOfDay(7))?.id).toBe('b');
    expect(currentSnapshot([a, b])?.id).toBe('a');
    expect(currentSnapshot([a, b], Date.parse(day(1)) - 1)).toBeNull();
  });

  it('breaks a tie of equal reads by the later first read, then by ID', () => {
    const early = snapshot('z', 'connection-a', day(1), day(5));
    const late = snapshot('a', 'connection-b', day(3), day(5));
    expect(currentSnapshot([early, late])?.id).toBe('a');
    expect(currentSnapshot([late, early])?.id).toBe('a');

    const one = snapshot('one', 'connection-a', day(2));
    const two = snapshot('two', 'connection-b', day(2));
    expect(currentSnapshot([one, two])?.id).toBe('two');
    expect(currentSnapshot([two, one])?.id).toBe('two');
  });
});
