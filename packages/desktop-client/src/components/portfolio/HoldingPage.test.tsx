import { MemoryRouter, Route, Routes } from 'react-router';

import { send } from '@actual-app/core/platform/client/connection';
import type {
  MarketHistory,
  MarketHistoryQuery,
  MarketIntraday,
  MarketIntradayQuery,
  PortfolioAccountSummary,
  PortfolioActivity,
  PortfolioHoldingDetail,
  PortfolioLot,
} from '@actual-app/core/types/models';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';

import {
  createTestAppStore,
  createTestQueryClient,
  TestProviders,
} from '#mocks';

import { HoldingPage } from './HoldingPage';
import type { PortfolioPosition } from './holdingRows';
import { lotFigures, wholeMonths } from './lotRows';

// The real page in a real router. Only the budget's engine (`send`), which
// calls the server, is stood in for. Every name and figure is invented.
vi.mock('@actual-app/core/platform/client/connection', () => ({
  send: vi.fn(),
  listen: vi.fn(() => vi.fn()),
  unlisten: vi.fn(),
}));

const currency = { code: 'USD', scale: 2 };
const usd = (minor: string) => ({ ...currency, minor });

function account(accountId: string, total: string): PortfolioAccountSummary {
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
    total: usd(total),
    cash: usd('0'),
    unrealizedGain: usd('5000'),
    holdings: 1,
    unknownValues: 0,
    knownBasis: 1,
    unknownBasis: 0,
    derivedBasis: 0,
    partialBasis: 0,
    stale: null,
    reconciliation: { status: 'not-checked', reason: 'no-broker-total' },
  };
}

function position(
  accountId: string,
  patch: Partial<PortfolioPosition> = {},
): PortfolioPosition {
  return {
    accountId,
    holdingId: 'holding-1',
    securityId: `security-${accountId}`,
    name: 'Harbor Total Market ETF',
    ticker: 'HTMX',
    type: 'etf',
    subtype: null,
    isCash: false,
    side: 'long',
    quantity: { units: '10', scale: 0 },
    price: { ...currency, units: '10000' },
    priceAsOf: '2026-12-10',
    pricedOn: '2026-12-10',
    value: usd('100000'),
    valueFrom: 'price',
    costBasis: usd('80000'),
    basis: { source: 'broker' },
    unrealizedGain: usd('20000'),
    weight: null,
    valueBreak: null,
    isSplitSuspected: false,
    dayChangeGap: null,
    dayChange: {
      on: '2026-12-10',
      since: '2026-12-09',
      sessions: 1,
      amount: usd('500'),
      previousValue: usd('99500'),
    },
    ...patch,
  } as PortfolioPosition;
}

function lot(accountId: string, patch: Partial<PortfolioLot> = {}) {
  return {
    accountId,
    side: 'long',
    isReported: true,
    isDerived: false,
    purchasedOn: '2024-05-15',
    quantity: { units: '10', scale: 0 },
    cost: usd('80000'),
    value: usd('100000'),
    unrealizedGain: usd('20000'),
    ...patch,
  } satisfies PortfolioLot;
}

function record(
  id: string,
  patch: Partial<PortfolioActivity>,
): PortfolioActivity {
  return {
    id,
    accountId: 'taxable',
    date: '2026-12-09',
    type: 'buy',
    subtype: 'buy',
    holdingId: 'holding-1',
    ticker: 'HTMX',
    name: 'Harbor Total Market ETF',
    isCash: false,
    quantity: { units: '10', scale: 0 },
    price: { ...currency, units: '8000' },
    amount: usd('-80000'),
    ...patch,
  };
}

