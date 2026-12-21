import type { GlobalPrefs, SyncedPrefs } from '@actual-app/core/types/prefs';

vi.mock(
  '@actual-app/core/platform/client/connection',
  () => import('#mocks/connection'),
);

async function setup() {
  vi.resetModules();
  const { initServer } =
    await import('@actual-app/core/platform/client/connection');
  const { configureTestAppStore, createTestQueryClient } =
    await import('#mocks');
  const {
    loadGlobalPrefs,
    loadPrefs,
    loadSyncedPrefs,
    saveGlobalPrefs,
    saveSyncedPrefs,
  } = await import('./prefsSlice');

  let storedGlobalPrefs: GlobalPrefs = {};
  let storedSyncedPrefs: SyncedPrefs = {};
  let globalLoads = 0;
  let releaseFirstLoad: (() => void) | undefined;

  initServer({
    'load-prefs': async () => ({}),
    'preferences/get': async () => storedSyncedPrefs,
    'preferences/save': async ({ id, value }) => {
      storedSyncedPrefs = { ...storedSyncedPrefs, [id]: value };
    },
    'save-global-prefs': async prefs => {
      storedGlobalPrefs = { ...storedGlobalPrefs, ...prefs };
      return 'ok';
    },
    'load-global-prefs': async () => {
      const snapshot = storedGlobalPrefs;
      globalLoads++;
      if (globalLoads === 1) {
        await new Promise<void>(resolve => {
          releaseFirstLoad = resolve;
        });
      }
      return snapshot;
    },
  });

  return {
    store: configureTestAppStore({ queryClient: createTestQueryClient() }),
    loadGlobalPrefs,
    loadPrefs,
    loadSyncedPrefs,
    saveGlobalPrefs,
    saveSyncedPrefs,
    writeOnServer(prefs: SyncedPrefs) {
      storedSyncedPrefs = { ...storedSyncedPrefs, ...prefs };
    },
    waitForFirstLoad: () => vi.waitFor(() => expect(globalLoads).toBe(1)),
    releaseFirstLoad: () => releaseFirstLoad?.(),
  };
}

describe('prefsSlice', () => {
  it('keeps a global pref saved while loadGlobalPrefs is in flight', async () => {
    const { store, loadGlobalPrefs, saveGlobalPrefs, ...server } =
      await setup();

    const loading = store.dispatch(loadGlobalPrefs());
    await server.waitForFirstLoad();
    await store.dispatch(saveGlobalPrefs({ prefs: { theme: 'light' } }));
    server.releaseFirstLoad();
    await loading;

    expect(store.getState().prefs.global.theme).toBe('light');
  });

  it('keeps a global pref saved while loadPrefs is in flight', async () => {
    const { store, loadPrefs, saveGlobalPrefs, ...server } = await setup();

    const loading = store.dispatch(loadPrefs());
    await server.waitForFirstLoad();
    await store.dispatch(saveGlobalPrefs({ prefs: { theme: 'light' } }));
    server.releaseFirstLoad();
    await loading;

    expect(store.getState().prefs.global.theme).toBe('light');
  });

  it('keeps a synced pref saved while loadPrefs is in flight', async () => {
    const { store, loadPrefs, saveSyncedPrefs, ...server } = await setup();

    const loading = store.dispatch(loadPrefs());
    await server.waitForFirstLoad();
    await store.dispatch(
      saveSyncedPrefs({ prefs: { 'flags.goalTemplatesEnabled': 'true' } }),
    );
    server.releaseFirstLoad();
    await loading;

    expect(store.getState().prefs.synced['flags.goalTemplatesEnabled']).toBe(
      'true',
    );
  });

  it('reads a synced pref that the server wrote', async () => {
    const { store, loadSyncedPrefs, writeOnServer } = await setup();
    writeOnServer({ 'budget-sorted-spending': '{"t1":"usual"}' });
    await store.dispatch(loadSyncedPrefs());
    expect(store.getState().prefs.synced['budget-sorted-spending']).toBe(
      '{"t1":"usual"}',
    );
  });
});
