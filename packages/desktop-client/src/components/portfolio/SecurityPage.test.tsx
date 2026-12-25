import { MemoryRouter, Route, Routes } from 'react-router';

import { send } from '@actual-app/core/platform/client/connection';
import type {
  MarketHistory,
  MarketHistoryQuery,
  MarketQuotes,
  PortfolioHoldings,
  TradeOrder,
} from '@actual-app/core/types/models';
import { render, screen, within } from '@testing-library/react';
import { vi } from 'vitest';

import {
  createTestAppStore,
  createTestQueryClient,
  TestProviders,
} from '#mocks';

import { SecurityPage } from './SecurityPage';

// The real page in a real router; only the engine (`send`) is stood in for.
// Every name and figure is invented.
vi.mock('@actual-app/core/platform/client/connection', () => ({
  send: vi.fn(),
  listen: vi.fn(() => vi.fn()),
  unlisten: vi.fn(),
}));

const usd = (units: string) => ({ code: 'USD', scale: 2, units });

function historyOf(
  query: MarketHistoryQuery,
  assetType: 'stock' | 'etf' | null,
): MarketHistory {
  const bar = (day: string, close: string) => ({
    day,
    open: null,
    high: null,
    low: null,
    close: usd(close),
    adjClose: usd(close),
    volume: null,
  });
  const bars = [
    bar('2025-12-11', '2000'),
    bar('2026-06-01', '2600'),
    bar('2026-12-10', '2210'),
  ];
  return {
    instrument: {
      symbol: query.symbol,
      name: 'Fixture Airlines',
      assetType,
      exchange: 'NYSE',
      isActive: true,
    },
    range: query.range ?? null,
    from: bars[0].day,
    to: bars[2].day,
    interval: 'daily',
    bars,
    through: '2026-12-10',
    historyStart: '2019-01-02',
    stale: false,
    storedOnly: false,
    missingDays: [],
    missingDayCount: 0,
    summary: {
      first: { day: bars[0].day, close: usd('2000'), adjClose: usd('2000') },
      last: { day: bars[2].day, close: usd('2210'), adjClose: usd('2210') },
      days: 250,
      priceReturnPct: 10.5,
      totalReturnPct: 10.5,
      annualizedReturnPct: 10.47,
      maxDrawdown: { pct: -15, peak: '2026-06-01', trough: '2026-12-10' },
      highestClose: { day: '2026-06-01', close: usd('2600') },
      lowestClose: { day: '2025-12-11', close: usd('2000') },
    },
  };
}

const quotes: MarketQuotes = {
  quotes: [
    {
      symbol: 'FIXA',
      price: usd('2210'),
      previousClose: usd('2190'),
      asOf: '2026-12-10',
      source: 'tiingo',
    },
  ],
  missing: [],
};

let history: (
  query: MarketHistoryQuery,
) => { data: MarketHistory } | { error: string };
let held: PortfolioHoldings['positions'];
let historyAsked: MarketHistoryQuery[];
let orders: TradeOrder[];

function order(id: string, symbol: string): TradeOrder {
  return {
    id,
    accountId: 'acct-1',
    symbol,
    assetType: 'stock',
    side: 'buy',
    size: { kind: 'shares', quantity: { units: '3', scale: 0 } },
    pricing: { type: 'market' },
    timeInForce: { kind: 'gtc' },
    status: 'planned',
    placedAt: null,
    brokerOrderId: null,
    rationale: 'A fixture reason',
    notes: null,
    watchlistItemId: null,
    fillActivityIds: [],
    createdAt: '2026-12-21T15:00:00.000Z',
    updatedAt: '2026-12-21T15:00:00.000Z',
    isLikelyExpired: false,
  };
}

beforeEach(() => {
  historyAsked = [];
  orders = [];
  held = [];
  history = query => ({ data: historyOf(query, 'stock') });
  vi.mocked(send).mockImplementation((async (name: string, args: unknown) => {
    switch (name) {
      case 'market-data-history':
        historyAsked.push(args as MarketHistoryQuery);
        return history(args as MarketHistoryQuery);
      case 'market-data-quotes':
        return { data: quotes };
      case 'market-data-search':
        return {
          data: {
            instruments: [
              {
                symbol: 'FIXA',
                name: 'Fixture Airlines',
                assetType: 'mutual-fund',
                exchange: null,
                isActive: true,
              },
            ],
            source: 'tiingo',
          },
        };
      case 'portfolio-holdings-get':
        return {
          data: {
            accounts: [{ accountId: 'acct-1', name: 'Fixture Brokerage' }],
            positions: held,
          } as unknown as PortfolioHoldings,
        };
      case 'trade-orders-get':
        return { data: orders };
      default:
        throw new Error(`unexpected ${name}`);
    }
  }) as unknown as typeof send);
});

