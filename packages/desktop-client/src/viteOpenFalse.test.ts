// @vitest-environment node
import { resolveConfig } from 'vite';

import { viteOpenFalse } from './viteOpenFalse';

// What Vite would open in the browser, given the value after `--open`.
async function opens(open: string | boolean) {
  const config = await resolveConfig(
    { configFile: false, server: { open }, plugins: [viteOpenFalse()] },
    'serve',
  );
  return config.server.open;
}

describe('viteOpenFalse', () => {
  it('opens no browser for `--open false`, and leaves other values alone', async () => {
    expect(await opens('false')).toBe(false);
    expect(await opens('//localhost:5007')).toBe('//localhost:5007');
    expect(await opens(true)).toBe(true);
  });
});
