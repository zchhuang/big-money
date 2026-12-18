import type { ReactNode } from 'react';
import { MemoryRouter, useLocation } from 'react-router';

import { readFileSync } from 'node:fs';

import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AppNavigation } from '#components/AppNavigation';
import { GlobalKeys } from '#components/GlobalKeys';
import { MorePage } from '#components/mobile/MorePage';
import { ExperimentalFeatures } from '#components/settings/Experimental';
import { SidebarSettings } from '#components/settings/SidebarSettings';
import {
  createTestAppStore,
  createTestQueryClient,
  TestProviders,
} from '#mocks';
import { mergeSyncedPrefs } from '#prefs/prefsSlice';

import { areReportsShown } from './areReportsShown';

vi.mock('@actual-app/core/platform/client/connection', () => ({
  send: vi.fn(async () => ({ data: { enabled: true, alerts: [], unread: 0 } })),
  listen: vi.fn(() => vi.fn()),
  unlisten: vi.fn(),
}));
// Only the desktop app handles the number shortcuts.
vi.mock('@actual-app/core/shared/platform', async importOriginal => ({
  ...(await importOriginal<object>()),
  isBrowser: false,
}));

const savedOrder = [
  'budget',
  'reports',
  'payees',
  'wealth',
  'review',
  'schedules',
  'tags',
  'rules',
  'connections',
];

/** Someone who moved Reports up the menu and starts the app on it. */
function renderWithReportsSaved(children: ReactNode) {
  const store = createTestAppStore();
  store.dispatch(
    mergeSyncedPrefs({
      'sidebar-menu-items': JSON.stringify(
        savedOrder.map(id => ({ id, hidden: false })),
      ),
      'sidebar-start-page': 'reports',
    }),
  );
  render(
    <TestProviders store={store} queryClient={createTestQueryClient()}>
      <MemoryRouter initialEntries={['/budget']}>
        {children}
        <Path />
      </MemoryRouter>
    </TestProviders>,
  );
  return store;
}

function Path() {
  return <p data-testid="path">{useLocation().pathname}</p>;
}

const initialWidth = window.innerWidth;
beforeEach(() => {
  window.innerWidth = 1280;
});
afterEach(() => {
  window.innerWidth = initialWidth;
});

describe('Reports while it is hidden', () => {
  it.each([
    ['the top bar', <AppNavigation key="menu" />, 'Budget'],
    ['the phone More page', <MorePage key="menu" />, 'Schedules'],
  ])('is not in %s', (_name, menu, other) => {
    renderWithReportsSaved(menu);
    expect(screen.getByRole('link', { name: other })).toBeInTheDocument();
    expect(screen.queryByText(/report/i)).not.toBeInTheDocument();
  });

  it('is not in the experimental switches', () => {
    renderWithReportsSaved(<ExperimentalFeatures />);
    expect(screen.getByText('Currency support')).toBeInTheDocument();
    expect(screen.queryByText(/report$/i)).not.toBeInTheDocument();
  });

  it('is not in the menu settings, which keep its place when they save', () => {
    const store = renderWithReportsSaved(<SidebarSettings />);
    expect(screen.queryByText('Reports')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Payees' }));

    const { synced } = store.getState().prefs;
    const saved = JSON.parse(synced['sidebar-menu-items'] ?? '[]');
    expect(
      saved
        .map(({ id }: { id: string }) => id)
        .filter((id: string) => savedOrder.includes(id)),
      // Review is no longer a page (it is the lane on Accounts).
    ).toEqual(savedOrder.filter(id => id !== 'review'));
    expect(saved[1]).toEqual({ id: 'reports', hidden: false });
    expect(saved.find(({ id }: { id: string }) => id === 'payees')).toEqual({
      id: 'payees',
      hidden: true,
    });
    expect(synced['sidebar-start-page']).toBe('reports');
  });

  it('does not open from the desktop app shortcut', () => {
    renderWithReportsSaved(<GlobalKeys />);
    // The second tab shown, though Reports is saved before it.
    fireEvent.keyDown(document, { key: '2', metaKey: true });
    expect(screen.getByTestId('path')).toHaveTextContent('/payees');
  });

  it('is a shortcut of the installed web app only while it is shown', () => {
    const manifest = JSON.parse(
      readFileSync('public/site.webmanifest', 'utf8'),
    ) as { shortcuts: { url: string }[] };
    expect(manifest.shortcuts.some(({ url }) => url === '/reports')).toBe(
      areReportsShown,
    );
  });
});
