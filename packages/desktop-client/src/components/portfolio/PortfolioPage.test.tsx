import { MemoryRouter, Route, Routes, useLocation } from 'react-router';

import { send } from '@actual-app/core/platform/client/connection';
import type {
  PortfolioAccountSummary,
  PortfolioOverview,
  PortfolioTotals,
} from '@actual-app/core/types/models';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';

import {
  createTestAppStore,
  createTestQueryClient,
  TestProviders,
} from '#mocks';

import { PortfolioPage } from './PortfolioPage';

// The real page in a real router. Only the budget's engine (`send`), which
// calls the server, is stood in for. Every name and figure is invented.
vi.mock('@actual-app/core/platform/client/connection', () => ({
  send: vi.fn(),
  listen: vi.fn(() => vi.fn()),
  unlisten: vi.fn(),
}));

function usd(minor: string) {
  return { code: 'USD', scale: 2, minor };
}

function account(
  id: string,
  patch: Partial<PortfolioAccountSummary> = {},
): PortfolioAccountSummary {
  return {
    accountId: id,
    name: `Fixture ${id}`,
    currency: { code: 'USD', scale: 2 },
    actualAccountId: null,
    state: 'valued',
    source: { provider: 'fixture-broker', connectionId: 'fixture-1' },
    observedAt: '2026-12-11T12:00:00Z',
    asOf: '2026-12-11T12:00:00Z',
    priceAsOf: '2026-12-10',
    total: usd('327577'),
    cash: usd('12500'),
    unrealizedGain: usd('42100'),
    holdings: 4,
    unknownValues: 0,
    knownBasis: 4,
    unknownBasis: 0,
    stale: null,
    reconciliation: {
      status: 'reconciled',
      brokerTotal: usd('327577'),
      difference: usd('0'),
    },
    ...patch,
  } as PortfolioAccountSummary;
}

function totals(patch: Partial<PortfolioTotals> = {}): PortfolioTotals {
  return {
    currency: { code: 'USD', scale: 2 },
    total: usd('327577'),
    cash: usd('12500'),
    unrealizedGain: usd('42100'),
    accounts: 1,
    unknownValues: 0,
    knownBasis: 4,
    unknownBasis: 0,
    unreconciled: 0,
    stale: 0,
    ...patch,
  };
}

type Reply = { data: PortfolioOverview } | { error: string };
let replies: Reply[];

beforeEach(() => {
  vi.mocked(send).mockReset();
  replies = [];
  vi.mocked(send).mockImplementation((async (name: string) => {
    if (name !== 'portfolio-overview-get') {
      throw new Error(`unexpected ${name}`);
    }
    // The last reply repeats once the list runs out.
    return replies.length > 1 ? replies.shift() : replies[0];
  }) as unknown as typeof send);
});

function Landed() {
  const { pathname } = useLocation();
  return <p data-testid="landed">{pathname}</p>;
}

function renderPage() {
  const queryClient = createTestQueryClient();
  render(
    <TestProviders store={createTestAppStore()} queryClient={queryClient}>
      <MemoryRouter initialEntries={['/portfolio']}>
        <Routes>
          <Route path="/portfolio" element={<PortfolioPage />} />
          <Route path="/bank-sync" element={<Landed />} />
        </Routes>
      </MemoryRouter>
    </TestProviders>,
  );
  return queryClient;
}

async function cell(group: string) {
  const strip = await screen.findByRole('group', { name: 'Portfolio' });
  return within(strip).getByRole('group', { name: group });
}

async function row(name: string) {
  const table = await screen.findByRole('table', {
    name: 'Investment accounts',
  });
  return within(table).getByRole('row', { name });
}

