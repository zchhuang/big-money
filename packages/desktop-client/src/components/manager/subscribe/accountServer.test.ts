import {
  isLocalModeAllowed,
  isLocalModeRequested,
  setLocalModeRequested,
  shouldReturnToAccountServer,
} from './accountServer';

afterEach(() => {
  setLocalModeRequested(false);
  vi.unstubAllEnvs();
});

describe('local mode', () => {
  it('is off in a dev build until a developer asks for it', () => {
    vi.stubEnv('DEV', true);
    expect(isLocalModeAllowed()).toBe(false);

    setLocalModeRequested(true);
    expect(isLocalModeRequested()).toBe(true);
    expect(isLocalModeAllowed()).toBe(true);

    setLocalModeRequested(false);
    expect(isLocalModeAllowed()).toBe(false);
  });

  it('cannot be asked for in a production build', () => {
    vi.stubEnv('DEV', false);
    setLocalModeRequested(true);
    expect(isLocalModeRequested()).toBe(false);
    expect(isLocalModeAllowed()).toBe(false);
  });
});

describe('a browser left in local mode', () => {
  it('goes back to the account server unless local mode is allowed', () => {
    vi.stubEnv('DEV', true);
    const leftover = { storedURL: null, didBootstrap: true };
    expect(shouldReturnToAccountServer(leftover)).toBe(true);

    setLocalModeRequested(true);
    expect(shouldReturnToAccountServer(leftover)).toBe(false);
  });

  it('leaves a fresh browser or one with a server alone', () => {
    expect(
      shouldReturnToAccountServer({ storedURL: null, didBootstrap: false }),
    ).toBe(false);
    expect(
      shouldReturnToAccountServer({
        storedURL: 'https://money.example',
        didBootstrap: true,
      }),
    ).toBe(false);
  });
});

describe('Playwright runs', () => {
  afterEach(() => {
    vi.doUnmock('@actual-app/core/shared/platform');
    vi.resetModules();
  });

  async function loadWithPlaywrightUserAgent() {
    vi.resetModules();
    vi.doMock('@actual-app/core/shared/platform', async importOriginal => ({
      ...(await importOriginal<object>()),
      isPlaywright: true,
    }));
    return import('./accountServer');
  }

  it('get local mode in a test build', async () => {
    vi.stubEnv('DEV', false);
    vi.stubEnv('REACT_APP_NETLIFY', 'true');
    const accountServer = await loadWithPlaywrightUserAgent();
    expect(accountServer.isLocalModeAllowed()).toBe(true);
  });

  it('do not get it in a production build, whatever the user agent says', async () => {
    vi.stubEnv('DEV', false);
    vi.stubEnv('REACT_APP_NETLIFY', 'false');
    const accountServer = await loadWithPlaywrightUserAgent();
    expect(accountServer.isLocalModeAllowed()).toBe(false);
  });
});
