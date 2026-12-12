import { describe, expect, it } from 'vitest';

import {
  areAuthAttemptsLimited,
  isRateLimited,
  TEST_ONLY_NO_RATE_LIMIT_ENV,
} from './rate-limit';

const SWITCH = { [TEST_ONLY_NO_RATE_LIMIT_ENV]: '1' };

// Every way a real server can run with the switch set by mistake: a bare
// `node build/app.js` or `yarn start:server` (NODE_ENV unset), the desktop
// app's embedded server (which passes its whole environment through), the
// dev server, and the Docker images.
const SERVERS_THAT_KEEP_THEIR_LIMITS = [
  ['NODE_ENV unset', { ...SWITCH }],
  ['the embedded desktop server', { ...SWITCH, ACTUAL_DATA_DIR: '/data' }],
  ['NODE_ENV development', { ...SWITCH, NODE_ENV: 'development' }],
  ['NODE_ENV production', { ...SWITCH, NODE_ENV: 'production' }],
  ['NODE_ENV Production', { ...SWITCH, NODE_ENV: 'Production' }],
  ['NODE_ENV TEST', { ...SWITCH, NODE_ENV: 'TEST' }],
] as const;

describe('isRateLimited', () => {
  it('limits requests by default', () => {
    expect(isRateLimited({})).toBe(true);
    expect(isRateLimited({ NODE_ENV: 'test' })).toBe(true);
    expect(isRateLimited({ NODE_ENV: 'production' })).toBe(true);
  });

  it('does not limit the development server', () => {
    expect(isRateLimited({ NODE_ENV: 'development' })).toBe(false);
  });

  it('lets an e2e server (NODE_ENV test) turn the limit off', () => {
    expect(isRateLimited({ ...SWITCH, NODE_ENV: 'test' })).toBe(false);
  });

  it('turns the limit off only for the exact value 1', () => {
    for (const value of ['true', '', 'yes']) {
      expect(
        isRateLimited({
          NODE_ENV: 'test',
          [TEST_ONLY_NO_RATE_LIMIT_ENV]: value,
        }),
      ).toBe(true);
    }
  });

  it.each(
    SERVERS_THAT_KEEP_THEIR_LIMITS.filter(
      ([, env]) => !('NODE_ENV' in env) || env.NODE_ENV !== 'development',
    ),
  )('ignores the switch with %s', (_name, env) => {
    expect(isRateLimited(env)).toBe(true);
  });
});

describe('areAuthAttemptsLimited', () => {
  it('limits failed sign-ins by default, the dev server included', () => {
    expect(areAuthAttemptsLimited({})).toBe(true);
    expect(areAuthAttemptsLimited({ NODE_ENV: 'development' })).toBe(true);
    expect(areAuthAttemptsLimited({ NODE_ENV: 'test' })).toBe(true);
  });

  it('lets an e2e server (NODE_ENV test) turn the limit off', () => {
    expect(areAuthAttemptsLimited({ ...SWITCH, NODE_ENV: 'test' })).toBe(false);
  });

  it.each(SERVERS_THAT_KEEP_THEIR_LIMITS)(
    'ignores the switch with %s',
    (_name, env) => {
      expect(areAuthAttemptsLimited(env)).toBe(true);
    },
  );
});
