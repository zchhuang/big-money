import { MemoryRouter, Route, Routes } from 'react-router';

import { send } from '@actual-app/core/platform/client/connection';
import type {
  PortfolioHoldings,
  TradeOrder,
  TradeOrderDraft,
} from '@actual-app/core/types/models';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';

import {
  createTestAppStore,
  createTestQueryClient,
  TestProviders,
} from '#mocks';

import { TradeOrdersPage } from './TradeOrdersPage';

// The real page in a real router; only the engine (`send`) is stood in for,
// keeping orders as the server does. Every account, ticker and reason is
// invented.
vi.mock('@actual-app/core/platform/client/connection', () => ({
  send: vi.fn(),
  listen: vi.fn(() => vi.fn()),
  unlisten: vi.fn(),
}));
let isNarrowWidth = false;
vi.mock('@actual-app/components/hooks/useResponsive', () => ({
  useResponsive: () => ({ isNarrowWidth, isWideWidth: !isNarrowWidth }),
}));

let orders: TradeOrder[];
let saved: { id: string | null; order: TradeOrderDraft }[];

function stored(id: string, extra: Partial<TradeOrder> = {}): TradeOrder {
  return {
    id,
    accountId: 'acct-1',
    symbol: 'LMNG',
    assetType: 'stock',
    side: 'buy',
    size: { kind: 'shares', quantity: { units: '10', scale: 0 } },
    pricing: { type: 'limit', limit: { code: 'USD', scale: 2, minor: '4150' } },
    timeInForce: { kind: 'day' },
    status: 'placed',
    placedAt: '2026-12-21T15:10:00.000Z',
    brokerOrderId: 'C12ABCD',
    rationale: 'Cheap if margins hold.',
    notes: null,
    watchlistItemId: null,
    fillActivityIds: [],
    createdAt: '2026-12-21T15:00:00.000Z',
    updatedAt: '2026-12-21T15:10:00.000Z',
    isLikelyExpired: true,
    ...extra,
  };
}

beforeEach(() => {
  isNarrowWidth = false;
  saved = [];
  orders = [
    stored('o2', {
      symbol: 'HDVX',
      side: 'sell',
      size: {
        kind: 'amount',
        amount: { code: 'USD', scale: 2, minor: '50000' },
      },
      pricing: { type: 'market' },
      status: 'cancelled',
      placedAt: null,
      brokerOrderId: null,
      rationale: null,
      isLikelyExpired: false,
    }),
    stored('o1'),
  ];
  vi.mocked(send).mockImplementation((async (name: string, args: never) => {
    const body = args as Record<string, never>;
    switch (name) {
      case 'trade-orders-get':
        return { data: structuredClone(orders) };
      case 'trade-order-save': {
        const { size }: TradeOrderDraft = body.order;
        saved.push({ id: body.id ?? null, order: body.order });
        // As the server: no order is for no shares.
        if (size.kind === 'shares' && size.quantity === '0') {
          return { error: 'invalid-trade-order-size' };
        }
        return { data: { id: body.id ?? 'o-new' } };
      }
      case 'trade-order-remove':
        orders = orders.filter(order => order.id !== body.id);
        return { data: null };
      case 'portfolio-holdings-get':
        return {
          data: {
            accounts: [
              { accountId: 'acct-1', name: 'Fixture Brokerage' },
              { accountId: 'acct-2', name: 'Fixture IRA' },
            ],
            positions: [
              { accountId: 'acct-2', ticker: 'FERN', type: 'equity' },
            ],
          } as unknown as PortfolioHoldings,
        };
      default:
        throw new Error(`unexpected ${name}`);
    }
  }) as unknown as typeof send);
});

function renderPage(path = '/portfolio/orders') {
  render(
    <TestProviders
      store={createTestAppStore()}
      queryClient={createTestQueryClient()}
    >
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/portfolio/orders" element={<TradeOrdersPage />} />
        </Routes>
      </MemoryRouter>
    </TestProviders>,
  );
}

const cells = (row: HTMLElement) =>
  within(row)
    .getAllByRole('cell')
    .map(cell => cell.textContent);

