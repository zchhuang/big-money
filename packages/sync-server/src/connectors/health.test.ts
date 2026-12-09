import { describe, expect, it } from 'vitest';

import type { JobStatus } from '#jobs/index';

import { connectionHealth } from './health';

const idle: JobStatus = {
  state: null,
  lastSuccessAt: null,
  lastFailureAt: null,
  lastError: null,
  nextRunAt: null,
};
const succeeded: JobStatus = {
  ...idle,
  state: 'succeeded',
  lastSuccessAt: '2026-12-01T10:00:00.000Z',
  nextRunAt: '2026-12-01T16:00:00.000Z',
};
const retryable = {
  code: 'INSTITUTION_DOWN',
  action: null,
  message: 'The provider could not be reached.',
};
const signIn = {
  code: 'ITEM_LOGIN_REQUIRED',
  action: 'reauthorize',
  message: 'Sign in to this connection again.',
};

describe('connectionHealth', () => {
  it.each([
    ['never collected and nothing queued', idle, null, 'pending', null],
    [
      'first collection queued',
      { ...idle, state: 'queued' as const },
      null,
      'pending',
      null,
    ],
    ['last run succeeded', succeeded, null, 'healthy', null],
    [
      'a refresh queued after a success',
      { ...succeeded, state: 'queued' as const },
      null,
      'refreshing',
      null,
    ],
    [
      'a run in progress',
      { ...succeeded, state: 'running' as const },
      null,
      'refreshing',
      null,
    ],
    [
      'a retryable failure waiting for its next attempt',
      {
        ...succeeded,
        state: 'queued' as const,
        lastFailureAt: '2026-12-01T11:00:00.000Z',
        lastError: retryable,
      },
      null,
      'retrying',
      null,
    ],
    [
      'a permanent failure',
      {
        ...succeeded,
        state: 'failed' as const,
        lastFailureAt: '2026-12-01T11:00:00.000Z',
        lastError: signIn,
      },
      null,
      'action_needed',
      'reauthorize',
    ],
    [
      'retries used up',
      {
        ...succeeded,
        state: 'dead' as const,
        lastFailureAt: '2026-12-01T11:00:00.000Z',
        lastError: retryable,
      },
      null,
      'action_needed',
      'wait',
    ],
    [
      'the provider reports a sign-in problem after a success',
      succeeded,
      'reauthorize' as const,
      'action_needed',
      'reauthorize',
    ],
  ])('%s', (_name, job, providerAction, state, action) => {
    expect(connectionHealth(job, providerAction)).toMatchObject({
      state,
      action,
    });
  });

  it('keeps the freshness times and the safe error beside the state', () => {
    const job: JobStatus = {
      ...succeeded,
      state: 'failed',
      lastFailureAt: '2026-12-01T11:00:00.000Z',
      lastError: signIn,
    };
    expect(connectionHealth(job, null)).toEqual({
      state: 'action_needed',
      action: 'reauthorize',
      code: 'ITEM_LOGIN_REQUIRED',
      message: 'Sign in to this connection again.',
      lastSuccessAt: '2026-12-01T10:00:00.000Z',
      lastFailureAt: '2026-12-01T11:00:00.000Z',
      nextRunAt: '2026-12-01T16:00:00.000Z',
    });
  });

  it.each([
    ['healthy', succeeded],
    ['refreshing', { ...succeeded, state: 'running' as const }],
  ])('keeps the %s state when the login only expires soon', (state, job) => {
    expect(connectionHealth(job, 'reauthorize_soon')).toMatchObject({
      state,
      action: 'reauthorize_soon',
      message: 'This connection needs you to sign in again soon.',
    });
  });

  it('lets a stopped refresh outrank a login that only expires soon', () => {
    const job: JobStatus = {
      ...succeeded,
      state: 'failed',
      lastError: signIn,
    };
    expect(connectionHealth(job, 'reauthorize_soon')).toMatchObject({
      state: 'action_needed',
      action: 'reauthorize',
    });
  });

  it('reports a provider sign-in problem with our own words', () => {
    expect(connectionHealth(succeeded, 'reauthorize')).toMatchObject({
      code: 'PROVIDER_ATTENTION',
      message: 'Sign in to this connection again.',
    });
  });

  it('treats an action the framework does not know as a plain retry', () => {
    const job: JobStatus = {
      ...succeeded,
      state: 'failed',
      lastError: { code: 'X', action: 'something-new', message: null },
    };
    expect(connectionHealth(job, null)).toMatchObject({
      state: 'action_needed',
      action: 'wait',
    });
  });
});

describe('stale connections', () => {
  const now = Date.parse('2026-12-09T12:00:00Z');
  const staleAfterMs = 12 * 60 * 60_000;
  it.each([
    ['13 hours ago', '2026-12-08T23:00:00Z', 'stale'],
    ['11 hours ago', '2026-12-09T01:00:00Z', 'healthy'],
  ])('a last success %s reads as %s', (_case, lastSuccessAt, state) => {
    const job: JobStatus = { ...succeeded, lastSuccessAt };
    expect(connectionHealth(job, null, { now, staleAfterMs }).state).toBe(
      state,
    );
  });

  it('does not hide a refresh that is running or a problem behind staleness', () => {
    const old = '2026-12-01T00:00:00Z';
    expect(
      connectionHealth(
        { ...succeeded, lastSuccessAt: old, state: 'running' },
        null,
        { now, staleAfterMs },
      ).state,
    ).toBe('refreshing');
    expect(
      connectionHealth({ ...succeeded, lastSuccessAt: old }, 'reauthorize', {
        now,
        staleAfterMs,
      }).state,
    ).toBe('action_needed');
  });
});
