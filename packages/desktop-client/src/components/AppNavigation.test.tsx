import { MemoryRouter, useLocation } from 'react-router';

import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createTestAppStore,
  createTestQueryClient,
  TestProviders,
} from '#mocks';
import { mergeSyncedPrefs } from '#prefs/prefsSlice';

import { alertQueries } from './alerts/queries';
import { AppNavigation } from './AppNavigation';
import { MobileNavTabs } from './mobile/MobileNavTabs';
import { scheduleSuggestionQueries } from './schedules/queries';
import { getDefaultSidebarMenuItems } from './sidebar/sidebarMenu';
import type { SidebarMenuItemId } from './sidebar/sidebarMenu';

vi.mock('@actual-app/core/platform/client/connection', () => ({
  send: vi.fn(async () => ({ data: [], dependencies: [] })),
  listen: vi.fn(() => vi.fn()),
  unlisten: vi.fn(),
}));

const initialWidth = window.innerWidth;
beforeEach(() => {
  window.innerWidth = 1280;
});
afterEach(() => {
  window.innerWidth = initialWidth;
  vi.restoreAllMocks();
});

type Options = {
  path?: string;
  tabs?: SidebarMenuItemId[];
  unread?: number;
  found?: number;
};

const defaultTabs: SidebarMenuItemId[] = ['wealth', 'budget', 'accounts'];

function renderNavigation({
  path = '/wealth',
  tabs = defaultTabs,
  unread = 0,
  found = 0,
}: Options = {}) {
  const store = createTestAppStore();
  store.dispatch(
    mergeSyncedPrefs({
      'sidebar-menu-items': JSON.stringify(
        getDefaultSidebarMenuItems().map(({ id }) => ({
          id,
          hidden: !tabs.includes(id),
        })),
      ),
    }),
  );
  const queryClient = createTestQueryClient();
  queryClient.setDefaultOptions({ queries: { staleTime: Infinity } });
  queryClient.setQueryData(alertQueries.inbox().queryKey, {
    kind: 'ready',
    inbox: { enabled: true, alerts: [], unread },
  } as never);
  queryClient.setQueryData(
    scheduleSuggestionQueries.pending().queryKey,
    Array.from({ length: found }) as never,
  );
  render(
    <TestProviders store={store} queryClient={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <AppNavigation />
        <MobileNavTabs />
        <Path />
      </MemoryRouter>
    </TestProviders>,
  );
}

function Path() {
  return <p data-testid="path">{useLocation().pathname}</p>;
}

const bar = () => within(screen.getByTestId('app-navigation'));
const trigger = () => bar().getByRole('button', { name: /more pages/i });
const menu = () =>
  within(screen.getByRole('navigation', { name: 'More pages' }));

describe('the desktop top bar', () => {
  it('has every page, as a tab or behind "…"', async () => {
    renderNavigation();
    expect(
      bar()
        .getAllByRole('link')
        .map(link => link.textContent),
    ).toEqual(['Wealth', 'Budget', 'Accounts']);

    await userEvent.click(trigger());
    expect(
      menu()
        .getAllByRole('link')
        .map(link => link.textContent),
    ).toEqual([
      'Portfolio',
      'Review',
      'Schedules',
      'Owed to me',
      'Alerts',
      'Payees',
      'Tags',
      'Rules',
      'Connections',
      'Settings',
    ]);
  });

  it('has no "…" when every page is a tab', () => {
    renderNavigation({ tabs: getDefaultSidebarMenuItems().map(i => i.id) });
    expect(bar().queryByRole('button')).not.toBeInTheDocument();
  });

  it('opens, moves and closes from the keyboard', async () => {
    renderNavigation();
    act(() => trigger().focus());
    await userEvent.keyboard('{Enter}');
    expect(menu().getByRole('link', { name: 'Portfolio' })).toHaveFocus();
    await userEvent.keyboard('{ArrowUp}');
    expect(menu().getByRole('link', { name: 'Settings' })).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}{ArrowDown}');
    expect(menu().getByRole('link', { name: 'Review' })).toHaveFocus();

    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(trigger()).toHaveFocus());
    expect(screen.getByTestId('path')).toHaveTextContent('/wealth');

    await userEvent.keyboard('{Enter}{End}{Enter}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByTestId('path')).toHaveTextContent('/settings');
  });

  it('names the open page when it is behind "…", and marks only it', async () => {
    renderNavigation({
      path: '/settings/payees',
      tabs: ['wealth', 'settings'],
    });
    expect(trigger()).toHaveAccessibleName('Payees, current page. More pages');
    expect(bar().getByRole('link', { name: 'Settings' })).not.toHaveAttribute(
      'aria-current',
    );

    await userEvent.click(trigger());
    expect(menu().getByRole('link', { current: 'page' })).toHaveTextContent(
      'Payees',
    );
  });

  it('marks the open tab, and leaves "…" without a page', () => {
    renderNavigation({ path: '/accounts/one' });
    expect(bar().getByRole('link', { current: 'page' })).toHaveTextContent(
      'Accounts',
    );
    expect(trigger()).toHaveAccessibleName('More pages');
  });

  it('adds up what needs attention behind "…", and shows it on its row', async () => {
    renderNavigation({ unread: 2, found: 3 });
    expect(trigger()).toHaveAccessibleName(
      'More pages, 3 suggestions to review, 2 unread alerts',
    );
    expect(trigger()).toHaveTextContent('5');

    await userEvent.click(trigger());
    expect(
      menu().getByRole('link', { name: /^Alerts ?, 2 unread alerts$/ }),
    ).toBeInTheDocument();
    expect(
      menu().getByRole('link', {
        name: /^Schedules ?, 3 suggestions to review$/,
      }),
    ).toBeInTheDocument();
  });

  it('leaves a tab\'s own count out of "…"', () => {
    renderNavigation({ unread: 2, found: 3, tabs: ['wealth', 'alerts'] });
    expect(
      bar().getByRole('link', { name: /^Alerts ?, 2 unread alerts$/ }),
    ).toBeInTheDocument();
    expect(trigger()).toHaveAccessibleName(
      'More pages, 3 suggestions to review',
    );
  });

  it('moves the tabs that do not fit behind "…"', async () => {
    // 60px a tab, in a row with room for two.
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
      function (this: Element) {
        const index = [...(this.parentElement?.children ?? [])].indexOf(this);
        const right = this.tagName === 'A' ? (index + 1) * 60 : 130;
        return { ...new DOMRect(0, 0, right, 20).toJSON(), right };
      },
    );
    renderNavigation();
    // Hidden ones stay in the page to be measured, out of everyone's reach.
    expect(
      bar()
        .getAllByRole('link')
        .map(link => link.textContent),
    ).toEqual(['Wealth', 'Budget']);

    await userEvent.click(trigger());
    expect(menu().getAllByRole('link')[0]).toHaveTextContent('Accounts');
  });
});

describe('the phone tab bar', () => {
  it('shows on More what needs attention on any page behind it', () => {
    renderNavigation({ unread: 2, found: 1, tabs: ['wealth', 'alerts'] });
    expect(
      screen.getByRole('link', {
        name: /^More ?, 1 suggestion to review, 2 unread alerts$/,
      }),
    ).toBeInTheDocument();
  });
});