function detailOf(
  patch: Partial<PortfolioHoldingDetail> = {},
): PortfolioHoldingDetail {
  return {
    holdingId: 'holding-1',
    name: 'Harbor Total Market ETF',
    ticker: 'HTMX',
    accounts: [account('ira', '300000'), account('taxable', '500000')],
    totals: [
      {
        currency,
        total: usd('800000'),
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
    positions: [position('taxable'), position('ira')],
    lots: [lot('ira'), lot('taxable')],
    history: [
      {
        currency,
        points: [
          { date: '2026-12-09', value: usd('199000'), cost: usd('160000') },
          { date: '2026-12-10', value: usd('200000'), cost: usd('160000') },
        ],
      },
    ],
    closes: [
      { day: '2026-12-09', price: { ...currency, units: '9950' } },
      { day: '2026-12-08', price: { ...currency, units: '9900' } },
    ],
    activity: [],
    activityCoverage: [],
    ...patch,
  };
}

let answer: { data: PortfolioHoldingDetail } | { error: string };
let asked: unknown[];
// The market-data server: no key, until a test gives it prices.
let market: (query: MarketHistoryQuery) =>
  | { data: MarketHistory }
  | {
      error: string;
    };
let marketAsked: MarketHistoryQuery[];
// Its IEX prices during the day: refused by the plan until a test gives some.
let intraday: (
  query: MarketIntradayQuery,
) => { data: MarketIntraday } | { error: string };
let intradayAsked: MarketIntradayQuery[];

beforeEach(() => {
  asked = [];
  marketAsked = [];
  intradayAsked = [];
  market = () => ({ error: 'market-data-no-key' });
  intraday = () => ({ error: 'market-data-plan-refused' });
  vi.mocked(send).mockImplementation((async (name: string, args: unknown) => {
    if (name === 'market-data-history') {
      const query = args as MarketHistoryQuery;
      marketAsked.push(query);
      return market(query);
    }
    if (name === 'market-data-intraday') {
      const query = args as MarketIntradayQuery;
      intradayAsked.push(query);
      return intraday(query);
    }
    if (name !== 'portfolio-holding-get') throw new Error(`unexpected ${name}`);
    asked.push(args);
    return answer;
  }) as unknown as typeof send);
});

function renderPage() {
  render(
    <TestProviders
      store={createTestAppStore()}
      queryClient={createTestQueryClient()}
    >
      <MemoryRouter initialEntries={['/portfolio/holdings/holding-1']}>
        <Routes>
          <Route path="/portfolio" element={<p>The portfolio</p>} />
          <Route
            path="/portfolio/holdings/:holdingId"
            element={<HoldingPage />}
          />
        </Routes>
      </MemoryRouter>
    </TestProviders>,
  );
}

const cell = async (name: string) =>
  (await screen.findByRole('group', { name })).textContent;
const rowsOf = (name: string) =>
  within(screen.getByRole('table', { name }))
    .getAllByRole('row')
    .slice(1)
    .map(row =>
      [...row.querySelectorAll('th, td')].map(entry => entry.textContent),
    );

describe('HoldingPage', () => {
  it('shows nothing of a holding that is not theirs', async () => {
    answer = { error: 'financial-portfolio-holding-not-found' };
    renderPage();
    expect(
      await screen.findByText('There is no holding of yours at this address.'),
    ).toBeTruthy();
    expect(asked).toEqual([{ id: 'holding-1' }]);
    expect(screen.queryByRole('region')).toBeNull();
  });

  it('adds up every account that holds it, the largest account first', async () => {
    answer = { data: detailOf() };
    renderPage();
    expect(await cell('Value')).toContain('2,000.00');
    expect(await cell('Day change, Dec 10')).toContain('+10.00');
    expect(await cell('Quantity')).toContain('20in 2 accounts');
    expect(await cell('Share of portfolio')).toContain('25.0%');
    expect(await cell('Average cost')).toContain('80.00');
    expect(await cell('Unrealized gain')).toContain('+400.00+25.0%');
    expect(rowsOf('Tax lots').at(-1)?.slice(0, 3)).toEqual(['Total', '', '20']);
    expect(rowsOf('Where you hold it').at(-1)?.slice(0, 2)).toEqual([
      'Total',
      '20',
    ]);
    expect(rowsOf('Tax lots').map(([, name]) => name)).toEqual([
      'Fixture taxable',
      'Fixture ira',
      '',
    ]);
    expect(rowsOf('Tax lots')[0]).toEqual([
      'May 15, 2024 2 y 6 mo',
      'Fixture taxable',
      '10',
      '80.00',
      '800.00',
      '1,000.00',
      '+200.00',
    ]);
  });

  it('lists the prices its day change is worked out from', async () => {
    answer = { data: detailOf() };
    renderPage();
    expect(
      await screen.findByText(
        'Day change compares 100.00 on Dec 10 with the close of 99.50 on Dec 9.',
      ),
    ).toBeTruthy();
    expect(rowsOf('Price history')).toEqual([
      ['Dec 10 latest price', '100.00', '+0.50%'],
      ['Dec 9 close', '99.50', '+0.51%'],
      ['Dec 8 close', '99.00', '—'],
    ]);
  });

  it('says a holding is new rather than a bare unknown', async () => {
    const gap = { reason: 'first-close', firstClose: '2026-12-10' } as const;
    answer = {
      data: detailOf({
        positions: [
          position('taxable', { dayChange: null, dayChangeGap: gap }),
        ],
        closes: [],
      }),
    };
    renderPage();
    const sentence =
      'New: the first close kept is from Dec 10. The change shows from the next trading day.';
    expect(await cell('Day change, Dec 10')).toContain(sentence);
    expect(screen.getAllByText(sentence)).toHaveLength(2);
  });

  it('names a change from an older close by its day', async () => {
    const older = {
      on: '2026-12-10',
      since: '2026-12-08',
      sessions: 2,
      amount: usd('1000'),
      previousValue: usd('99000'),
    };
    answer = {
      data: detailOf({
        positions: [
          position('taxable', { dayChange: older }),
          position('ira', { dayChange: older }),
        ],
      }),
    };
    renderPage();
    expect(await cell('Change since Dec 8')).toContain('+20.00');
    expect(
      screen.getByText(
        'No close was kept for the trading day before Dec 10, so the change compares 100.00 with the close of 99.00 on Dec 8, 2 trading days earlier.',
      ),
    ).toBeTruthy();
  });

  it('says unknown, never zero, for a cost the broker does not send', async () => {
    const noCost = { costBasis: null, unrealizedGain: null };
    answer = {
      data: detailOf({
        positions: [position('taxable', { ...noCost, dayChange: null })],
        lots: [
          lot('taxable', {
            isReported: false,
            isDerived: false,
            purchasedOn: null,
            cost: null,
            unrealizedGain: null,
          }),
        ],
      }),
    };
    renderPage();
    expect(await cell('Average cost')).toContain('unknown');
    expect(await cell('Total cost')).toContain('unknown');
    expect(await cell('Unrealized gain')).toContain('unknown');
    expect(await cell('Day change, Dec 10')).toContain('unknown');
    expect(rowsOf('Tax lots')).toEqual([
      [
        'Dates not reported',
        'Fixture taxable',
        '10',
        'unknown',
        'unknown',
        '1,000.00',
        'unknown',
      ],
    ]);
    expect(document.body.textContent).not.toMatch(/(^|[^\d.,])0\.00/);
  });

  describe('a cost the broker does not send', () => {
    it('shows one calculated from the trades, marked, with its lots', async () => {
      answer = {
        data: detailOf({
          positions: [
            position('taxable', {
              basis: { source: 'derived', since: '2025-08-04' },
            }),
          ],
          lots: [
            lot('taxable', {
              isReported: false,
              isDerived: true,
              purchasedOn: '2025-08-04',
            }),
          ],
        }),
      };
      renderPage();
      expect(await cell('Total cost')).toBe(
        'Total cost800.00calc.calculated from your trades, first in first out',
      );
      expect(
        screen.getByRole('img', { name: 'calculated from your trades' }),
      ).toBeTruthy();
      expect(await cell('Unrealized gain')).toContain('+200.00');
      expect(rowsOf('Tax lots')[0].slice(0, 5)).toEqual([
        'Aug 4, 2025 1 y 4 mo',
        'Fixture taxable',
        '10',
        '80.00',
        '800.00',
      ]);
      expect(
        screen.getByText(/lots are calculated from your trades/),
      ).toBeTruthy();
    });

    it('shows what some shares cost, and why the rest is unknown', async () => {
      answer = {
        data: detailOf({
          positions: [
            position('taxable', {
              costBasis: null,
              unrealizedGain: null,
              basis: {
                source: 'partial',
                cost: usd('36000'),
                quantity: { units: '4', scale: 0 },
                gap: { reason: 'before-history', historyFrom: '2024-12-10' },
              },
            }),
          ],
          lots: [
            lot('taxable', {
              isReported: false,
              isDerived: true,
              purchasedOn: null,
              quantity: { units: '6', scale: 0 },
              cost: null,
              unrealizedGain: null,
            }),
          ],
        }),
      };
      renderPage();
      expect(await cell('Total cost')).toBe(
        "Total cost360.00 for 4 of 10 sharesBought before December 2024, where Big Money's trade history starts",
      );
      expect(await cell('Unrealized gain')).toContain('unknown');
      expect(rowsOf('Tax lots')[0][0]).toBe('Before the trades read');
    });

    it('says why it is unknown, never zero', async () => {
      answer = {
        data: detailOf({
          positions: [
            position('taxable', {
              costBasis: null,
              unrealizedGain: null,
              basis: {
                source: 'unknown',
                gap: { reason: 'transfer-in', on: '2026-03-02' },
              },
            }),
          ],
        }),
      };
      renderPage();
      expect(await cell('Total cost')).toBe(
        'Total costunknownShares moved in on Mar 2, 2026 without their cost',
      );
    });
  });

  it('adds up the dividends paid out, and lists a day by account, the largest first', async () => {
    const dividend = { type: 'cash', subtype: 'dividend' } as const;
    answer = {
      data: detailOf({
        activity: [
          record('b', { ...dividend, accountId: 'ira', amount: usd('750') }),
          record('a', { ...dividend, amount: usd('1250') }),
          record('c', { date: '2026-12-08' }),
        ],
      }),
    };
    renderPage();
    expect(
      (await screen.findByRole('region', { name: 'Where you hold it' }))
        .textContent,
    ).toContain('Dividends and interest on record: +20.00');
    expect(
      rowsOf('Buys, sells and dividends').map(([, what, where]) => [
        what,
        where,
      ]),
    ).toEqual([
      ['Dividend', 'Fixture taxable'],
      ['Dividend', 'Fixture ira'],
      ['Buy', 'Fixture taxable'],
    ]);
  });

  it('keeps dividends in different currencies apart', async () => {
    const dividend = { type: 'cash', subtype: 'dividend' } as const;
    answer = {
      data: detailOf({
        activity: [
          record('a', { ...dividend, amount: usd('1000') }),
          record('b', {
            ...dividend,
            amount: { code: 'CAD', scale: 2, minor: '1000' },
          }),
        ],
      }),
    };
    renderPage();
    const { textContent } = await screen.findByRole('region', {
      name: 'Where you hold it',
    });
    expect(textContent).toContain('+10.00, +10.00 CAD');
    expect(textContent).not.toContain('20.00.');
  });

  it('leaves a gap in the cost line where the cost was not known', async () => {
    const costs = ['160000', '160000', null, '170000', '170000'];
    answer = {
      data: detailOf({
        history: [
          {
            currency,
            points: costs.map((cost, index) => ({
              date: `2026-12-0${index + 1}`,
              value: usd('200000'),
              cost: cost === null ? null : usd(cost),
            })),
          },
        ],
      }),
    };
    renderPage();
    const chart = await screen.findByRole('group', {
      name: /^Value and cost since/,
    });
    const strokes = [...chart.querySelectorAll('.recharts-line-curve')].map(
      line => line.getAttribute('d')?.match(/M/g)?.length,
    );
    // The cost, in two pieces; the value, in one.
    expect(strokes).toEqual([2, 1]);
  });

  it('says when the price moved like a split, and marks the value', async () => {
    answer = {
      data: detailOf({
        positions: [
          position('taxable', { dayChange: null, isSplitSuspected: true }),
        ],
      }),
    };
    renderPage();
    expect(await cell('Day change, Dec 10')).toContain(
      'price moved by about the size of a split',
    );
    expect(await cell('Value')).toContain('1,000.00*uncertain');
  });

  it('shows the cost of a holding with no price', async () => {
    answer = {
      data: detailOf({
        positions: [
          position('taxable', {
            price: null,
            value: null,
            costBasis: usd('50000'),
            unrealizedGain: null,
            dayChange: null,
          }),
        ],
        lots: [
          lot('taxable', {
            cost: usd('50000'),
            value: null,
            unrealizedGain: null,
          }),
        ],
      }),
    };
    renderPage();
    expect(await cell('Total cost')).toContain('500.00');
    expect(await cell('Average cost')).toContain('50.00');
    expect(await cell('Unrealized gain')).toContain('unknownneeds a price');
  });

  it('says its share leaves out what has no value', async () => {
    const detail = detailOf();
    answer = {
      data: { ...detail, totals: [{ ...detail.totals[0], unknownValues: 1 }] },
    };
    renderPage();
    expect(await cell('Share of portfolio')).toContain(
      '25.0%*of what has a value',
    );
  });

  it('keeps what happened to a holding that was sold', async () => {
    answer = {
      data: detailOf({
        positions: [],
        lots: [],
        activity: [record('a', { type: 'sell', subtype: 'sell' })],
      }),
    };
    renderPage();
    expect(
      await screen.findByText('You no longer hold this. Its history is below.'),
    ).toBeTruthy();
    expect(rowsOf('Buys, sells and dividends')[0][1]).toBe('Sell');
    expect(screen.queryByRole('region', { name: 'Tax lots' })).toBeNull();
  });
});

describe('HoldingPage charts', () => {
  const history = (
    points: Array<[string, string | null, string | null]>,
  ): PortfolioHoldingDetail['history'] => [
    {
      currency,
      points: points.map(([date, value, cost]) => ({
        date,
        value: value === null ? null : usd(value),
        cost: cost === null ? null : usd(cost),
      })),
    },
  ];
  const valueChart = () =>
    screen.findByRole('group', { name: /^Value and cost since/ });
  const shownDots = (chart: HTMLElement) =>
    [...chart.querySelectorAll('circle.value-dot')].filter(
      dot => dot.getAttribute('visibility') === 'visible',
    );

  it('draws a known day between two gaps as a dot', async () => {
    // More days than get a dot each, with one known day alone.
    const values = [
      '1',
      '2',
      '3',
      '4',
      null,
      '6',
      null,
      '8',
      '9',
      '10',
      '11',
      '12',
    ];
    answer = {
      data: detailOf({
        history: history(
          values.map((value, index) => [
            `2026-12-${String(index + 1).padStart(2, '0')}`,
            value && `${value}0000`,
            '50000',
          ]),
        ),
      }),
    };
    renderPage();
    expect(shownDots(await valueChart())).toHaveLength(1);
  });

  it('puts every date on the axis at the start of its own day', async () => {
    // Eight days, seven ticks: evenly spaced in time, most would fall
    // between two days.
    answer = {
      data: detailOf({
        history: history(
          Array.from({ length: 8 }, (_, index) => [
            `2026-12-0${index + 1}`,
            String(100000 + index * 1000),
            '50000',
          ]),
        ),
      }),
    };
    renderPage();
    const chart = await valueChart();
    const days = [...chart.querySelectorAll('circle.value-dot')].map(dot =>
      Number(dot.getAttribute('cx')),
    );
    const ticks = [
      ...chart.querySelectorAll(
        '.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value',
      ),
    ].map(tick => Number(tick.getAttribute('x')));
    expect(ticks.length).toBeGreaterThan(2);
    for (const x of ticks) {
      expect(days.some(day => Math.abs(day - x) < 0.01)).toBe(true);
    }
  });

  it('says so instead of drawing a chart with nothing known', async () => {
    answer = {
      data: detailOf({
        history: history([
          ['2026-12-09', null, null],
          ['2026-12-10', null, null],
        ]),
      }),
    };
    renderPage();
    expect(
      await screen.findByText(
        'No day in this range has a known value to draw.',
      ),
    ).toBeTruthy();
    expect(
      screen.queryByRole('group', { name: /^Value and cost since/ }),
    ).toBeNull();
    expect(screen.queryByText('What those shares cost')).toBeNull();
    expect(screen.queryByText('Value of the shares held that day')).toBeNull();
  });

  it('keys only the lines it has', async () => {
    answer = {
      data: detailOf({
        history: history([
          ['2026-12-09', '199000', null],
          ['2026-12-10', '200000', null],
        ]),
      }),
    };
    renderPage();
    await valueChart();
    expect(screen.getByText('Value of the shares held that day')).toBeTruthy();
    expect(screen.queryByText('What those shares cost')).toBeNull();
  });

  it('names the day a change is from when closes were missed', async () => {
    answer = {
      data: detailOf({
        closes: [
          { day: '2026-12-09', price: { ...currency, units: '9950' } },
          // Dec 7 and 8 were not read.
          { day: '2026-12-04', price: { ...currency, units: '9900' } },
        ],
      }),
    };
    renderPage();
    await screen.findByRole('table', { name: 'Price history' });
    expect(rowsOf('Price history')).toEqual([
      ['Dec 10 latest price', '100.00', '+0.50%'],
      ['Dec 9 close', '99.50', '+0.51% since Dec 4'],
      ['Dec 4 close', '99.00', '—'],
    ]);
  });

  it('draws the closes kept as a line', async () => {
    answer = { data: detailOf() };
    renderPage();
    const chart = await screen.findByRole('group', {
      name: 'Closing price since Dec 8, 2026, last 99.50 on Dec 9',
    });
    expect(chart.querySelectorAll('circle.value-dot')).toHaveLength(2);
  });

  it('keeps the prices of a holding that was sold', async () => {
    answer = {
      data: detailOf({
        positions: [],
        lots: [],
        activity: [record('a', { type: 'sell', subtype: 'sell' })],
      }),
    };
    renderPage();
    await screen.findByText('You no longer hold this. Its history is below.');
    expect(rowsOf('Price history')).toEqual([
      ['Dec 9 close', '99.50', '+0.51%'],
      ['Dec 8 close', '99.00', '—'],
    ]);
    expect(
      screen.getByText(
        'You no longer hold it. These are the closes kept while you did.',
      ),
    ).toBeTruthy();
  });
});

// An invented market history: closes from 90.00 to 100.00 over the range,
// adjusted closes from 85.00, with the figures the server works out.
function marketHistory(query: MarketHistoryQuery): MarketHistory {
  const price = (units: string) => ({ ...currency, units });
  const bar = (day: string, close: string, adjClose: string) => ({
    day,
    open: null,
    high: null,
    low: null,
    close: price(close),
    adjClose: price(adjClose),
    volume: null,
  });
  const bars = [
    bar('2025-01-02', '9000', '8500'),
    bar('2025-06-02', '9500', '9200'),
    bar('2026-12-10', '10000', '10000'),
  ];
  return {
    instrument: {
      symbol: query.symbol,
      name: null,
      assetType: null,
      exchange: null,
      isActive: true,
    },
    range: query.range ?? null,
    from: bars[0].day,
    to: bars[2].day,
    interval: query.interval ?? 'daily',
    bars,
    through: '2026-12-10',
    historyStart: '2010-01-04',
    stale: false,
    storedOnly: false,
    missingDays: [],
    missingDayCount: 0,
    summary: {
      first: {
        day: bars[0].day,
        close: price('9000'),
        adjClose: price('8500'),
      },
      last: {
        day: bars[2].day,
        close: price('10000'),
        adjClose: price('10000'),
      },
      days: 400,
      priceReturnPct: 11.11,
      totalReturnPct: 17.65,
      annualizedReturnPct: 8.5,
      maxDrawdown: null,
      highestClose: { day: bars[2].day, close: price('10000') },
      lowestClose: { day: bars[0].day, close: price('9000') },
    },
  };
}

/**
 * Invented IEX prices: Wednesday Dec 9 and Thursday Dec 10, 2026, in 30- or
 * 5-minute bars, after a close of 98.50. The market is closed.
 */
function intradayFixture(query: MarketIntradayQuery): MarketIntraday {
  const price = (units: string) => ({ ...currency, units });
  const session = (day: string) => ({
    day,
    opensAt: `${day}T14:30:00.000Z`,
    closesAt: `${day}T21:00:00.000Z`,
  });
  const bar = (time: string, units: string) => ({
    time,
    open: null,
    high: null,
    low: null,
    close: price(units),
  });
  const thursday = [
    bar('2026-12-10T14:30:00.000Z', '9900'),
    bar('2026-12-10T17:00:00.000Z', '9950'),
    bar('2026-12-10T20:55:00.000Z', '10000'),
  ];
  const isDay = query.range === '1d';
  return {
    instrument: {
      symbol: query.symbol,
      name: null,
      assetType: 'etf',
      exchange: null,
      isActive: true,
    },
    range: query.range,
    intervalMinutes: isDay ? 5 : 30,
    sessions: isDay
      ? [session('2026-12-10')]
      : [session('2026-12-09'), session('2026-12-10')],
    bars: isDay
      ? thursday
      : [
          bar('2026-12-09T14:30:00.000Z', '9800'),
          bar('2026-12-09T20:30:00.000Z', '9850'),
          ...thursday,
        ],
    previousClose: isDay ? price('9850') : price('9700'),
    isOpen: false,
    fetchedAt: '2026-12-11T01:00:00.000Z',
    stale: false,
  };
}

describe('HoldingPage with market data', () => {
  it('draws the price over each range, with its change, and with dividends put back', async () => {
    market = query => ({ data: marketHistory(query) });
    answer = { data: detailOf() };
    renderPage();
    const change = async () =>
      (await screen.findByRole('group', { name: 'Change over the range' }))
        .textContent;
    expect(await change()).toBe(
      '+10.00 +11.11%Price change, Jan 2, 2025 to Dec 10, 2026',
    );
    expect(marketAsked).toContainEqual({
      symbol: 'HTMX',
      range: '1y',
      interval: 'daily',
    });
    for (const [name, range, interval] of [
      ['1M', '1m', 'daily'],
      ['6M', '6m', 'daily'],
      ['YTD', 'ytd', 'daily'],
      ['5Y', '5y', 'weekly'],
      ['Max', 'max', 'monthly'],
    ] as const) {
      await userEvent.click(
        within(screen.getByRole('region', { name: 'Price history' })).getByRole(
          'button',
          { name },
        ),
      );
      expect(marketAsked).toContainEqual({ symbol: 'HTMX', range, interval });
    }
    await userEvent.click(screen.getByRole('button', { name: 'Total return' }));
    expect(await change()).toBe(
      '+15.00 +17.65%With dividends put back, Jan 2, 2025 to Dec 10, 2026',
    );
    expect(screen.getByText('Market data, through Dec 10, 2026.')).toBeTruthy();
  });

  it('draws the closes the broker sent, and says how to get more, without a key', async () => {
    answer = { data: detailOf() };
    renderPage();
    const note = await screen.findByText(
      /Prices from market data need a Tiingo key/,
    );
    expect(note.textContent).toBe(
      'Prices from market data need a Tiingo key, saved in Settings, General, Market data. These are the closes kept. Open Settings',
    );
    expect(
      within(note).getByRole('link', { name: 'Open Settings' }),
    ).toHaveProperty(
      'href',
      expect.stringMatching(/\/settings\/general#market-data$/),
    );
    expect(
      screen.queryByRole('group', { name: 'Change over the range' }),
    ).toBeNull();
  });

  it('keeps a ticker stored as another kind of security out of the chart', async () => {
    market = query => {
      const history = marketHistory(query);
      return {
        data: {
          ...history,
          instrument: { ...history.instrument, assetType: 'mutual-fund' },
        },
      };
    };
    answer = { data: detailOf() };
    renderPage();
    expect(
      await screen.findByText(
        'Market data knows HTMX as another kind of security, so these are the closes kept.',
      ),
    ).toBeTruthy();
    expect(
      screen.queryByRole('group', { name: 'Change over the range' }),
    ).toBeNull();
  });

  it('draws an ETF over its latest session and five, from IEX prices', async () => {
    market = query => ({ data: marketHistory(query) });
    intraday = query => ({ data: intradayFixture(query) });
    answer = { data: detailOf() };
    renderPage();
    const region = await screen.findByRole('region', { name: 'Price history' });
    await within(region).findByRole('group', { name: 'Change over the range' });
    await userEvent.click(within(region).getByRole('button', { name: '1D' }));
    expect(
      (
        await within(region).findByRole('group', {
          name: 'Change over the range',
        })
      ).textContent,
    ).toBe('+1.50 +1.52%Since the close before Thu, Dec 10');
    expect(
      within(region).getByRole('group', {
        name: 'HTMX price during the session of Thu, Dec 10',
      }),
    ).toBeTruthy();
    expect(
      within(region).getByText(
        /The market is closed. This is the session of Thu, Dec 10. Each session is 9:30 AM to 4:00 PM New York time/,
      ),
    ).toBeTruthy();
    await userEvent.click(within(region).getByRole('button', { name: '5D' }));
    expect(
      await within(region).findByText(
        /Over five sessions, since the close before Wed, Dec 9/,
      ),
    ).toBeTruthy();
    expect(intradayAsked).toEqual([
      { symbol: 'HTMX', range: '1d' },
      { symbol: 'HTMX', range: '5d' },
    ]);
  });

  it('leaves the average cost out of 1D and 5D, so the scale is the prices', async () => {
    market = query => ({ data: marketHistory(query) });
    intraday = query => ({ data: intradayFixture(query) });
    answer = { data: detailOf() };
    renderPage();
    const region = await screen.findByRole('region', { name: 'Price history' });
    await within(region).findByRole('group', { name: 'Change over the range' });
    expect(within(region).getByText('Your average cost')).toBeTruthy();
    // The prices on the axis, as numbers.
    const axis = (chart: HTMLElement) =>
      [
        ...chart.querySelectorAll(
          '.recharts-yAxis-tick-labels .recharts-cartesian-axis-tick-value',
        ),
      ].map(tick => Number(tick.textContent?.replace(/[^0-9.]/g, '')));
    for (const [name, chart] of [
      ['1D', 'HTMX price during the session of Thu, Dec 10'],
      ['5D', 'HTMX price over 2 sessions, to Thu, Dec 10'],
    ] as const) {
      await userEvent.click(within(region).getByRole('button', { name }));
      const drawn = await within(region).findByRole('group', { name: chart });
      expect(within(region).queryByText('Your average cost')).toBeNull();
      // The average cost of 80.00 is under every price drawn (98.00 to
      // 100.00): the axis reaches no lower than near the lowest.
      expect(Math.min(...axis(drawn))).toBeGreaterThan(90);
    }
  });

  it("says when the key's plan has no prices during the day, and keeps the daily ranges", async () => {
    market = query => ({ data: marketHistory(query) });
    answer = { data: detailOf() };
    renderPage();
    const region = await screen.findByRole('region', { name: 'Price history' });
    await within(region).findByRole('group', { name: 'Change over the range' });
    await userEvent.click(within(region).getByRole('button', { name: '1D' }));
    expect(
      await within(region).findByText(
        'Prices during the day need a Tiingo plan that includes IEX intraday data. The daily ranges still work.',
      ),
    ).toBeTruthy();
    await userEvent.click(within(region).getByRole('button', { name: '1Y' }));
    expect(
      (
        await within(region).findByRole('group', {
          name: 'Change over the range',
        })
      ).textContent,
    ).toContain('Price change');
    expect(intradayAsked).toHaveLength(1);
  });

  it('has no 1D or 5D for a mutual fund, and says why', async () => {
    market = query => ({ data: marketHistory(query) });
    answer = {
      data: detailOf({
        positions: [
          position('taxable', { type: 'mutual fund' }),
          position('ira', { type: 'mutual fund' }),
        ],
      }),
    };
    renderPage();
    const region = await screen.findByRole('region', { name: 'Price history' });
    await within(region).findByRole('group', { name: 'Change over the range' });
    expect(within(region).queryByRole('button', { name: '1D' })).toBeNull();
    expect(within(region).queryByRole('button', { name: '5D' })).toBeNull();
    expect(
      within(region).getByText(
        /A mutual fund is priced once a day, after the close, so it has no 1D or 5D./,
      ),
    ).toBeTruthy();
    expect(intradayAsked).toEqual([]);
  });

  it('works the value back to where the trades start, when every account has them', async () => {
    market = query => ({ data: marketHistory(query) });
    const coverage = (accountId: string) => ({
      accountId,
      from: '2024-12-11',
      to: '2026-12-11',
      hasRefused: false,
    });
    answer = {
      data: detailOf({
        activityCoverage: [coverage('taxable'), coverage('ira')],
      }),
    };
    renderPage();
    const region = await screen.findByRole('region', {
      name: 'Value over time',
    });
    expect(
      await within(region).findByText(
        'From Jan 2, 2025, each day is the shares your trades show times the market close. Cost is drawn from the days it was read.',
      ),
    ).toBeTruthy();
    expect(marketAsked).toContainEqual({
      symbol: 'HTMX',
      from: '2024-12-11',
      interval: 'daily',
    });
  });

  it('says why the value starts at the first read when the trades were never read', async () => {
    market = query => ({ data: marketHistory(query) });
    answer = {
      data: detailOf({
        activityCoverage: [
          {
            accountId: 'taxable',
            from: '2024-12-11',
            to: '2026-12-11',
            hasRefused: false,
          },
        ],
      }),
    };
    renderPage();
    expect(
      await screen.findByText(
        'Before the first read, the value needs the trades, and none have been read for an account that holds it.',
      ),
    ).toBeTruthy();
  });
});

describe('lot figures', () => {
  it('has a total that leaves out, and counts, a lot with no cost', () => {
    const figures = lotFigures(
      [lot('a'), lot('a', { cost: null, unrealizedGain: null })],
      currency,
    );
    expect(figures.cost).toEqual({ value: 80000n, missing: 1 });
    expect(figures.value).toEqual({ value: 200000n, missing: 0 });
    // An average over shares whose cost is not known would be wrong.
    expect(figures.costEach).toBeNull();
  });

  it.each([
    ['2025-12-11', '2026-12-10', 11],
    ['2025-12-10', '2026-12-10', 12],
    ['2026-12-01', '2026-12-10', 0],
  ])('counts whole months from %s to %s', (from, to, months) => {
    expect(wholeMonths(from, to)).toBe(months);
  });
});
