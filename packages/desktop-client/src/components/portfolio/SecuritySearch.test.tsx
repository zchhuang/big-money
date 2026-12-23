import { MemoryRouter } from 'react-router';

import { send } from '@actual-app/core/platform/client/connection';
import type {
  MarketSearchResult,
  PortfolioHoldings,
} from '@actual-app/core/types/models';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';

import {
  createTestAppStore,
  createTestQueryClient,
  TestProviders,
} from '#mocks';

import { SecuritySearch } from './SecuritySearch';

vi.mock('@actual-app/core/platform/client/connection', () => ({
  send: vi.fn(),
  listen: vi.fn(() => vi.fn()),
  unlisten: vi.fn(),
}));

// Invented securities: one held, one of another kind under held letters,
// and one not held.
const result: MarketSearchResult = {
  instruments: [
    {
      symbol: 'FIXE',
      name: 'Fixture Total Market ETF',
      assetType: 'etf',
      exchange: null,
      isActive: true,
    },
    {
      symbol: 'FIXF',
      name: 'Fixture Index Fund',
      assetType: 'mutual-fund',
      exchange: 'NAS',
      isActive: false,
    },
    {
      symbol: 'FIXS',
      name: 'Fixture Software',
      assetType: 'stock',
      exchange: 'NYSE',
      isActive: true,
    },
  ],
  source: 'tiingo',
};

let searched: string[];
let answer: { data: MarketSearchResult } | { error: string };

beforeEach(() => {
  searched = [];
  answer = { data: result };
  vi.mocked(send).mockImplementation((async (name: string, args: unknown) => {
    if (name === 'market-data-search') {
      searched.push((args as { query: string }).query);
      return answer;
    }
    if (name === 'portfolio-holdings-get') {
      return {
        data: {
          positions: [
            { holdingId: 'h-1', ticker: 'FIXE', type: 'etf' },
            { holdingId: 'h-2', ticker: 'FIXS', type: 'mutual fund' },
          ],
        } as unknown as PortfolioHoldings,
      };
    }
    throw new Error(`unexpected ${name}`);
  }) as unknown as typeof send);
});

function renderSearch(path = '/portfolio') {
  render(
    <TestProviders
      store={createTestAppStore()}
      queryClient={createTestQueryClient()}
    >
      <MemoryRouter initialEntries={[path]}>
        <SecuritySearch />
      </MemoryRouter>
    </TestProviders>,
  );
}

const rows = () =>
  within(screen.getByRole('list', { name: 'Securities found' }))
    .getAllByRole('link')
    .map(link => [link.textContent, link.getAttribute('href')]);

describe('SecuritySearch', () => {
  it('finds tickers held or not, and marks the held ones by ticker and kind', async () => {
    renderSearch();
    await userEvent.type(
      screen.getByRole('searchbox', { name: 'Look up a stock, ETF or fund' }),
      'fix',
    );
    await screen.findByRole('list', { name: 'Securities found' });
    expect(rows()).toEqual([
      ['FIXEFixture Total Market ETFETFHeld', '/portfolio/securities/FIXE'],
      [
        'FIXFFixture Index FundMutual fund · NAS · no longer traded',
        '/portfolio/securities/FIXF',
      ],
      // Held as a fund, so not this stock (L034).
      ['FIXSFixture SoftwareStock · NYSE', '/portfolio/securities/FIXS'],
    ]);
    // It waits for a pause in typing: one request, not one a letter.
    expect(searched).toEqual(['fix']);
  });

  it('starts from the words app search sends', async () => {
    renderSearch('/portfolio?q=fixture');
    await screen.findByRole('list', { name: 'Securities found' });
    expect(searched).toEqual(['fixture']);
  });

  it('says how to get a key, with the way to Settings', async () => {
    answer = { error: 'market-data-no-key' };
    renderSearch('/portfolio?q=fix');
    const note = await screen.findByRole('note');
    expect(
      within(note).getByRole('link', { name: 'Open Settings' }),
    ).toHaveProperty(
      'href',
      expect.stringMatching(/\/settings\/general#market-data$/),
    );
  });
});
