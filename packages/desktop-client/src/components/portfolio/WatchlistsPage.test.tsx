import { MemoryRouter, Route, Routes } from 'react-router';

import { send } from '@actual-app/core/platform/client/connection';
import type {
  MarketQuote,
  PortfolioHoldings,
  Watchlist,
  WatchlistItem,
} from '@actual-app/core/types/models';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';

import {
  createTestAppStore,
  createTestQueryClient,
  TestProviders,
} from '#mocks';

import { WatchlistsPage } from './WatchlistsPage';
import { WatchlistStar } from './WatchlistStar';

// The real page in a real router; only the engine (`send`) is stood in for,
// with a few lines that keep lists as the server does. Every ticker, price
// and note is invented.
vi.mock('@actual-app/core/platform/client/connection', () => ({
  send: vi.fn(),
  listen: vi.fn(() => vi.fn()),
  unlisten: vi.fn(),
}));
let isNarrowWidth = false;
vi.mock('@actual-app/components/hooks/useResponsive', () => ({
  useResponsive: () => ({ isNarrowWidth, isWideWidth: !isNarrowWidth }),
}));

const usd = (units: string) => ({ code: 'USD', scale: 2, units });
const quotes: MarketQuote[] = [
  {
    symbol: 'LMNG',
    price: usd('5000'),
    previousClose: usd('4900'),
    asOf: '2026-12-22',
    source: 'tiingo',
  },
  {
    symbol: 'HDVX',
    price: usd('2000'),
    previousClose: usd('2100'),
    asOf: '2026-12-22',
    source: 'tiingo',
  },
];
const instruments = [
  {
    symbol: 'CGRX',
    name: 'Fixture Growth Fund',
    assetType: 'mutual-fund',
    exchange: null,
    isActive: true,
  },
];

let lists: Watchlist[];
let calls: [string, unknown][];
let nextId: number;

function item(symbol: string, extra: Partial<WatchlistItem> = {}) {
  return {
    id: `item-${symbol}`,
    symbol,
    assetType: 'stock',
    note: null,
    target: null,
    addedAt: '2026-12-20T12:00:00.000Z',
    ...extra,
  } satisfies WatchlistItem;
}

beforeEach(() => {
  isNarrowWidth = false;
  calls = [];
  nextId = 1;
  lists = [
    {
      id: 'list-1',
      name: 'Ideas',
      createdAt: '2026-12-20T12:00:00.000Z',
      items: [
        item('LMNG', {
          note: 'Cheap if margins hold.',
          target: {
            direction: 'below',
            price: { code: 'USD', scale: 2, minor: '4500' },
          },
        }),
        item('HDVX', { assetType: 'etf' }),
      ],
    },
  ];
  vi.mocked(send).mockImplementation((async (name: string, args: never) => {
    calls.push([name, args]);
    const body = args as Record<string, never>;
    switch (name) {
      case 'watchlists-get':
        return { data: structuredClone(lists) };
      case 'watchlist-save': {
        const id = `list-new-${nextId++}`;
        lists.push({ id, name: body.name, createdAt: '', items: [] });
        return { data: { id } };
      }
      case 'watchlist-item-add': {
        const id = `item-new-${nextId++}`;
        lists
          .find(list => list.id === body.watchlistId)
          ?.items.push(item(body.symbol, { id, assetType: body.assetType }));
        return { data: { id } };
      }
      case 'watchlist-item-change':
      case 'watchlist-item-remove':
        return { data: null };
      case 'market-data-quotes':
        return {
          data: {
            quotes: quotes.filter(quote =>
              (body.symbols as string[]).includes(quote.symbol),
            ),
            missing: [],
          },
        };
      case 'market-data-search':
        return { data: { instruments, source: 'tiingo' } };
      case 'portfolio-holdings-get':
        return {
          data: {
            positions: [
              { holdingId: 'holding-9', ticker: 'HDVX', type: 'etf' },
            ],
          } as unknown as PortfolioHoldings,
        };
      default:
        throw new Error(`unexpected ${name}`);
    }
  }) as unknown as typeof send);
});

function renderPage(element = <WatchlistsPage />) {
  render(
    <TestProviders
      store={createTestAppStore()}
      queryClient={createTestQueryClient()}
    >
      <MemoryRouter initialEntries={['/portfolio/watchlists']}>
        <Routes>
          <Route path="/portfolio/watchlists" element={element} />
        </Routes>
      </MemoryRouter>
    </TestProviders>,
  );
}

const cells = (row: HTMLElement) =>
  within(row)
    .getAllByRole('cell')
    .map(cell => cell.textContent);