function renderPage(path: string) {
  render(
    <TestProviders
      store={createTestAppStore()}
      queryClient={createTestQueryClient()}
    >
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route
            path="/portfolio/securities/:ticker"
            element={<SecurityPage />}
          />
        </Routes>
      </MemoryRouter>
    </TestProviders>,
  );
}

describe('SecurityPage', () => {
  it('shows any ticker, held or not, reading its history through the handler', async () => {
    renderPage('/portfolio/securities/fixa');
    expect(await screen.findByText("You don't hold this.")).toBeTruthy();
    expect(screen.getByText('FIXA · Stock · NYSE')).toBeTruthy();
    // Its first visit asks the server, which reads its whole history.
    expect(historyAsked).toContainEqual({
      symbol: 'FIXA',
      range: '1y',
      interval: 'daily',
    });
    const now = await screen.findByRole('group', { name: 'Price now' });
    expect(now.textContent).toBe('22.10+0.20 +0.91%Close of Dec 10, 2026');
    const figures = screen.getByRole('region', { name: 'Key figures' });
    expect(
      within(figures)
        .getAllByRole('definition')
        .map(cell => cell.textContent),
    ).toEqual(['20.00 – 26.00', '+10.50%', '+10.50%', '−15.00%']);
    // The same price chart as a holding's, with 1D and 5D for a stock.
    const price = screen.getByRole('region', { name: 'Price' });
    expect(within(price).getByRole('button', { name: '1D' })).toBeTruthy();
    expect(
      await within(price).findByRole('group', {
        name: 'Change over the range',
      }),
    ).toBeTruthy();
  });

  it("lists the ticker's logged orders, and plans one", async () => {
    orders = [order('o1', 'FIXA'), order('o2', 'OTHR')];
    renderPage('/portfolio/securities/FIXA');
    const region = await screen.findByRole('region', {
      name: 'Your FIXA orders',
    });
    const table = within(region).getByRole('table', {
      name: 'Your FIXA orders',
    });
    expect(within(table).getAllByRole('row')).toHaveLength(2);
    expect(
      within(table).getByRole('row', { name: 'Buy FIXA' }),
    ).toHaveTextContent('3 sharesMarketGTCFixture BrokeragePlanned');
    expect(
      screen.getByRole('button', { name: 'Plan an order for FIXA' }),
    ).toBeTruthy();
  });

  it('links to the holding when it is held by ticker and kind', async () => {
    held = [
      {
        holdingId: 'holding-7',
        ticker: 'FIXA',
        type: 'equity',
      } as PortfolioHoldings['positions'][number],
    ];
    renderPage('/portfolio/securities/FIXA');
    expect(await screen.findByText('You hold this.')).toBeTruthy();
    expect(
      screen.getByRole('link', { name: 'Open your holding' }),
    ).toHaveProperty(
      'href',
      expect.stringMatching(/\/portfolio\/holdings\/holding-7$/),
    );
  });

  it('does not count a holding of another kind under the same letters', async () => {
    held = [
      {
        holdingId: 'holding-7',
        ticker: 'FIXA',
        type: 'mutual fund',
      } as PortfolioHoldings['positions'][number],
    ];
    renderPage('/portfolio/securities/FIXA');
    expect(await screen.findByText("You don't hold this.")).toBeTruthy();
  });

  it('learns the kind of a ticker opened by its address, and has no 1D for a fund', async () => {
    history = query => ({ data: historyOf(query, null) });
    renderPage('/portfolio/securities/FIXA');
    expect(await screen.findByText('FIXA · Mutual fund · NYSE')).toBeTruthy();
    const price = screen.getByRole('region', { name: 'Price' });
    expect(within(price).queryByRole('button', { name: '1D' })).toBeNull();
  });

  it.each([
    [
      'market-data-no-key',
      'Prices from market data need a Tiingo key, saved in Settings, General, Market data. Open Settings',
    ],
    [
      'market-data-rate-limited',
      "The Tiingo key's allowance is used up for now (50 requests an hour, 1,000 a day). Try again later.",
    ],
    ['market-data-not-found', 'Market data has no prices for FIXA.'],
  ])('says why there is nothing on %s', async (error, sentence) => {
    history = () => ({ error });
    renderPage('/portfolio/securities/FIXA');
    expect((await screen.findByRole('note')).textContent).toBe(sentence);
  });
});
