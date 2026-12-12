import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.doUnmock('@actual-app/core/shared/environment');
  vi.resetModules();
});

async function loadAccountServer({ isElectron }: { isElectron: boolean }) {
  vi.resetModules();
  vi.doMock('@actual-app/core/shared/environment', async importOriginal => ({
    ...(await importOriginal<object>()),
    isElectron: () => isElectron,
  }));
  return import('./accountServer');
}

describe('getAccountServerURL', () => {
  it('is the page origin on the web, whatever the build configures', async () => {
    vi.stubEnv(
      'REACT_APP_BIG_MONEY_SERVER_URL',
      'https://somewhere-else.example',
    );
    const { getAccountServerURL } = await loadAccountServer({
      isElectron: false,
    });
    expect(getAccountServerURL()).toBe(window.location.origin);
  });

  it('is the configured server in the desktop app', async () => {
    vi.stubEnv('REACT_APP_BIG_MONEY_SERVER_URL', 'https://money.example///');
    const { getAccountServerURL } = await loadAccountServer({
      isElectron: true,
    });
    expect(getAccountServerURL()).toBe('https://money.example');
  });
});
