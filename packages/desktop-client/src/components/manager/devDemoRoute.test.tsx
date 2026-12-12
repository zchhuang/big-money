import { isValidElement } from 'react';

import { DevDemo } from './DevDemo';
import { devDemoRoute } from './devDemoRoute';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('devDemoRoute', () => {
  it('is left out of a production build', () => {
    vi.stubEnv('DEV', false);
    vi.stubEnv('REACT_APP_NETLIFY', '');
    expect(devDemoRoute(<DevDemo />)).toBeNull();
  });

  it.each([
    ['a dev build', { DEV: true, REACT_APP_NETLIFY: '' }],
    ['the e2e build', { DEV: false, REACT_APP_NETLIFY: 'true' }],
  ])('is at /dev/demo in %s', (_name, env) => {
    vi.stubEnv('DEV', env.DEV);
    vi.stubEnv('REACT_APP_NETLIFY', env.REACT_APP_NETLIFY);
    const element = <DevDemo />;
    const route = devDemoRoute(element);
    expect(isValidElement(route)).toBe(true);
    expect(route?.props).toEqual({ path: '/dev/demo', element });
  });
});