describe('TradeOrdersPage', () => {
  it('lists open orders, with one likely expired, and the rest on Done', async () => {
    renderPage();
    const table = await screen.findByRole('table', { name: 'Orders' });
    const row = within(table).getByRole('row', { name: 'Buy LMNG' });
    await waitFor(() => expect(cells(row)[5]).toBe('Fixture Brokerage'));
    expect(cells(row).slice(1)).toEqual([
      'Buy',
      '10 shares',
      'Limit 41.50',
      'Day',
      'Fixture Brokerage',
      'Placed · likely expired',
      'C12ABCD',
      'Cheap if margins hold.',
      'Edit',
    ]);
    expect(within(table).queryByRole('row', { name: 'Sell HDVX' })).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    const done = screen.getByRole('table', { name: 'Orders' });
    expect(cells(within(done).getByRole('row', { name: 'Sell HDVX' }))).toEqual(
      [
        '—',
        'Sell',
        '$500.00',
        'Market',
        'Day',
        'Fixture Brokerage',
        'Cancelled',
        '—',
        '—',
        'Edit',
      ],
    );
  });

  it('plans an order for a ticker, in the account that holds it', async () => {
    renderPage('/portfolio/orders?plan=FERN&kind=stock&from=item-7');
    const form = await screen.findByRole('form', { name: 'Plan an order' });
    expect(within(form).getByRole('textbox', { name: 'Ticker' })).toHaveValue(
      'FERN',
    );
    await waitFor(() =>
      expect(within(form).getByLabelText('Account')).toHaveTextContent(
        'Fixture IRA',
      ),
    );
    await userEvent.click(within(form).getByRole('button', { name: 'Limit' }));
    await userEvent.type(
      within(form).getByRole('textbox', { name: 'Shares' }),
      '2.5',
    );
    await userEvent.type(
      within(form).getByRole('textbox', { name: 'Limit price' }),
      '51.00',
    );
    await userEvent.type(
      within(form).getByRole('textbox', { name: 'Rationale' }),
      'Adding on the dip.',
    );
    await userEvent.click(
      within(form).getByRole('button', { name: 'Log the order' }),
    );
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]).toEqual({
      id: null,
      order: expect.objectContaining({
        accountId: 'acct-2',
        symbol: 'FERN',
        assetType: 'stock',
        size: { kind: 'shares', quantity: '2.5' },
        type: 'limit',
        limitPrice: '51.00',
        stopPrice: null,
        status: 'planned',
        rationale: 'Adding on the dip.',
        watchlistItemId: 'item-7',
      }),
    });
    await waitFor(() =>
      expect(screen.queryByRole('form', { name: 'Plan an order' })).toBeNull(),
    );
  });

  it('edits an order, shows a refusal, and removes one', async () => {
    renderPage();
    const table = await screen.findByRole('table', { name: 'Orders' });
    await userEvent.click(
      within(table).getByRole('button', { name: 'Edit Buy LMNG' }),
    );
    const form = screen.getByRole('form', { name: 'Edit the LMNG order' });
    const shares = within(form).getByRole('textbox', { name: 'Shares' });
    await userEvent.clear(shares);
    await userEvent.type(shares, '0');
    await userEvent.click(within(form).getByRole('button', { name: 'Save' }));
    expect(await within(form).findByRole('alert')).toHaveTextContent(
      /number of shares above zero/,
    );
    expect(saved[0]).toMatchObject({ id: 'o1', order: { status: 'placed' } });

    await userEvent.click(
      within(form).getByRole('button', { name: 'Remove from the log' }),
    );
    await waitFor(() =>
      expect(screen.getByText('No open orders.')).toBeInTheDocument(),
    );
  });

  it('shows two lines an order on a phone', async () => {
    isNarrowWidth = true;
    renderPage();
    const list = await screen.findByRole('list', { name: 'Orders' });
    const item = within(list).getByRole('listitem', { name: 'Buy LMNG' });
    await waitFor(() => expect(item).toHaveTextContent('Fixture Brokerage'));
    expect(item).toHaveTextContent('Buy LMNG 10 shares');
    expect(item).toHaveTextContent('Placed · likely expired');
    expect(item).toHaveTextContent('Limit 41.50 · Day · Fixture Brokerage');
  });
});
