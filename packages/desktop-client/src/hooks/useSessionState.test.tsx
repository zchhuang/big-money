import type { ReactNode } from 'react';

import { act, renderHook } from '@testing-library/react';

import { createTestAppStore, TestProviders } from '#mocks';
import { mergeLocalPrefs } from '#prefs/prefsSlice';

import { useSessionState } from './useSessionState';

function setup() {
  const store = createTestAppStore();
  const openBudget = (id: string) =>
    act(() => {
      store.dispatch(mergeLocalPrefs({ id }));
    });
  const openPage = (name: string | null) =>
    renderHook(() => useSessionState(name, ''), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <TestProviders store={store}>{children}</TestProviders>
      ),
    });
  return { openBudget, openPage };
}

describe('useSessionState', () => {
  it('has its value again when the page is reopened in the same budget', () => {
    const { openBudget, openPage } = setup();
    openBudget('one');
    const first = openPage('rules.search');
    act(() => first.result.current[1]('rent'));
    first.unmount();

    expect(openPage('rules.search').result.current[0]).toBe('rent');
    expect(openPage('tags.search').result.current[0]).toBe('');
    openBudget('two');
    expect(openPage('rules.search').result.current[0]).toBe('');
  });

  it('keeps nothing without a name', () => {
    const { openPage } = setup();
    const first = openPage(null);
    act(() => first.result.current[1]('rent'));
    expect(first.result.current[0]).toBe('rent');
    first.unmount();

    expect(openPage(null).result.current[0]).toBe('');
  });
});
