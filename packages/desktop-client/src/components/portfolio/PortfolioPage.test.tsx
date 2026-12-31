import { MemoryRouter, Route, Routes, useLocation } from 'react-router';

import { send } from '@actual-app/core/platform/client/connection';
import type {
  PortfolioAccountSummary,
  PortfolioHoldings,
  PortfolioOverview,
  PortfolioTotals,
} from '@actual-app/core/types/models';
import type { SyncedPrefs } from '@actual-app/core/types/prefs';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';

import {
  createTestAppStore,
  createTestQueryClient,
  TestProviders,
} from '#mocks';
import { mergeSyncedPrefs } from '#prefs/prefsSlice';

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
    derivedBasis: 0,
    partialBasis: 0,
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
    derivedBasis: 0,
    partialBasis: 0,
    unreconciled: 0,
    stale: 0,
    ...patch,
  };
}

// A read with no positions or history in it sends them empty.
type Reply =
  | { data: PortfolioOverview & Partial<PortfolioHoldings> }
  | { error: string };
let replies: Reply[];

beforeEach(() => {
  vi.mocked(send).mockReset();
  replies = [];
  vi.mocked(send).mockImplementation((async (name: string) => {
    if (name !== 'portfolio-holdings-get') {
      throw new Error(`unexpected ${name}`);
    }
    // The last reply repeats once the list runs out.
    const reply = replies.length > 1 ? replies.shift() : replies[0];
    return reply && 'data' in reply
      ? { data: { positions: [], history: [], ...reply.data } }
      : reply;
  }) as unknown as typeof send);
});

function Landed() {
  const { pathname } = useLocation();
  return <p data-testid="landed">{pathname}</p>;
}

