import { act, renderHook, waitFor } from '@testing-library/react';
import { vi } from 'vitest';

import { createTestAppStore, TestProviders } from '#mocks';
import { installFakeBackend } from '#mocks/fakeBackend';
import { mergeSyncedPrefs } from '#prefs/prefsSlice';

import { useTidyPayeeNames } from './useTidyPayeeNames';

const setHandlers = installFakeBackend();

function open(result: { tidied: number; shared: number }) {
  const tidy = vi.fn(() => result);
  const undo = vi.fn(() => ({ undone: result.tidied }));
  setHandlers({ 'payees-tidy-names': tidy, 'payees-tidied-undo': undo });
  const store = createTestAppStore();
  const { rerender } = renderHook(useTidyPayeeNames, {
    initialProps: { isUpToDate: false },
    wrapper: ({ children }) => (
      <TestProviders store={store}>{children}</TestProviders>
    ),
  });
  const notes = () => store.getState().notifications.notifications;
  return { tidy, undo, store, rerender, notes };
}

describe('useTidyPayeeNames', () => {
  it('waits for the sync, then says what it tidied and takes it back', async () => {
    const { tidy, undo, rerender, notes } = open({ tidied: 3, shared: 2 });
    expect(tidy).not.toHaveBeenCalled();

    rerender({ isUpToDate: true });
    await waitFor(() => expect(notes()).toHaveLength(1));
    expect(notes()[0].message).toBe(
      'Tidied the names of 3 payees from your bank. 2 more would share a name: Rename all in Payees joins them.',
    );
    await act(async () => notes()[0].button?.action());
    expect(undo).toHaveBeenCalledTimes(1);
  });

  it('does nothing while turned off, and starts when turned on', async () => {
    const { tidy, store, rerender, notes } = open({ tidied: 0, shared: 4 });
    act(() => {
      store.dispatch(mergeSyncedPrefs({ 'tidy-bank-names': 'false' }));
    });
    rerender({ isUpToDate: true });
    expect(tidy).not.toHaveBeenCalled();

    act(() => {
      store.dispatch(mergeSyncedPrefs({ 'tidy-bank-names': 'true' }));
    });
    await waitFor(() => expect(tidy).toHaveBeenCalledTimes(1));
    // Nothing changed, so nothing is said each time the budget opens.
    expect(notes()).toEqual([]);
  });
});
