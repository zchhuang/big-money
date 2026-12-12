import { describe, expect, it } from 'vitest';

import {
  areAuthAttemptsLimited,
  isRateLimited,
  TEST_ONLY_NO_RATE_LIMIT_ENV,
} from './rate-limit';

describe('isRateLimited', () => {
  it('limits requests by default', () => {
    expect(isRateLimited({})).toBe(true);
    expect(isRateLimited({ NODE_ENV: 'test' })).toBe(true);
  });

  it('does not limit the development server', () => {
    expect(isRateLimited({ NODE_ENV: 'development' })).toBe(false);
  });

  it('lets an e2e run turn the limit off', () => {
    expect(isRateLimited({ [TEST_ONLY_NO_RATE_LIMIT_ENV]: '1' })).toBe(false);
    expect(
      isRateLimited({ NODE_ENV: 'test', [TEST_ONLY_NO_RATE_LIMIT_ENV]: '1' }),
    ).toBe(false);
  });

  it('turns the limit off only for the exact value 1', () => {
    expect(isRateLimited({ [TEST_ONLY_NO_RATE_LIMIT_ENV]: 'true' })).toBe(true);
    expect(isRateLimited({ [TEST_ONLY_NO_RATE_LIMIT_ENV]: '' })).toBe(true);
  });

  it('ignores the e2e variable in production', () => {
    expect(
      isRateLimited({
        NODE_ENV: 'production',
        [TEST_ONLY_NO_RATE_LIMIT_ENV]: '1',
      }),
    ).toBe(true);
  });
});

describe('areAuthAttemptsLimited', () => {
  it('limits failed sign-ins everywhere by default, the dev server included', () => {
    expect(areAuthAttemptsLimited({})).toBe(true);
    expect(areAuthAttemptsLimited({ NODE_ENV: 'development' })).toBe(true);
  });

  it('lets an e2e run turn the limit off', () => {
    expect(areAuthAttemptsLimited({ [TEST_ONLY_NO_RATE_LIMIT_ENV]: '1' })).toBe(
      false,
    );
  });

  it('ignores the e2e variable in production', () => {
    expect(
      areAuthAttemptsLimited({
        NODE_ENV: 'production',
        [TEST_ONLY_NO_RATE_LIMIT_ENV]: '1',
      }),
    ).toBe(true);
  });
});
