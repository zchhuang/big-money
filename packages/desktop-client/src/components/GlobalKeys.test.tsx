import { MemoryRouter, useLocation } from 'react-router';

import { fireEvent, render, screen } from '@testing-library/react';

import {
  createTestAppStore,
  createTestQueryClient,
  TestProviders,
} from '#mocks';
import { mergeSyncedPrefs } from '#prefs/prefsSlice';
import { rememberView } from '#util/lastViews';

import { GlobalKeys } from './GlobalKeys';
import { KeyboardShortcutModal } from './modals/KeyboardShortcutModal';

// Only the desktop app handles the number shortcuts.
vi.mock('@actual-app/core/shared/platform', async importOriginal => ({
  ...(await importOriginal<object>()),
  isBrowser: false,
  OS: 'mac',
}));

function Path() {
  return <p data-testid="path">{useLocation().pathname}</p>;
}

function renderKeys(tabs?: string[]) {
  const store = createTestAppStore();
  if (tabs) {
    store.dispatch(
      mergeSyncedPrefs({
        'sidebar-menu-items': JSON.stringify(
          [...tabs, 'wealth', 'accounts', 'portfolio', 'review'].map(id => ({
            id,
            hidden: !tabs.includes(id),
          })),
        ),
      }),
    );
  }
  render(
    <TestProviders store={store} queryClient={createTestQueryClient()}>
      <MemoryRouter initialEntries={['/settings']}>
        <GlobalKeys />
        <Path />
        <KeyboardShortcutModal />
      </MemoryRouter>
    </TestProviders>,
  );
}

function press(key: string) {
  fireEvent.keyDown(document, { key, metaKey: true });
  return screen.getByTestId('path').textContent;
}

describe('GlobalKeys', () => {
  it('opens the tabs in their order with Cmd+1 to Cmd+5', () => {
    renderKeys();
    expect(['1', '2', '3', '4', '5'].map(press)).toEqual([
      '/wealth',
      '/budget',
      '/accounts',
      '/portfolio',
      '/review',
    ]);
    expect(press('6')).toBe('/review');
    expect(press('0')).toBe('/review');
  });

  it('follows tabs moved in Settings', () => {
    renderKeys(['schedules', 'budget']);
    expect(press('1')).toBe('/schedules');
    expect(press('2')).toBe('/budget');
  });

  it('opens the view last used, and from there the first view', () => {
    rememberView('/budget', '/budget/table');
    renderKeys();
    expect(press('2')).toBe('/budget/table');
    expect(press('2')).toBe('/budget');
  });

  it('lists the keys in the shortcuts dialog', () => {
    renderKeys();
    fireEvent.click(screen.getByText('Global'));
    for (const page of [
      'Wealth',
      'Budget',
      'Accounts',
      'Portfolio',
      'Review',
    ]) {
      expect(screen.getByText(`Open ${page}`)).toBeInTheDocument();
    }
  });
});
