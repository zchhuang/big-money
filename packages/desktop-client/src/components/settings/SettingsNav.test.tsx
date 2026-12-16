import { MemoryRouter } from 'react-router';

import { render, screen } from '@testing-library/react';

import { createTestAppStore, TestProviders } from '#mocks';
import { mergeSyncedPrefs } from '#prefs/prefsSlice';

import { SettingsNav } from './SettingsNav';

function renderNav(initialPath: string, sidebarMenuItems?: unknown[]) {
  const store = createTestAppStore();
  if (sidebarMenuItems) {
    store.dispatch(
      mergeSyncedPrefs({
        'sidebar-menu-items': JSON.stringify(sidebarMenuItems),
      }),
    );
  }

  return render(
    <TestProviders store={store}>
      <MemoryRouter initialEntries={[initialPath]}>
        <SettingsNav />
      </MemoryRouter>
    </TestProviders>,
  );
}

describe('SettingsNav', () => {
  it('links every section under /settings', () => {
    renderNav('/settings');

    const hrefs = screen
      .getAllByRole('link')
      .map(link => link.getAttribute('href'));

    expect(hrefs).toEqual([
      '/settings/general',
      '/settings/categories',
      '/settings/payees',
      '/settings/tags',
      '/settings/rules',
      '/settings/connections',
      '/settings/advanced',
      '/settings/experimental',
    ]);
  });

  it('leaves out pages that are shown in the sidebar', () => {
    renderNav('/settings', [
      { id: 'budget', hidden: false },
      { id: 'payees', hidden: false },
      { id: 'schedules', hidden: true },
    ]);

    const hrefs = screen
      .getAllByRole('link')
      .map(link => link.getAttribute('href'));

    expect(hrefs).toEqual([
      '/settings/general',
      '/settings/categories',
      '/settings/tags',
      '/settings/rules',
      '/settings/connections',
      '/settings/advanced',
      '/settings/experimental',
    ]);
  });

  it('marks the current section as active', () => {
    renderNav('/settings/rules');

    expect(screen.getByRole('link', { name: 'Rules' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.getByRole('link', { name: 'General' })).not.toHaveAttribute(
      'aria-current',
    );
  });
});
