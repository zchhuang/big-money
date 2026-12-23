import { MemoryRouter } from 'react-router';

import type { SyncedPrefs } from '@actual-app/core/types/prefs';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import {
  createTestAppStore,
  createTestQueryClient,
  TestProviders,
} from '#mocks';
import { installFakeBackend } from '#mocks/fakeBackend';
import { mergeSyncedPrefs } from '#prefs/prefsSlice';

import { PortfolioPage } from './PortfolioPage';

// The real page, store and drag; a fake backend holds the preferences. Every
// name and figure is invented.
const setHandlers = installFakeBackend();
const currency = { code: 'USD', scale: 2 };
const usd = (minor: string) => ({ ...currency, minor });

function account(accountId: string) {
  return {
    accountId,
    name: `Fixture ${accountId}`,
    currency,
    actualAccountId: null,
    state: 'valued',
    asOf: '2026-12-11T12:00:00Z',
    total: usd('300000'),
    cash: usd('0'),
    unrealizedGain: usd('0'),
    holdings: 2,
    unknownValues: 0,
    stale: null,
    reconciliation: { status: 'not-checked', reason: 'no-broker-total' },
  };
}

function position(ticker: string, accountId: string, value: string) {
  return {
    accountId,
    holdingId: ticker,
    name: 'Fund',
    ticker,
    type: 'equity',
    isCash: false,
    side: 'long',
    quantity: { units: '10', scale: 0 },
    price: { ...currency, units: '10000' },
    pricedOn: '2026-12-10',
    value: usd(value),
    costBasis: usd(value),
    basis: { source: 'broker' },
    unrealizedGain: usd('0'),
    dayChange: null,
    isSplitSuspected: false,
    dayChangeGap: null,
  };
}

let saved: Record<string, unknown>;

beforeEach(() => {
  saved = {};
  setHandlers({
    'preferences/save': args => {
      const { id, value } = args as { id: string; value: string };
      saved[id] = JSON.parse(value);
    },
    'portfolio-holdings-get': () => ({
      data: {
        accounts: [account('Taxable'), account('IRA')],
        totals: [
          {
            currency,
            total: usd('600000'),
            cash: usd('0'),
            unrealizedGain: usd('0'),
            accounts: 2,
            unknownValues: 0,
            knownBasis: 3,
            unknownBasis: 0,
            unreconciled: 0,
            stale: 0,
          },
        ],
        positions: [
          position('AAA', 'Taxable', '300000'),
          position('BBB', 'IRA', '200000'),
          position('CCC', 'IRA', '100000'),
        ],
        history: [],
      },
    }),
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function renderPage(prefs: SyncedPrefs = {}) {
  const store = createTestAppStore();
  store.dispatch(mergeSyncedPrefs(prefs));
  render(
    <TestProviders store={store} queryClient={createTestQueryClient()}>
      <MemoryRouter>
        <PortfolioPage />
      </MemoryRouter>
    </TestProviders>,
  );
  await screen.findByRole('table', { name: 'Every holding' });
}

function rows() {
  return within(screen.getByRole('table', { name: 'Every holding' }))
    .getAllByRole('rowheader')
    .map(header => header.textContent?.replace(/ (Fund|\d holdings?)$/, ''));
}
const panel = () => within(screen.getByRole('region', { name: 'Accounts' }));
const accountNames = () =>
  panel()
    .getAllByRole('listitem')
    .map(line => line.getAttribute('aria-label'));

async function press(grip: HTMLElement, key: string) {
  grip.focus();
  await userEvent.keyboard(key);
}

/** jsdom lays nothing out: each row is 20px high, one under another. */
function layOutRows() {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
    function (this: Element) {
      const row = this.closest('tr');
      const at = row
        ? [...document.querySelectorAll('tbody tr')].indexOf(row)
        : 0;
      return new DOMRect(0, at * 20, 100, 20);
    },
  );
}

describe('the order of the portfolio', () => {
  it('keeps the order rows are moved into, until a column sorts them', async () => {
    await renderPage();
    expect(rows()).toEqual(['AAA', 'BBB', 'CCC', 'Total']);
    expect(screen.queryByRole('button', { name: 'My order' })).toBeNull();

    await press(
      screen.getByRole('button', { name: 'Move CCC, 3 of 3' }),
      '{ArrowUp}',
    );
    await waitFor(() => expect(rows()).toEqual(['AAA', 'CCC', 'BBB', 'Total']));
    expect(saved).toEqual({
      'portfolio-holding-order': ['AAA:long', 'CCC:long', 'BBB:long'],
    });

    await userEvent.click(screen.getByRole('button', { name: 'Value' }));
    expect(rows()).toEqual(['AAA', 'BBB', 'CCC', 'Total']);
    await userEvent.click(screen.getByRole('button', { name: 'My order' }));
    expect(rows()).toEqual(['AAA', 'CCC', 'BBB', 'Total']);
  });

  it('drags a row to the line it is let go at, and Escape leaves it', async () => {
    await renderPage();
    layOutRows();
    const grip = screen.getByRole('button', { name: /^Move CCC/ });
    fireEvent.pointerDown(grip, { clientY: 50, pointerId: 1, button: 0 });
    fireEvent.pointerMove(window, { clientY: 2, pointerId: 1 });
    expect(screen.getByTestId('drop-line')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.pointerUp(window, { clientY: 2, pointerId: 1 });
    expect(screen.queryByTestId('drop-line')).toBeNull();
    expect(saved).toEqual({});

    fireEvent.pointerDown(grip, { clientY: 50, pointerId: 1, button: 0 });
    fireEvent.pointerMove(window, { clientY: 2, pointerId: 1 });
    fireEvent.pointerUp(window, { clientY: 2, pointerId: 1 });
    await waitFor(() => expect(rows()).toEqual(['CCC', 'AAA', 'BBB', 'Total']));
  });

  it('leaves a holding another device moved, and a filter hides, in its place', async () => {
    await renderPage({
      'portfolio-holding-order': '["BBB:long","gone:long","AAA:long"]',
    });
    // One it does not name comes last.
    expect(rows()).toEqual(['BBB', 'AAA', 'CCC', 'Total']);
    await userEvent.click(screen.getByRole('button', { name: 'All accounts' }));
    await userEvent.click(
      await screen.findByRole('button', { name: 'Fixture IRA' }),
    );
    expect(rows()).toEqual(['BBB', 'CCC', 'Total']);
    await press(screen.getByRole('button', { name: /^Move CCC/ }), '{ArrowUp}');
    await waitFor(() => expect(rows()).toEqual(['CCC', 'BBB', 'Total']));
    expect(saved['portfolio-holding-order']).toEqual([
      'CCC:long',
      'gone:long',
      'AAA:long',
      'BBB:long',
    ]);
  });

  it('moves an account in the panel, and its group in the table with it', async () => {
    await renderPage({ 'portfolio-account-order': '["Taxable","IRA"]' });
    await userEvent.click(screen.getByRole('button', { name: 'By account' }));
    expect(rows()).toEqual([
      'Fixture Taxable',
      'AAA',
      'Fixture IRA',
      'BBB',
      'CCC',
      'Total',
    ]);
    await press(
      panel().getByRole('button', { name: /^Move Fixture IRA/ }),
      '{ArrowUp}',
    );
    await waitFor(() =>
      expect(accountNames()).toEqual(['Fixture IRA', 'Fixture Taxable']),
    );
    expect(rows()[0]).toBe('Fixture IRA');
  });
});
