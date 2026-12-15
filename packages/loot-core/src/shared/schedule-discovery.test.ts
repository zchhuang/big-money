import { describe, expect, it } from 'vitest';

import type { DiscoverScheduleEntity } from '#types/models';

import {
  discoveryKey,
  dismissalPrefs,
  isDismissed,
  readDismissedKeys,
  restoreDismissedPrefs,
} from './schedule-discovery';

const candidate: DiscoverScheduleEntity = {
  id: 'suggestion',
  account: 'card',
  payee: 'merchant',
  amount: -100,
  date: { start: '2026-01-01', frequency: 'yearly' },
  _conditions: [],
};
describe('dismissed recurring candidates', () => {
  it('survives discovery IDs, price changes and advancing history', () => {
    expect(
      discoveryKey({
        ...candidate,
        id: 'new',
        amount: -110,
        date: { ...candidate.date, start: '2027-01-01' },
      }),
    ).toBe(discoveryKey(candidate));
  });
  it('keeps accounts, merchants, income and cadence separate', () => {
    for (const other of [
      { ...candidate, account: 'bank' },
      { ...candidate, payee: 'other' },
      { ...candidate, amount: 100 },
      {
        ...candidate,
        date: { ...candidate.date, frequency: 'monthly' as const },
      },
    ]) {
      expect(discoveryKey(other)).not.toBe(discoveryKey(candidate));
    }
  });
  it('covers the cadences one merchant drifts between, but not a yearly charge', () => {
    const dismissed = readDismissedKeys(
      dismissalPrefs([
        { ...candidate, date: { ...candidate.date, frequency: 'weekly' } },
      ]),
    );
    const withDate = (date: Partial<DiscoverScheduleEntity['date']>) => ({
      ...candidate,
      date: { ...candidate.date, ...date },
    });
    expect(
      isDismissed(withDate({ frequency: 'weekly', interval: 2 }), dismissed),
    ).toBe(true);
    expect(
      isDismissed(
        withDate({
          frequency: 'monthly',
          patterns: [{ type: 'TU', value: 1 }],
        }),
        dismissed,
      ),
    ).toBe(true);
    expect(
      isDismissed(withDate({ frequency: 'monthly', interval: 3 }), dismissed),
    ).toBe(false);
    expect(isDismissed(candidate, dismissed)).toBe(false);
  });
  it('honors dismissals saved in the earlier single list, and restores both', () => {
    const other = { ...candidate, payee: 'other' };
    const prefs = {
      'dismissed-schedule-candidates': JSON.stringify([
        JSON.stringify(['card', 'merchant', -1, 'yearly', 1, []]),
      ]),
      ...dismissalPrefs([other]),
      dateFormat: 'MM/dd/yyyy',
    };
    const dismissed = readDismissedKeys(prefs);
    expect(isDismissed(candidate, dismissed)).toBe(true);
    expect(isDismissed(other, dismissed)).toBe(true);

    const restored = restoreDismissedPrefs(prefs);
    expect(restored).not.toHaveProperty('dateFormat');
    expect(readDismissedKeys({ ...prefs, ...restored }).size).toBe(0);
  });
  it('handles missing or malformed saved preferences', () => {
    for (const saved of [undefined, 'broken', '{}', '["saved",12,null]']) {
      expect(
        readDismissedKeys({ 'dismissed-schedule-candidates': saved }).size,
      ).toBe(0);
    }
  });
});
