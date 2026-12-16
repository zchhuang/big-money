import { collectionThrough } from '@actual-app/core/shared/account-collections';
import type { BankConnectionHealth } from '@actual-app/core/types/models';
import type { TFunction } from 'i18next';

import {
  accountCollection,
  connectionHint,
  connectionStatus,
  describeError,
  formatAge,
  lastSuccess,
  needsSignIn,
  refreshSchedule,
} from './connectionStatus';

// Interpolates like i18next, so the assertions read the shipped English.
const t = ((key: string, values?: Record<string, string | number>) =>
  key.replace(/{{(\w+)}}/g, (_, name) =>
    String(values?.[name] ?? ''),
  )) as TFunction;
const now = Date.parse('2026-12-09T12:00:00Z');
const base: BankConnectionHealth = {
  state: 'healthy',
  action: null,
  code: null,
  message: null,
  lastSuccessAt: '2026-12-09T11:56:00Z',
  lastFailureAt: null,
  nextRunAt: null,
};

describe('formatAge', () => {
  it.each([
    ['2026-12-09T11:59:40Z', 'now'],
    ['2026-12-09T11:56:00Z', '4m'],
    ['2026-12-09T09:00:00Z', '3h'],
    ['2026-12-07T12:00:00Z', '2d'],
  ])('shows %s as %s', (iso, age) => {
    expect(formatAge(t, iso, now)).toBe(age);
  });
});

describe('connectionStatus', () => {
  it.each([
    [{ state: 'healthy' }, 'ok · 4m', 'ok'],
    [{ state: 'refreshing' }, 'refreshing…', 'quiet'],
    [{ state: 'pending', lastSuccessAt: null }, 'not collected yet', 'quiet'],
    [{ state: 'retrying' }, 'retrying', 'attention'],
    [
      { state: 'action_needed', action: 'reauthorize' },
      '! login expired',
      'error',
    ],
    [{ state: 'action_needed', action: 'wait' }, '! refresh failed', 'error'],
  ] as const)('%o reads %s', (health, label, tone) => {
    expect(connectionStatus(t, { ...base, ...health }, now)).toEqual({
      label,
      tone,
    });
  });
});

describe('needsSignIn', () => {
  it('offers Reconnect only when signing in again is the fix', () => {
    expect(needsSignIn('reauthorize')).toBe(true);
    expect(needsSignIn('reconnect')).toBe(true);
    expect(needsSignIn('wait')).toBe(false);
    expect(needsSignIn(null)).toBe(false);
  });
});

describe('soon-expiring logins', () => {
  it('warn without reading as broken', () => {
    expect(
      connectionStatus(t, { ...base, action: 'reauthorize_soon' }, now),
    ).toEqual({ label: '! login expires soon', tone: 'attention' });
    expect(needsSignIn('reauthorize_soon')).toBe(true);
  });
});

describe('connectionHint', () => {
  it.each([
    [{ state: 'action_needed', action: 'reauthorize' }, /Sign in to this bank/],
    [{ state: 'healthy', action: 'reauthorize_soon' }, /expires soon/],
    [{ state: 'retrying' }, /Trying again/],
    [{ state: 'action_needed', action: 'wait' }, /stopped after several/],
    [{ state: 'healthy' }, null],
  ] as const)('%o', (health, hint) => {
    const result = connectionHint(t, { ...base, ...health });
    if (hint === null) expect(result).toBeNull();
    else expect(result).toMatch(hint);
  });
});

describe('describeError', () => {
  it.each([
    ['plaid-link-exited', /closed before it finished/],
    ['jobs-not-running', /does not refresh/],
    ['network-failure', /Could not reach the server/],
    ['something-new', /Something went wrong/],
  ])('explains %s without showing the code', (reason, text) => {
    const message = describeError(t, reason);
    expect(message).toMatch(text);
    expect(message).not.toContain(reason);
  });
});

describe('stale connections', () => {
  it('stop reading as ok and say how old the data is', () => {
    expect(
      connectionStatus(
        t,
        { ...base, state: 'stale', lastSuccessAt: '2026-12-08T22:00:00Z' },
        now,
      ),
    ).toEqual({ label: '! stale · 14h', tone: 'attention' });
    expect(connectionHint(t, { ...base, state: 'stale' })).toMatch(
      /Refresh now/,
    );
  });
});

describe('lastSuccess', () => {
  it.each([
    ['2026-12-09T11:59:40Z', 'last ok just now'],
    ['2026-12-09T09:00:00Z', 'last ok 3h ago'],
  ])('reads %s as "%s"', (iso, text) => {
    expect(lastSuccess(t, iso, now)).toBe(text);
  });
});

describe('refreshSchedule', () => {
  it.each([
    [6 * 3_600_000, 'Plaid · refreshes every 6 hours'],
    [15 * 60_000, 'Plaid · refreshes every 15 minutes'],
    [null, 'Plaid · this server does not refresh in the background'],
  ])('describes %s', (every, text) => {
    expect(refreshSchedule(t, every)).toBe(text);
  });
});

describe('a stale connection whose login also expires soon', () => {
  it('leads with the login, which the person can fix', () => {
    const health = {
      ...base,
      state: 'stale' as const,
      action: 'reauthorize_soon' as const,
    };
    expect(connectionStatus(t, health, now).label).toBe('! login expires soon');
    expect(connectionHint(t, health)).toMatch(/expires soon/);
  });
});

describe('accountCollection', () => {
  const via = { provider: 'plaid', connectionId: 'item' };
  it.each([
    ['2026-12-09T11:59:30Z', false, 'updated just now'],
    ['2026-12-09T11:56:00Z', false, 'updated 4m ago'],
    [
      '2026-12-09T11:59:30Z',
      true,
      '! not in the last refresh · last seen just now',
    ],
    [
      '2026-12-06T12:00:00Z',
      true,
      '! not in the last refresh · last seen 3d ago',
    ],
  ] as const)(
    'says when %s (missing: %s) was collected',
    (seenAt, missing, text) => {
      expect(accountCollection(t, { ...via, seenAt, missing }, now)).toEqual({
        text,
        isMissing: missing,
      });
    },
  );

  it('flags an account left out even when it was never dated', () => {
    expect(
      accountCollection(t, { ...via, seenAt: null, missing: true }, now),
    ).toEqual({ text: '! not in the last refresh', isMissing: true });
  });

  it('says nothing before a collection was recorded', () => {
    expect(
      accountCollection(t, { ...via, seenAt: null, missing: false }, now),
    ).toBeNull();
    expect(accountCollection(t, null, now)).toBeNull();
  });
});

describe('collectionThrough', () => {
  it("picks the connection's own entry, and none from a list without collections", () => {
    const a = {
      provider: 'plaid',
      connectionId: 'a',
      seenAt: null,
      missing: true,
    };
    const b = {
      provider: 'plaid',
      connectionId: 'b',
      seenAt: null,
      missing: false,
    };
    expect(collectionThrough({ collections: [a, b] }, 'plaid', 'b')).toBe(b);
    // A server from before collections were listed sends none.
    expect(collectionThrough({}, 'plaid', 'a')).toBeNull();
  });
});