function renderPage(prefs: SyncedPrefs = {}) {
  const queryClient = createTestQueryClient();
  const store = createTestAppStore();
  store.dispatch(mergeSyncedPrefs(prefs));
  render(
    <TestProviders store={store} queryClient={queryClient}>
      <MemoryRouter initialEntries={['/portfolio']}>
        <Routes>
          <Route path="/portfolio" element={<PortfolioPage />} />
          <Route path="/connections" element={<Landed />} />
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

/** One account's line in the Accounts panel. */
function accountLine(name: string) {
  return screen.findByRole('listitem', { name });
}

const usdEach = { code: 'USD', scale: 2 };

function position(
  ticker: string,
  accountId: string,
  patch: Partial<PortfolioHoldings['positions'][number]> = {},
): PortfolioHoldings['positions'][number] {
  return {
    accountId,
    securityId: `${ticker}-${accountId}`,
    holdingId: ticker,
    name: `${ticker} Company`,
    ticker,
    type: 'equity',
    subtype: null,
    isCash: false,
    side: 'long',
    quantity: { units: '10', scale: 0 },
    price: { ...usdEach, units: '10000' },
    priceAsOf: '2026-12-10',
    pricedOn: '2026-12-10',
    value: usd('100000'),
    valueFrom: 'price',
    costBasis: usd('80000'),
    basis: { source: 'broker' },
    unrealizedGain: usd('20000'),
    dayChange: {
      on: '2026-12-10',
      since: '2026-12-09',
      sessions: 1,
      amount: usd('1000'),
      previousValue: usd('99000'),
    },
    weight: null,
    valueBreak: null,
    isSplitSuspected: false,
    dayChangeGap: null,
    ...patch,
  };
}

async function holdings() {
  return screen.findByRole('table', { name: 'Every holding' });
}

async function tickers() {
  return within(await holdings())
    .getAllByRole('rowheader')
    .map(header => header.textContent?.split(' ')[0]);
}

/** One holding's cell, found by its column header. */
async function shown(ticker: string, column: string) {
  const table = await holdings();
  const headers = within(table)
    .getAllByRole('columnheader')
    .map(header => header.textContent?.replace(/ [↑↓]$/, ''));
  expect(headers).toContain(column);
  const line = within(table)
    .getAllByRole('rowheader')
    .find(header => header.textContent?.startsWith(ticker))
    ?.closest('tr');
  return line?.children[headers.indexOf(column)].textContent;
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

    expect((await cell('Portfolio value')).textContent).toContain('7,838.11');
    expect((await cell('Unrealized gain')).textContent).toContain('+');
    expect((await cell('Unrealized gain')).textContent).toContain('401.01');
    expect((await cell('Cash')).textContent).toContain('125.00');

    // The largest first, whatever order the server sends.
    const panel = screen.getByRole('region', { name: 'Accounts' });
    expect(
      within(panel)
        .getAllByRole('listitem')
        .map(line => line.getAttribute('aria-label')),
    ).toEqual(['Fixture IRA', 'Fixture Taxable']);
    const ira = await accountLine('Fixture IRA');
    expect(ira.textContent).toContain('4,562.34');
    expect(ira.textContent).toContain('58.2%');
    expect(ira.textContent).toContain('ok · matches broker');
    expect(screen.queryByText(/^! /)).toBeNull();
  });

  // What the server sends for an account with holdings and not one price
  // (sync-server portfolio/overview.test.ts, "every holding unpriced"):
  // null value and cash, not zero.
  const unpriced = account('Unpriced', {
    priceAsOf: null,
    total: null,
    cash: null,
    unrealizedGain: null,
    holdings: 2,
    unknownValues: 2,
    knownBasis: 0,
    unknownBasis: 2,
    reconciliation: { status: 'not-checked', reason: 'values-unknown' },
  });

  it('reads an account with no prices as unknown, never zero', async () => {
    replies = [
      {
        data: {
          accounts: [unpriced],
          totals: [
            totals({
              total: null,
              cash: null,
              unrealizedGain: null,
              unknownValues: 2,
              knownBasis: 0,
              unknownBasis: 2,
            }),
          ],
        },
      },
    ];
    renderPage();

    const found = await accountLine('Fixture Unpriced');
    expect(found.textContent).toContain('unknown');
    expect(found.textContent).toContain('unknown · 2 unpriced');
    expect(
      within(found).getByText(
        'No holding has a price, so the value is unknown.',
      ),
    ).toBeTruthy();
    const value = await cell('Portfolio value');
    expect(value.textContent).toContain('unknown');
    expect(value.textContent).toContain('no holding has a price');
    expect((await cell('Cash')).textContent).toContain('unknown');
    expect((await cell('Unrealized gain')).textContent).toContain(
      'no cost basis reported',
    );
    // No figure anywhere stands in for the unknown one.
    expect(document.body.textContent).not.toMatch(/0\.00/);
  });

  it('adds up the known accounts and marks the sum partial', async () => {
    replies = [
      {
        data: {
          accounts: [account('Taxable'), unpriced],
          totals: [totals({ accounts: 2, unknownValues: 2, unknownBasis: 2 })],
        },
      },
    ];
    renderPage();

    const value = await cell('Portfolio value');
    expect(value.textContent).toContain('3,275.77');
    expect(value.textContent).toContain('partial · 2 holdings unpriced');
    expect((await accountLine('Fixture Taxable')).textContent).toContain(
      '3,275.77',
    );
    expect((await accountLine('Fixture Unpriced')).textContent).toContain(
      'unknown',
    );
  });

  it('marks the value partial while an account has not been read', async () => {
    replies = [
      {
        data: {
          accounts: [
            account('Taxable'),
            account('New', { state: 'no-holdings', total: null, cash: null }),
          ],
          totals: [totals()],
        },
      },
    ];
    renderPage();
    const value = await cell('Portfolio value');
    expect(value.textContent).toContain('3,275.77*');
    expect(value.textContent).toContain('partial · 1 account not read yet');
    const unread = await accountLine('Fixture New');
    expect(unread.textContent).toContain('unknown');
    expect(unread.textContent).not.toContain('—');
  });

  it('gives a portfolio of only cash no gain, rather than an unknown one', async () => {
    replies = [
      {
        data: {
          accounts: [account('Cash', { unrealizedGain: null, knownBasis: 0 })],
          totals: [totals({ unrealizedGain: null, knownBasis: 0 })],
          positions: [
            position('USD', 'Cash', {
              isCash: true,
              dayChange: null,
              unrealizedGain: null,
            }),
          ],
        },
      },
    ];
    renderPage();
    for (const name of ['Day change', 'Unrealized gain']) {
      const found = await cell(name);
      expect(found.textContent).toContain('—');
      expect(found.textContent).not.toMatch(/unknown|waiting|no cost/);
    }
  });

  it('says what net worth leaves out, where accounts are not in the budget', async () => {
    const inBudget = account('Mapped', { actualAccountId: 'budget-account' });
    const outside = account('Outside', { total: usd('1250') });
    const unread = account('Unread', { total: null, unknownValues: 1 });
    replies = [
      { data: { accounts: [inBudget, outside, unread], totals: [totals()] } },
    ];
    renderPage();
    const panel = await screen.findByRole('region', { name: 'Accounts' });
    expect(panel.textContent).toContain(
      'Net worth leaves out 2 of these accounts, 12.50*: not in this budget.',
    );
  });

  it('says nothing of net worth when every account is in the budget', async () => {
    replies = [
      {
        data: {
          accounts: [account('Mapped', { actualAccountId: 'budget-account' })],
          totals: [totals()],
        },
      },
    ];
    renderPage();
    const panel = await screen.findByRole('region', { name: 'Accounts' });
    expect(panel.textContent).not.toContain('Net worth');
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
      '1 cost unknown',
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
      status: '! 1.00 short of the broker',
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

    expect((await accountLine('Fixture Flagged')).textContent).toContain(
      c.status,
    );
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

    const later = await accountLine('Fixture Later');
    expect(later.textContent).toContain('not checked');
    expect(
      within(later).getByText(
        "The broker's total was not read with these holdings, so it is not compared.",
      ),
    ).toBeTruthy();
  });

  it('shows each currency apart, labelled with its code', async () => {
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
      within(euros).getByRole('group', { name: 'Portfolio value (EUR)' })
        .textContent,
    ).toContain('1,000.50 EUR');
    // Two currencies in a budget with none set: each figure says which.
    expect((await accountLine('Fixture Dollars')).textContent).toContain(
      '3,275.77 USD',
    );
    expect((await accountLine('Fixture Euros')).textContent).toContain(
      '1,000.50 EUR',
    );
  });

  it('sends a person with no investment accounts to Connections', async () => {
    replies = [{ data: { accounts: [], totals: [] } }];
    renderPage();

    await userEvent.click(
      await screen.findByRole('button', { name: 'Open Connections' }),
    );
    expect(screen.getByTestId('landed').textContent).toBe('/connections');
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
    expect(await accountLine('Fixture Taxable')).toBeTruthy();
  });

  it('keeps the last figures when a refresh fails', async () => {
    replies = [
      { data: { accounts: [account('Taxable')], totals: [totals()] } },
      { error: 'network-failure' },
    ];
    const queryClient = renderPage();
    await accountLine('Fixture Taxable');

    await queryClient
      .refetchQueries({ queryKey: ['portfolio'] })
      .catch(() => undefined);

    expect((await screen.findByRole('alert')).textContent).toContain(
      'Could not refresh. These are the last figures read.',
    );
    expect((await cell('Portfolio value')).textContent).toContain('3,275.77');

    // Trying again reads again; a good read clears the failure.
    replies = [
      {
        data: {
          accounts: [account('Taxable', { total: usd('400000') })],
          totals: [totals({ total: usd('400000') })],
        },
      },
    ];
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findAllByText('4,000.00')).not.toHaveLength(0);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  describe('the holdings', () => {
    const late = {
      on: '2026-12-09',
      since: '2026-12-08',
      sessions: 1,
      amount: usd('99900'),
      previousValue: usd('1000'),
    };
    const unpricedHolding = {
      price: null,
      priceAsOf: null,
      pricedOn: null,
      value: null,
      unrealizedGain: null,
      costBasis: null,
      dayChange: null,
    };
    function reply(positions: PortfolioHoldings['positions']) {
      replies = [
        {
          data: {
            accounts: [account('Taxable'), account('IRA')],
            totals: [totals({ accounts: 2, total: usd('500000') })],
            positions,
          },
        },
      ];
    }

    it('marks a cost calculated from trades, and shows a part or why not', async () => {
      reply([
        position('HTMX', 'Taxable', {
          basis: { source: 'derived', since: '2025-08-04' },
        }),
        position('ALDR', 'IRA', {
          costBasis: null,
          unrealizedGain: null,
          basis: {
            source: 'partial',
            cost: usd('36000'),
            quantity: { units: '4', scale: 0 },
            gap: { reason: 'before-history', historyFrom: '2024-12-10' },
          },
        }),
        position('KSTL', 'IRA', {
          costBasis: null,
          unrealizedGain: null,
          basis: { source: 'unknown', gap: { reason: 'shares' } },
        }),
      ]);
      renderPage();

      expect(await shown('HTMX', 'Total cost')).toBe('800.00calc.');
      expect(
        (await screen.findByRole('group', { name: 'Unrealized gain' }))
          .textContent,
      ).toContain('1 cost from your trades');
      expect(
        within(await holdings()).getAllByRole('img', {
          name: 'calculated from your trades',
        }),
      ).not.toHaveLength(0);
      expect(await shown('ALDR', 'Total cost')).toBe(
        '360.00 for 4 of 10 shares',
      );
      expect(await shown('ALDR', 'Gain')).toBe('unknown');
      expect(await shown('KSTL', 'Total cost')).toBe('unknown');
      const unknownCost = within(await holdings()).getByRole('row', {
        name: /^KSTL/,
      });
      expect(
        within(unknownCost)
          .getByText('unknown', { selector: '[aria-description] *' })
          .closest('[aria-description]')
          ?.getAttribute('aria-description'),
      ).toBe("The trades read don't add up to the shares held");
    });

    it('shows one security held at two brokers as one, then by account', async () => {
      reply([
        position('HTMX', 'Taxable'),
        position('HTMX', 'IRA'),
        position('ALDR', 'IRA', { value: usd('50000') }),
      ]);
      renderPage();

      expect(await tickers()).toEqual(['HTMX', 'ALDR', 'Total']);
      expect(await shown('HTMX', 'Quantity')).toBe('20');
      expect(await shown('HTMX', 'Value')).toBe('2,000.00');
      expect(await shown('HTMX', 'Share')).toBe('40.0%');
      expect(await shown('HTMX', 'Avg cost')).toBe('80.00');
      expect(await shown('HTMX', 'Day change')).toBe('+20.00');
      expect(await shown('HTMX', 'Held in')).toBe(
        'Fixture Taxable, Fixture IRA',
      );

      await userEvent.click(screen.getByRole('button', { name: 'By account' }));
      expect(await tickers()).toEqual([
        // The same value, so by name: IRA, then Taxable.
        'Fixture',
        'HTMX',
        'ALDR',
        'Fixture',
        'HTMX',
        'Total',
      ]);
    });

    it('names each total for what it really leaves out', async () => {
      const one = [account('Taxable')];
      const none = { value: null, unrealizedGain: null };
      replies = [
        {
          data: {
            accounts: one,
            totals: [totals()],
            positions: [
              position('ALDR', 'Taxable'),
              position('NOPRICE', 'Taxable', {
                ...none,
                price: null,
                costBasis: usd('50000'),
              }),
              position('NOCOST', 'Taxable', {
                costBasis: null,
                unrealizedGain: null,
              }),
              position('SHORT', 'Taxable', {
                side: 'short',
                value: usd('-90000'),
                costBasis: usd('70000'),
                unrealizedGain: null,
              }),
            ],
          },
        },
      ];
      renderPage();
      // 800 and 500: the one with no price has a cost.
      expect(await shown('Total', 'Total cost')).toContain('1,300.00*');
      expect(await shown('SHORT', 'Total cost')).toBe('700.00');
      for (const note of [
        '* Cost leaves out 1 holding with unknown cost.',
        '* Gain leaves out 2 holdings with no price or unknown cost.',
        '* Cost and gain leave out 1 short holding.',
      ]) {
        expect(screen.getByText(note)).toBeTruthy();
      }
    });

    it('says when a price moved like a split, and marks the value', async () => {
      const one = [account('Taxable')];
      replies = [
        {
          data: {
            accounts: one,
            totals: [totals()],
            positions: [
              position('ALDR', 'Taxable'),
              position('HALF', 'Taxable', {
                dayChange: null,
                isSplitSuspected: true,
              }),
            ],
          },
        },
      ];
      renderPage();
      expect(await shown('HALF', 'Day change')).toBe('unknown');
      const value = await cell('Portfolio value');
      expect(value.textContent).toContain('3,275.77*');
      expect(value.textContent).toContain(
        'uncertain · 1 price moved by about the size of a split',
      );
      expect(
        screen.getByText(
          'Day change is unknown for 1 holding, and its value may be wrong: its price moved by about the size of a split.',
        ),
      ).toBeTruthy();
      expect(screen.queryByText(/prices and activity/)).toBeNull();
    });

    it('says why a day change is not known, and sorts by the biggest move', async () => {
      const change = (minor: string) => ({
        on: '2026-12-10',
        since: '2026-12-09',
        sessions: 1,
        amount: usd(minor),
        previousValue: usd('100000'),
      });
      reply([
        position('HTMX', 'Taxable', { dayChange: change('1000') }),
        position('DROP', 'Taxable', { dayChange: change('-3000') }),
        position('NEW', 'Taxable', {
          dayChange: null,
          dayChangeGap: { reason: 'first-close', firstClose: '2026-12-10' },
        }),
      ]);
      renderPage();
      expect(await shown('NEW', 'Day change')).toBe('new today');
      expect(
        screen.getByText(
          'Day change is not known yet for 1 holding new to Big Money: no earlier close is kept to compare with. It shows from the next trading day.',
        ),
      ).toBeTruthy();
      expect(screen.queryByText(/until its prices and activity/)).toBeNull();
      await userEvent.click(
        screen.getByRole('button', { name: 'Biggest moves first' }),
      );
      const order = within(await holdings())
        .getAllByRole('rowheader')
        .map(header => header.textContent);
      expect(order.slice(0, 3).map(name => name?.slice(0, 4))).toEqual([
        'DROP',
        'HTMX',
        'NEW ',
      ]);
    });

    it('reads what is not known as unknown, and says what totals leave out', async () => {
      reply([
        position('HTMX', 'Taxable'),
        position('MT50', 'Taxable', { dayChange: late, pricedOn: late.on }),
        position('NONE', 'Taxable', unpricedHolding),
      ]);
      renderPage();

      for (const column of [
        'Price',
        'Priced',
        'Day change',
        'Value',
        'Share',
        'Total cost',
      ]) {
        expect(await shown('NONE', column)).toBe('unknown');
      }
      expect(await shown('MT50', 'Day change')).toBe('no price since Dec 9');
      expect(await shown('Total', 'Day change')).toBe('+10.00*');
      expect(await shown('Total', 'Value')).toBe('2,000.00*');
      const day = await cell('Day change, Dec 10');
      expect(day.textContent).toContain('1 not priced yet, 1 unknown');
      expect(
        screen.getByText(
          '* Day change leaves out 1 holding with no Dec 10 price yet.',
        ),
      ).toBeTruthy();
      expect(document.body.textContent).not.toMatch(/(?<![\d,])0\.00/);
    });

    it('shows the change of a holding priced on a later day, and not in the total', async () => {
      reply([
        position('HTMX', 'Taxable'),
        position('BTC', 'Taxable', {
          type: 'cryptocurrency',
          pricedOn: '2026-12-13',
          dayChange: {
            on: '2026-12-13',
            since: '2026-12-12',
            sessions: 1,
            amount: usd('-5000'),
            previousValue: usd('105000'),
          },
        }),
      ]);
      renderPage();

      expect(await shown('BTC', 'Day change')).toBe('−50.00');
      expect(await shown('Total', 'Day change')).toBe('+10.00*');
      const day = await cell('Day change, Dec 10');
      expect(day.textContent).toContain('+10.00');
      expect(day.textContent).toContain('1 priced later');
      expect(
        screen.getByText(
          '* Day change leaves out 1 holding priced after Dec 10.',
        ),
      ).toBeTruthy();
    });

    it('gives cash no day change, cost or gain, rather than unknown ones', async () => {
      reply([
        position('HTMX', 'Taxable'),
        position('USD', 'IRA', {
          isCash: true,
          type: 'cash',
          name: 'US Dollar',
          dayChange: null,
          unrealizedGain: null,
        }),
      ]);
      renderPage();

      expect(await shown('Cash', 'Priced')).toBe('—');
      await userEvent.click(
        await screen.findByRole('button', { name: 'By type' }),
      );
      await userEvent.type(
        screen.getByPlaceholderText('Search ticker or name'),
        'cash',
      );
      for (const column of ['Day change', 'Total cost', 'Gain']) {
        expect(await shown('Total', column)).toBe('—');
      }
    });

    it("names the currency of a price that is not in the account's", async () => {
      reply([
        position('HTMX', 'Taxable', {
          price: { code: 'CAD', scale: 2, units: '13500' },
        }),
      ]);
      renderPage();
      expect(await shown('HTMX', 'Price')).toBe('135.00 CAD');
      expect(await shown('HTMX', 'Avg cost')).toBe('80.00');
    });

    it('sorts by a column, filters, and clears a search with no match', async () => {
      reply([
        position('HTMX', 'Taxable'),
        position('ALDR', 'IRA', { value: usd('50000') }),
      ]);
      renderPage();

      const sort = await screen.findByRole('button', { name: 'Holding' });
      await userEvent.click(sort);
      expect(await tickers()).toEqual(['ALDR', 'HTMX', 'Total']);
      expect(
        within(await holdings())
          .getByRole('columnheader', { name: /^Holding/ })
          .getAttribute('aria-sort'),
      ).toBe('ascending');

      const search = screen.getByPlaceholderText('Search ticker or name');
      await userEvent.type(search, 'htm');
      expect(await tickers()).toEqual(['HTMX', 'Total']);
      expect(screen.getByText('1 of 2 holdings')).toBeTruthy();

      await userEvent.type(search, 'zzz');
      expect(screen.getByText('No holding matches.')).toBeTruthy();
      await userEvent.click(
        screen.getByRole('button', { name: 'Clear search and filters' }),
      );
      expect(await tickers()).toEqual(['ALDR', 'HTMX', 'Total']);
    });
  });

  describe('in privacy mode', () => {
    const width = window.innerWidth;
    afterEach(() => {
      window.innerWidth = width;
    });

    // A hidden figure has a copy with its signs as stars, drawn over it.
    it.each([
      ['on a phone', 375, '10 × 100.00', '10***100*00'],
      ['on a desktop', 1280, '10', '10'],
    ])(
      'hides the figures, quantities and the broker gap %s',
      async (_case, innerWidth, quantity, redacted) => {
        window.innerWidth = innerWidth;
        replies = [
          {
            data: {
              accounts: [
                account('Short', {
                  reconciliation: {
                    status: 'unreconciled',
                    brokerTotal: usd('327677'),
                    difference: usd('-100'),
                  },
                } as Partial<PortfolioAccountSummary>),
              ],
              totals: [totals({ unreconciled: 1 })],
              positions: [position('HTMX', 'Short')],
            },
          },
        ];
        renderPage({ isPrivacyEnabled: 'true' });

        const line = await accountLine('Fixture Short');
        expect(line.textContent).toContain('! differs from broker');
        expect(line.textContent).not.toContain('1.00 short');
        expect(
          within(await cell('Portfolio value')).getByText('3*275*77'),
        ).toBeTruthy();
        expect(screen.getAllByText(quantity)[0]).toBeTruthy();
        expect(
          screen
            .getAllByText(redacted)
            .some(found => found.closest('[aria-hidden="true"]')),
        ).toBe(true);
      },
    );
  });

  it('says what the market did and what was added, or that it is unknown', async () => {
    const point = (date: string, value: string, added: string | null) => ({
      date,
      value: usd(value),
      unknownValues: 0,
      added: added === null ? null : usd(added),
      addedSince: added === null ? null : '2026-12-01',
      started: usd('0'),
    });
    const data = (added: string | null) => ({
      accounts: [account('Taxable')],
      totals: [totals()],
      history: [
        {
          currency: usdEach,
          points: [
            point('2026-12-01', '300000', null),
            point('2026-12-10', '327577', added),
          ],
        },
      ],
    });
    replies = [{ data: data('20000') }];
    const queryClient = renderPage();
    expect((await screen.findByText(/From the market/)).textContent).toContain(
      '+75.77',
    );
    expect(screen.getByText(/You added/).textContent).toContain('200.00');

    replies = [{ data: data(null) }];
    await queryClient.refetchQueries({ queryKey: ['portfolio'] });
    expect(
      await screen.findByText(/How much of the change you added is unknown/),
    ).toBeTruthy();
    expect(screen.queryByText(/From the market/)).toBeNull();
  });

  it('says a range has nothing new yet, rather than drawing nothing', async () => {
    // Today is January 1, 2017: the new year has no reading yet.
    const point = (date: string, value: string) => ({
      date,
      value: usd(value),
      unknownValues: 0,
      added: usd('0'),
      addedSince: '2016-12-20',
      started: usd('0'),
    });
    replies = [
      {
        data: {
          accounts: [account('Taxable')],
          totals: [totals()],
          history: [
            {
              currency: usdEach,
              points: [
                point('2016-12-20', '300000'),
                point('2016-12-30', '327577'),
              ],
            },
          ],
        },
      },
    ];
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'YTD' }));
    expect(
      screen.getByText(
        'No new value after Jan 1, 2017 yet. A longer range shows what came before.',
      ),
    ).toBeTruthy();
    // The key names lines that are not there.
    expect(screen.queryByText(/What you put in:/)).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: '1M' }));
    expect(screen.queryByText(/No new value after/)).toBeNull();
    expect(screen.getByText(/What you put in:/)).toBeTruthy();
  });

  describe('the latest session (1D)', () => {
    const point = (date: string, value: string) => ({
      date,
      value: usd(value),
      unknownValues: 0,
      added: usd('0'),
      addedSince: '2026-12-01',
      started: usd('0'),
    });
    const history = [
      {
        currency: usdEach,
        points: [point('2026-12-01', '300000'), point('2026-12-10', '327577')],
      },
    ];
    const bar = (time: string, units: string) => ({
      time,
      open: null,
      high: null,
      low: null,
      close: { ...usdEach, units },
    });

    /** Answers prices during the day by ticker, or why there are none. */
    function answerIntraday(reply: (symbol: string) => unknown) {
      const answered = vi.mocked(send).getMockImplementation();
      vi.mocked(send).mockImplementation((async (
        name: string,
        args: { symbol: string },
      ) =>
        name === 'market-data-intraday'
          ? reply(args.symbol)
          : answered?.(name as never)) as unknown as typeof send);
    }

    it('adds up the holdings through the day, and says what stays still', async () => {
      replies = [
        {
          data: {
            accounts: [account('Taxable')],
            totals: [totals()],
            positions: [
              position('FIXA', 'Taxable'),
              position('FUND', 'Taxable', { type: 'mutual fund' }),
            ],
            history,
          },
        },
      ];
      answerIntraday(symbol => ({
        data: {
          instrument: {
            symbol,
            name: null,
            assetType: 'stock',
            exchange: null,
            isActive: true,
          },
          range: '1d',
          intervalMinutes: 5,
          bars: [
            bar('2026-12-10T14:30:00.000Z', '10050'),
            bar('2026-12-10T14:35:00.000Z', '9900'),
          ],
          sessions: [
            {
              day: '2026-12-10',
              opensAt: '2026-12-10T14:30:00.000Z',
              closesAt: '2026-12-10T21:00:00.000Z',
            },
          ],
          previousClose: { ...usdEach, units: '10000' },
          isOpen: false,
          fetchedAt: '2026-12-10T22:00:00.000Z',
          stale: false,
        },
      }));
      renderPage();
      await userEvent.click(await screen.findByRole('button', { name: '1D' }));
      // Ten shares a dollar lower, of 2,000.00 held.
      expect(
        (await screen.findByRole('group', { name: 'Change over the day' }))
          .textContent,
      ).toMatch(/[−-]10\.00 −0\.50% since the close before Thu, Dec 10/);
      expect(
        screen.getByText(
          /1 holding with no prices during the day stays at its last value/,
        ),
      ).toBeTruthy();
      expect(
        screen.getByRole('group', {
          name: /Value during the session of Thu, Dec 10, now 1,990\.00/,
        }),
      ).toBeTruthy();
    });

    it('says why there are none, and goes back to the longer ranges', async () => {
      replies = [
        {
          data: {
            accounts: [account('Taxable')],
            totals: [totals()],
            positions: [position('FIXA', 'Taxable')],
            history,
          },
        },
      ];
      answerIntraday(() => ({ error: 'market-data-plan-refused' }));
      renderPage();
      await userEvent.click(await screen.findByRole('button', { name: '1D' }));
      expect(
        await screen.findByText(/need a Tiingo plan that includes IEX/),
      ).toBeTruthy();
      await userEvent.click(screen.getByRole('button', { name: 'All' }));
      expect(await screen.findByText(/From the market/)).toBeTruthy();
    });

    it('is not offered when nothing held has prices during the day', async () => {
      replies = [
        {
          data: {
            accounts: [account('Taxable')],
            totals: [totals()],
            positions: [position('FUND', 'Taxable', { type: 'mutual fund' })],
            history,
          },
        },
      ];
      renderPage();
      expect(await screen.findByRole('button', { name: '1W' })).toBeTruthy();
      expect(screen.queryByRole('button', { name: '1D' })).toBeNull();
    });
  });
});
