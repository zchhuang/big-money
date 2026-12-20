import { MemoryRouter, Route, Routes } from 'react-router';

import { send } from '@actual-app/core/platform/client/connection';
import type {
  PortfolioAccountDetail,
  PortfolioAccountSummary,
  PortfolioActivity,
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

import { AccountPage } from './AccountPage';

// The real page in a real router. Only the budget's engine (`send`), which
// calls the server, is stood in for. Every name and figure is invented.
vi.mock('@actual-app/core/platform/client/connection', () => ({
  send: vi.fn(),
  listen: vi.fn(() => vi.fn()),
  unlisten: vi.fn(),
}));

const currency = { code: 'USD', scale: 2 };
const usd = (minor: string) => ({ ...currency, minor });

function account(
  accountId: string,
  patch: Partial<PortfolioAccountSummary> = {},
): PortfolioAccountSummary {
  return {
    accountId,
    name: `Fixture ${accountId}`,
    currency,
    actualAccountId: null,
    state: 'valued',
    source: { provider: 'fixture-broker', connectionId: 'fixture-1' },
    observedAt: '2026-12-11T12:00:00Z',
    asOf: '2026-12-11T12:00:00Z',
    priceAsOf: '2026-12-10',
    total: usd('100000'),
    cash: usd('20000'),
    unrealizedGain: usd('5000'),
    holdings: 1,
    unknownValues: 0,
    knownBasis: 1,
    unknownBasis: 0,
    derivedBasis: 0,
    partialBasis: 0,
    stale: null,
    reconciliation: {
      status: 'reconciled',
      brokerTotal: usd('100000'),
      brokerAsOf: '2026-12-11T12:00:00Z',
      difference: usd('0'),
      tolerance: usd('1'),
      holdingBreaks: 0,
    },
    ...patch,
  };
}

function activity(
  id: string,
  patch: Partial<PortfolioActivity> = {},
): PortfolioActivity {
  return {
    id,
    accountId: 'taxable',
    date: '2026-12-09',
    type: 'cash',
    subtype: 'deposit',
    holdingId: null,
    ticker: null,
    name: null,
    isCash: false,
    quantity: { units: '0', scale: 0 },
    price: null,
    amount: usd('100000'),
    ...patch,
  };
}

let detail: { data: PortfolioAccountDetail } | { error: string };
let asked: unknown[];
let portfolio: PortfolioHoldings;

function serve(
  patch: Partial<PortfolioAccountDetail> = {},
  summary: Partial<PortfolioAccountSummary> = {},
) {
  detail = {
    data: {
      account: account('taxable', summary),
      holdings: [],
      history: [],
      activity: [],
      activityThrough: '2026-12-11',
      ...patch,
    },
  };
}

beforeEach(() => {
  asked = [];
  portfolio = {
    accounts: [account('taxable'), account('ira')],
    totals: [
      {
        currency,
        total: usd('400000'),
        cash: usd('0'),
        unrealizedGain: null,
        accounts: 2,
        unknownValues: 0,
        knownBasis: 0,
        unknownBasis: 0,
        derivedBasis: 0,
        partialBasis: 0,
        unreconciled: 0,
        stale: 0,
      },
    ],
    positions: [],
    history: [],
  };
  vi.mocked(send).mockImplementation((async (name: string, args: unknown) => {
    if (name === 'portfolio-holdings-get') return { data: portfolio };
    if (name !== 'portfolio-account-get') throw new Error(`unexpected ${name}`);
    asked.push(args);
    return detail;
  }) as unknown as typeof send);
});

function renderPage(path = '/portfolio/accounts/taxable') {
  render(
    <TestProviders
      store={createTestAppStore()}
      queryClient={createTestQueryClient()}
    >
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/portfolio" element={<p>The portfolio</p>} />
          <Route
            path="/portfolio/accounts/:accountId"
            element={<AccountPage />}
          />
        </Routes>
      </MemoryRouter>
    </TestProviders>,
  );
}

describe('AccountPage', () => {
  // The server answers the same for an unknown account, another person's, and
  // a bank account (sync-server financial/router.test.ts).
  it.each([
    'financial-account-not-found',
    'financial-portfolio-account-not-investment',
  ])('shows nothing of an account that is not theirs (%s)', async error => {
    detail = { error };
    renderPage('/portfolio/accounts/someone-elses');

    expect(
      await screen.findByText(
        'There is no investment account of yours at this address.',
      ),
    ).toBeTruthy();
    expect(asked).toEqual([{ id: 'someone-elses' }]);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('region')).toBeNull();

    await userEvent.click(
      screen.getByRole('link', { name: 'See your portfolio' }),
    );
    expect(screen.getByText('The portfolio')).toBeTruthy();
  });

  it('shows its share of the portfolio, and tabs to the other accounts', async () => {
    serve();
    renderPage();

    const share = await screen.findByRole('group', {
      name: 'Share of portfolio',
    });
    expect(share.textContent).toContain('25.0%');
    expect(screen.getByRole('group', { name: 'Cash' }).textContent).toContain(
      '20.0% of the account',
    );
    const tabs = screen.getByRole('navigation', {
      name: 'Investment accounts',
    });
    expect(
      within(tabs)
        .getByRole('link', { name: 'Fixture ira' })
        .getAttribute('href'),
    ).toBe('/portfolio/accounts/ira');
  });

  it.each([
    ['this account', { unknownValues: 1 }, {}, {}],
    ['another one', {}, { unknownValues: 1 }, {}],
    ['an account not read yet', {}, {}, { state: 'no-holdings' as const }],
  ])(
    'says its share leaves out what %s has no value for',
    async (_case, mine, totals, other) => {
      serve({}, mine);
      portfolio = {
        ...portfolio,
        accounts: [account('taxable', mine), account('ira', other)],
        totals: [{ ...portfolio.totals[0], ...totals }],
      };
      renderPage();
      const share = await screen.findByRole('group', {
        name: 'Share of portfolio',
      });
      expect(share.textContent).toContain('25.0%*');
      expect(share.textContent).toContain('of what has a value');
    },
  );

  it.each([
    {
      name: 'adds up',
      reconciliation: {},
      shows: ['Adds up0.00', 'Within a cent per holding'],
    },
    {
      name: 'is short of the broker',
      reconciliation: {
        status: 'unreconciled' as const,
        brokerTotal: usd('121240'),
        difference: usd('-21240'),
      },
      shows: ['1,212.40', '! Short of the broker212.40'],
    },
    {
      name: 'adds up while a holding in it does not',
      reconciliation: { status: 'unreconciled' as const, holdingBreaks: 1 },
      shows: ['A holding differs', '1 holding is worth something else'],
    },
  ])('says whether it $name', async ({ reconciliation, shows }) => {
    serve(
      {},
      {
        reconciliation: {
          status: 'reconciled',
          brokerTotal: usd('100000'),
          brokerAsOf: '2026-12-11T12:00:00Z',
          difference: usd('0'),
          tolerance: usd('1'),
          holdingBreaks: 0,
          ...reconciliation,
        },
      },
    );
    renderPage();
    const panel = await screen.findByRole('region', {
      name: 'Does it add up?',
    });
    for (const text of shows) expect(panel.textContent).toContain(text);
  });

  it('does not know the holdings of an account that was never read', async () => {
    serve(
      {},
      {
        state: 'no-holdings',
        total: null,
        cash: null,
        reconciliation: { status: 'not-checked', reason: 'no-holdings' },
      },
    );
    renderPage();
    const panel = await screen.findByRole('region', {
      name: 'Does it add up?',
    });
    expect(panel.textContent).toContain('Holdings and cashunknown');
    expect(panel.textContent).not.toContain('—');
  });

  it('lists what happened, with no price or cash where there was none', async () => {
    serve({
      activity: [
        activity('buy', {
          type: 'buy',
          subtype: 'buy',
          ticker: 'FERN',
          quantity: { units: '10', scale: 0 },
          price: { ...currency, units: '5241' },
          amount: usd('-52410'),
        }),
        activity('moved', {
          type: 'transfer',
          subtype: 'transfer',
          ticker: 'ALDR',
          quantity: { units: '-5', scale: 0 },
          // What Plaid sends for a price it does not know.
          price: { ...currency, units: '0' },
          amount: usd('0'),
        }),
        activity('arrived', {
          type: 'transfer',
          subtype: 'transfer',
          ticker: 'ALDR',
          quantity: { units: '7', scale: 0 },
          amount: usd('0'),
        }),
        // Brokers sign a sale either way; the word says which it is.
        activity('sell', {
          type: 'sell',
          subtype: 'sell',
          ticker: 'FERN',
          quantity: { units: '-2', scale: 0 },
          price: { code: 'CAD', scale: 2, units: '7000' },
          amount: usd('10482'),
        }),
        ...Array.from({ length: 6 }, (_, index) => activity(`d-${index}`)),
      ],
    });
    renderPage();

    const table = await screen.findByRole('table', { name: 'Recent activity' });
    const line = (index: number) =>
      within(within(table).getAllByRole('row')[index])
        .getAllByRole('cell')
        .map(cell => cell.textContent);
    expect(line(1)).toEqual(['Dec 9', 'Buy', 'FERN', '10', '52.41', '−524.10']);
    expect(line(2)).toEqual(['Dec 9', 'Transfer', 'ALDR', '−5', '', '—']);
    expect(line(3).slice(1, 4)).toEqual(['Transfer', 'ALDR', '+7']);
    expect(line(4).slice(1, 5)).toEqual(['Sell', 'FERN', '2', '70.00 CAD']);
    expect(within(table).getAllByRole('row')).toHaveLength(1 + 8);
    await userEvent.click(screen.getByRole('button', { name: 'Show all 10' }));
    expect(within(table).getAllByRole('row')).toHaveLength(1 + 10);
  });

  it('tells activity that was never read from none', async () => {
    serve({ activityThrough: null });
    renderPage();
    expect(
      await screen.findByText(
        'No activity has been read from this account yet.',
      ),
    ).toBeTruthy();
  });
});