describe('WatchlistsPage', () => {
  it('shows each ticker with its price, day, target, distance, holding and note', async () => {
    renderPage();
    const table = await screen.findByRole('table', { name: 'Ideas' });
    const lmng = await within(table).findByRole('row', { name: 'LMNG' });
    await waitFor(() => expect(cells(lmng)[0]).toBe('50.00'));
    expect(cells(lmng)).toEqual([
      '50.00',
      '+2.04%',
      'Falls to 45.00',
      '−10.0% to go',
      '—',
      'Cheap if margins hold.',
      'Plan orderEdit',
    ]);
    // Held is worked out from the holdings, by ticker and kind.
    const hdvx = within(table).getByRole('row', { name: 'HDVX' });
    expect(within(hdvx).getByRole('link', { name: 'Held' })).toHaveProperty(
      'href',
      expect.stringMatching(/\/portfolio\/holdings\/holding-9$/),
    );
    expect(cells(hdvx).slice(0, 4)).toEqual(['20.00', '−4.76%', '—', '—']);
  });

  it('sorts by a heading, and back', async () => {
    renderPage();
    const table = await screen.findByRole('table', { name: 'Ideas' });
    await within(table).findByText('20.00');
    const order = () =>
      within(table)
        .getAllByRole('rowheader')
        .map(cell => cell.textContent?.split(' ')[0]);
    expect(order()).toEqual(['LMNG', 'HDVX']);
    await userEvent.click(within(table).getByRole('button', { name: 'Price' }));
    expect(order()).toEqual(['LMNG', 'HDVX']);
    await userEvent.click(
      within(table).getByRole('button', { name: /^Price/ }),
    );
    expect(order()).toEqual(['HDVX', 'LMNG']);
  });

  it('adds a ticker found by search, with its kind', async () => {
    renderPage();
    await screen.findByRole('table', { name: 'Ideas' });
    await userEvent.type(
      screen.getByRole('searchbox', { name: 'Add a ticker to Ideas' }),
      'growth',
    );
    await userEvent.click(
      await screen.findByRole('button', { name: 'Add CGRX' }),
    );
    expect(calls).toContainEqual([
      'watchlist-item-add',
      { watchlistId: 'list-1', symbol: 'CGRX', assetType: 'mutual-fund' },
    ]);
    expect(await screen.findByRole('row', { name: 'CGRX' })).toBeTruthy();
  });

  it('keeps a note and a target price', async () => {
    renderPage();
    const table = await screen.findByRole('table', { name: 'Ideas' });
    await userEvent.click(
      within(table).getByRole('button', { name: 'Edit HDVX' }),
    );
    const editor = screen.getByRole('group', { name: 'Edit HDVX' });
    await userEvent.type(within(editor).getByRole('textbox'), 'Income later');
    await userEvent.click(
      within(editor).getByRole('button', { name: 'Rises to' }),
    );
    await userEvent.type(
      within(editor).getByRole('textbox', { name: 'Target price' }),
      '60',
    );
    await userEvent.click(within(editor).getByRole('button', { name: 'Save' }));
    expect(calls).toContainEqual([
      'watchlist-item-change',
      {
        id: 'item-HDVX',
        change: {
          note: 'Income later',
          target: { direction: 'above', price: '60' },
        },
      },
    ]);
  });

  it('starts with a first list to make', async () => {
    lists = [];
    renderPage();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Make a list' }),
    );
    expect(calls).toContainEqual(['watchlist-save', { name: 'Watchlist' }]);
    expect(await screen.findByText(/Nothing on this list yet/)).toBeTruthy();
  });

  it('shows two lines a ticker on a phone', async () => {
    isNarrowWidth = true;
    renderPage();
    const list = await screen.findByRole('list', { name: 'Ideas' });
    const lmng = within(list).getByRole('listitem', { name: 'LMNG' });
    await waitFor(() => expect(lmng.textContent).toContain('50.00'));
    expect(lmng.textContent).toBe(
      'LMNG50.00+2.04%Falls to 45.00 · −10.0% to goCheap if margins hold.Edit',
    );
  });
});

describe('WatchlistStar', () => {
  it('puts a ticker on a list, and says which', async () => {
    renderPage(
      <WatchlistStar
        instrument={{ symbol: 'CGRX', assetType: 'mutual-fund' }}
      />,
    );
    await userEvent.click(
      await screen.findByRole('button', { name: 'Add to a watchlist' }),
    );
    await userEvent.click(screen.getByRole('button', { name: /Ideas/ }));
    expect(calls).toContainEqual([
      'watchlist-item-add',
      { watchlistId: 'list-1', symbol: 'CGRX', assetType: 'mutual-fund' },
    ]);
    expect(
      await screen.findByRole('button', { name: /Ideas/, pressed: true }),
    ).toBeTruthy();
    await userEvent.keyboard('{Escape}');
    expect(
      await screen.findByRole('button', {
        name: 'On Ideas. Change watchlists',
      }),
    ).toBeTruthy();
  });
});
