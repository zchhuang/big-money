import type { BankConnectionHealth } from '@actual-app/core/types/models';
import type { TFunction } from 'i18next';

import {
  connectionHint,
  connectionStatus,
  describeError,
  formatAge,
  needsSignIn,
} from './connectionStatus';

// Interpolates like i18next, so the assertions read the shipped English.
const t = ((key: string, values?: Record<string, string>) =>
  key.replace(/{{(\w+)}}/g, (_, name) => values?.[name] ?? '')) as TFunction;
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
    expect(formatAge(iso, now)).toBe(age);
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