describe('PortfolioPage', () => {
  it('shows the totals and each account, matched to the broker', async () => {
    replies = [
      {
        data: {
          accounts: [
            account('Taxable'),
            account('IRA', {
              total: usd('456234'),
              unrealizedGain: usd('-1999'),
            }),
          ],
          totals: [
            totals({
              total: usd('783811'),
              unrealizedGain: usd('40101'),
              accounts: 2,
            }),
          ],
        },
      },
    ];
    renderPage();

    expect((await cell('Value')).textContent).toContain('7,838.11');
    expect((await cell('Value')).textContent).toContain('2 accounts');
    expect((await cell('Unrealized gain')).textContent).toContain('+');
    expect((await cell('Unrealized gain')).textContent).toContain('401.01');
    expect((await cell('Cash')).textContent).toContain('125.00');

    // By name, whatever order the server sends.
    const table = screen.getByRole('table', { name: 'Investment accounts' });
    expect(
      within(table)
        .getAllByRole('row')
        .map(r => r.getAttribute('aria-label'))
        .filter(Boolean),
    ).toEqual(['Fixture IRA', 'Fixture Taxable']);
    const ira = await row('Fixture IRA');
    expect(within(ira).getByRole('cell', { name: 'Value' }).textContent).toBe(
      '4,562.34',
    );
    expect(
      within(ira).getByRole('cell', { name: 'Unrealized gain' }).textContent,
    ).toBe('-19.99');
    expect(within(ira).getByRole('cell', { name: 'Status' }).textContent).toBe(
      'ok · matches broker',
    );
    expect(screen.queryByText(/^! /)).toBeNull();
  });

  it('reads an unknown value or gain as unknown, never zero', async () => {
    replies = [
      {
        data: {
          accounts: [
            account('Unpriced', {
              total: null,
              unrealizedGain: null,
              unknownValues: 1,
              reconciliation: {
                status: 'not-checked',
                reason: 'values-unknown',
              },
            } as Partial<PortfolioAccountSummary>),
          ],
          totals: [
            totals({
              total: usd('0'),
              unrealizedGain: null,
              unknownValues: 1,
              unknownBasis: 4,
              knownBasis: 0,
            }),
          ],
        },
      },
    ];
    renderPage();

    const unpriced = await row('Fixture Unpriced');
    expect(
      within(unpriced).getByRole('cell', { name: 'Value' }).textContent,
    ).toBe('unknown');
    expect(
      within(unpriced).getByRole('cell', { name: 'Unrealized gain' })
        .textContent,
    ).toBe('unknown');
    expect(
      within(unpriced).getByRole('cell', { name: 'Status' }).textContent,
    ).toBe('partial · 1 unpriced');
    expect(
      within(unpriced).getByText(
        'Some holdings have no price, so the total is partial.',
      ),
    ).toBeTruthy();
    const gain = await cell('Unrealized gain');
    expect(gain.textContent).toContain('unknown');
    expect(gain.textContent).toContain('no cost basis reported');
    expect((await cell('Value')).textContent).toContain(
      'partial · 1 holding unpriced',
    );
  });

  it('marks a partial gain as partial', async () => {
    replies = [
      {
        data: {
          accounts: [account('Gift', { unknownBasis: 1, knownBasis: 3 })],
          totals: [totals({ unknownBasis: 1, knownBasis: 3 })],
        },
      },
    ];
    renderPage();

    expect((await cell('Unrealized gain')).textContent).toContain(
      'partial · basis unknown for 1 holding',
    );
  });

  it.each([
    {
      name: 'an unreconciled account',
      patch: {
        reconciliation: {
          status: 'unreconciled',
          brokerTotal: usd('327677'),
          difference: usd('-100'),
        },
      },
      totals: { unreconciled: 1 },
      status: '! differs from broker',
      line: '! 1 account differs from the broker',
    },
    {
      name: 'old prices',
      patch: {
        stale: { reason: 'price-old', lastSeenAt: '2026-12-11T12:00:00Z' },
      },
      totals: { stale: 1 },
      status: '! prices out of date',
      line: '! 1 account is out of date',
    },
    {
      name: 'an account missing from the last refresh',
      patch: {
        stale: {
          reason: 'not-in-last-refresh',
          lastSeenAt: '2026-12-01T12:00:00Z',
        },
      },
      totals: { stale: 1 },
      status: '! not in last refresh',
      line: '! 1 account is out of date',
    },
  ])('flags $name as needing attention', async c => {
    replies = [
      {
        data: {
          accounts: [
            account('Flagged', c.patch as Partial<PortfolioAccountSummary>),
          ],
          totals: [totals(c.totals)],
        },
      },
    ];
    renderPage();

    const flagged = await row('Fixture Flagged');
    expect(
      within(flagged).getByRole('cell', { name: 'Status' }).textContent,
    ).toBe(c.status);
    expect(screen.getByText(c.line)).toBeTruthy();
  });

  it('says why a broker total that was not read with the holdings is not compared', async () => {
    replies = [
      {
        data: {
          accounts: [
            account('Later', {
              reconciliation: {
                status: 'not-checked',
                reason: 'broker-total-stale',
                brokerAsOf: '2026-12-12T09:00:00Z',
              },
            } as Partial<PortfolioAccountSummary>),
          ],
          totals: [totals()],
        },
      },
    ];
    renderPage();

    const later = await row('Fixture Later');
    expect(
      within(later).getByRole('cell', { name: 'Status' }).textContent,
    ).toBe('not checked');
    expect(
      within(later).getByText(
        "The broker's total was not read with these holdings, so it is not compared.",
      ),
    ).toBeTruthy();
  });

  it('shows one strip per currency, labelled with its code', async () => {
    replies = [
      {
        data: {
          accounts: [
            account('Dollars'),
            account('Euros', {
              currency: { code: 'EUR', scale: 2 },
              total: { code: 'EUR', scale: 2, minor: '100050' },
            }),
          ],
          totals: [
            totals(),
            totals({
              currency: { code: 'EUR', scale: 2 },
              total: { code: 'EUR', scale: 2, minor: '100050' },
              cash: { code: 'EUR', scale: 2, minor: '0' },
              unrealizedGain: null,
            }),
          ],
        },
      },
    ];
    renderPage();

    const euros = await screen.findByRole('group', {
      name: 'Portfolio in EUR',
    });
    expect(
      within(euros).getByRole('group', { name: 'Value (EUR)' }).textContent,
    ).toContain('1,000.50 EUR');
    // Two currencies in a budget with none set: each figure says which.
    const dollarRow = await row('Fixture Dollars');
    expect(
      within(dollarRow).getByRole('cell', { name: 'Value' }).textContent,
    ).toBe('3,275.77 USD');
    const euroRow = await row('Fixture Euros');
    expect(
      within(euroRow).getByRole('cell', { name: 'Value' }).textContent,
    ).toBe('1,000.50 EUR');
  });

  it('sends a person with no investment accounts to Bank Sync', async () => {
    replies = [{ data: { accounts: [], totals: [] } }];
    renderPage();

    await userEvent.click(
      await screen.findByRole('button', { name: 'Open Bank Sync' }),
    );
    expect(screen.getByTestId('landed').textContent).toBe('/bank-sync');
  });

  it.each(['no-server', 'financial-not-configured'])(
    'explains, without an error, a server that serves no portfolio (%s)',
    async error => {
      replies = [{ error }];
      renderPage();

      expect((await screen.findByRole('status')).textContent).toContain(
        'Investments come from your server.',
      );
      expect(screen.queryByRole('alert')).toBeNull();
    },
  );

  it('shows a failure with its reason and loads again on Try again', async () => {
    replies = [
      { error: 'network-failure' },
      { data: { accounts: [account('Taxable')], totals: [totals()] } },
    ];
    renderPage();

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('The portfolio could not be loaded.');
    expect(alert.textContent).toContain('Could not reach the server.');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await row('Fixture Taxable')).toBeTruthy();
  });

  it('keeps the last figures when a refresh fails', async () => {
    replies = [
      { data: { accounts: [account('Taxable')], totals: [totals()] } },
      { error: 'network-failure' },
    ];
    const queryClient = renderPage();
    await row('Fixture Taxable');

    await queryClient
      .refetchQueries({ queryKey: ['portfolio'] })
      .catch(() => undefined);

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Could not refresh. These are the last figures read.',
    );
    expect((await cell('Value')).textContent).toContain('3,275.77');
  });
});
