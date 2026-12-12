vi.mock(
  '@actual-app/core/platform/client/connection',
  () => import('#mocks/connection'),
);

const OPEN_BUDGET_PREFS = {
  local: { id: 'test-budget', budgetName: 'Test Budget' },
  global: {},
  synced: {},
};

describe('closeBudget', () => {
  it('leaves no budget open when its prefs reload while the backend closes it', async () => {
    // The test setup loads the store before this file's mock, so load
    // fresh modules that use the mocked backend connection.
    vi.resetModules();
    const { initServer } =
      await import('@actual-app/core/platform/client/connection');
    const { configureTestAppStore, createTestQueryClient } =
      await import('#mocks');
    const { setPrefs } = await import('#prefs/prefsSlice');
    const { closeBudget } = await import('./budgetfilesSlice');
    const store = configureTestAppStore({
      queryClient: createTestQueryClient(),
    });
    initServer({
      // The backend finishes a sync before it closes the budget, and the
      // app reloads the budget's prefs after that sync (what `loadPrefs`
      // ends with), as it does on every sync.
      'close-budget': async () => {
        store.dispatch(setPrefs(OPEN_BUDGET_PREFS));
        return 'ok';
      },
    });
    store.dispatch(setPrefs(OPEN_BUDGET_PREFS));

    await store.dispatch(closeBudget());

    expect(store.getState().prefs.local?.id).toBeUndefined();
  });
});
