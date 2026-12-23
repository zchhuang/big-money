import { MemoryRouter, useLocation } from 'react-router';

import { send } from '@actual-app/core/platform/client/connection';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { categoryQueries } from '#budget';
import { SpreadsheetProvider } from '#hooks/useSpreadsheet';
import {
  createTestAppStore,
  createTestQueryClient,
  TestProviders,
} from '#mocks';
import { payeeQueries } from '#payees';
import { rememberView } from '#util/lastViews';

import { AppSearchProvider } from './appSearch/AppSearchProvider';
import { CommandBar } from './CommandBar';
import { ServerProvider } from './ServerContext';
import { TourProvider } from './tour/TourProvider';

vi.mock('@actual-app/core/platform/client/connection', () => ({
  send: vi.fn(async () => ({ data: [], dependencies: [] })),
  listen: vi.fn(() => vi.fn()),
  unlisten: vi.fn(),
}));

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

function Place() {
  const { pathname, hash, state } = useLocation();
  return (
    <>
      <p data-testid="path">{pathname + hash}</p>
      <p data-testid="state">{JSON.stringify(state)}</p>
    </>
  );
}

async function openSearchWith(typed: string, isOnServer = false) {
  const queryClient = createTestQueryClient();
  queryClient.setDefaultOptions({ queries: { staleTime: Infinity } });
  queryClient.setQueryData(payeeQueries.list().queryKey, [
    { id: 'kroger', name: 'Kroger' },
    { id: 'transfer', name: 'Krona savings', transfer_acct: 'savings' },
  ] as never);
  queryClient.setQueryData(categoryQueries.list().queryKey, {
    list: [{ id: 'groceries', name: 'Groceries' }],
    grouped: [],
  } as never);
  const app = (
    <MemoryRouter initialEntries={['/budget']}>
      <TourProvider>
        <SpreadsheetProvider>
          <AppSearchProvider>
            <CommandBar />
            <Place />
          </AppSearchProvider>
        </SpreadsheetProvider>
      </TourProvider>
    </MemoryRouter>
  );
  render(
    <TestProviders store={createTestAppStore()} queryClient={queryClient}>
      {isOnServer ? <ServerProvider>{app}</ServerProvider> : app}
    </TestProviders>,
  );
  const user = userEvent.setup();
  await user.keyboard('{Meta>}k{/Meta}');
  await user.type(screen.getByRole('combobox'), typed);
  return user;
}

const options = () =>
  screen.getAllByRole('option').map(option => option.textContent);
const path = () => screen.getByTestId('path').textContent;
const state = () =>
  JSON.parse(screen.getByTestId('state').textContent ?? 'null');

describe('CommandBar', () => {
  it('opens a page by another word for it', async () => {
    const user = await openSearchWith('net worth');
    expect(options()[0]).toBe('Wealthnet worth');
    await user.keyboard('{Enter}');
    expect(path()).toBe('/wealth');
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  });

  it('opens the page it names, not the view last open there', async () => {
    rememberView('/wealth', '/wealth/moved');
    const user = await openSearchWith('wealth');
    await user.keyboard('{Enter}');
    expect(path()).toBe('/wealth');
  });

  it.each([
    ['standard categories', '/settings/categories'],
    ['suggest names', '/settings/payees'],
    ['tidy names', '/settings/payees'],
  ])('finds "%s"', async (typed, expected) => {
    const user = await openSearchWith(typed);
    await user.keyboard('{Enter}');
    expect(path()).toBe(expected);
  });

  it('opens a setting where it is on its page', async () => {
    const user = await openSearchWith('date format');
    await user.keyboard('{Enter}');
    expect(path()).toBe('/settings/general#formatting');
  });

  it("opens a payee's and a category's transactions", async () => {
    const user = await openSearchWith('kro');
    expect(options()[0]).toContain('Kroger');
    expect(options().join()).not.toContain('Krona');
    await user.keyboard('{Enter}');
    expect(path()).toBe('/accounts');
    expect(state().filterConditions).toEqual([
      { field: 'payee', op: 'is', value: 'kroger', type: 'id' },
    ]);

    await user.keyboard('{Meta>}k{/Meta}');
    await user.type(screen.getByRole('combobox'), 'grocer{Enter}');
    expect(state().filterConditions).toEqual([
      { field: 'category', op: 'is', value: 'groceries', type: 'id' },
    ]);
  });

  it('searches transactions for anything else, and leaves Reports out', async () => {
    const user = await openSearchWith('reports');
    expect(
      screen.getByText('Nothing in the app has that name.'),
    ).toBeInTheDocument();
    expect(options()).toEqual(['Search transactions for "reports"']);
    await user.keyboard('{Enter}');
    expect(path()).toBe('/accounts');
    expect(state().search).toBe('reports');
  });

  it('looks up stocks and funds by those words, with a server', async () => {
    vi.mocked(send).mockImplementation((async (name: string) =>
      name === 'get-server-url'
        ? 'https://bigmoney.test'
        : { data: [], dependencies: [] }) as unknown as typeof send);
    const user = await openSearchWith('fixture fund', true);
    expect(options()).toEqual([
      'Search transactions for "fixture fund"',
      'Look up "fixture fund" in stocks, ETFs and funds',
    ]);
    await user.click(
      screen.getByRole('option', {
        name: 'Look up "fixture fund" in stocks, ETFs and funds',
      }),
    );
    expect(path()).toBe('/portfolio');
  });

  it('starts empty each time, with pages but not settings', async () => {
    const user = await openSearchWith('date format');
    await user.keyboard('{Escape}{Meta>}k{/Meta}');
    expect(screen.getByRole('combobox')).toHaveValue('');
    expect(options()).toContain('Wealth');
    expect(options()).not.toContain('Formatting');
  });
});
