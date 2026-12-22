import type {
  MarketBar,
  PortfolioAccountSummary,
  PortfolioActivity,
  PortfolioActivityCoverage,
} from '@actual-app/core/types/models';

import type { PortfolioPosition } from './holdingRows';
import { reconstructValue, withMarketValue } from './marketValue';

// Every ticker, account and figure is invented.
const currency = { code: 'USD', scale: 2 };

function bar(day: string, close: string, adjClose = close): MarketBar {
  const price = (decimal: string) => {
    const [whole, fraction = ''] = decimal.split('.');
    return {
      code: 'USD',
      scale: fraction.length,
      units: String(BigInt(whole + fraction)),
    };
  };
  return {
    day,
    open: null,
    high: null,
    low: null,
    close: price(close),
    adjClose: price(adjClose),
    volume: null,
  };
}

function position(
  accountId: string,
  units: string,
  scale = 0,
  side: 'long' | 'short' = 'long',
) {
  return {
    accountId,
    side,
    quantity: { units, scale },
  } as PortfolioPosition;
}

function trade(
  accountId: string,
  date: string,
  units: string,
  patch: Partial<PortfolioActivity> = {},
): PortfolioActivity {
  return {
    id: `${accountId}-${date}`,
    accountId,
    date,
    type: units.startsWith('-') ? 'sell' : 'buy',
    subtype: null,
    holdingId: 'h',
    ticker: 'FIXT',
    name: 'Fixture Fund',
    isCash: false,
    quantity: { units, scale: 0 },
    price: null,
    amount: { ...currency, minor: '0' },
    ...patch,
  };
}

function covered(
  accountId: string,
  from = '2025-01-01',
  to = '2026-12-10',
  hasRefused = false,
): PortfolioActivityCoverage {
  return { accountId, from, to, hasRefused };
}

function account(accountId: string, observedAt = '2026-12-10T22:00:00Z') {
  return { accountId, observedAt } as PortfolioAccountSummary;
}

const bars = [
  bar('2024-12-31', '90.00'),
  bar('2025-01-02', '100.00'),
  bar('2025-01-03', '101.50'),
  bar('2025-06-02', '110.25'),
  bar('2026-12-10', '120.125'),
];

describe('reconstructValue', () => {
  it('works the shares back through the trades and values each day at its close', () => {
    const result = reconstructValue({
      // 15 shares now: 10 at one broker, 5 at another.
      positions: [position('a', '10'), position('b', '5')],
      activity: [
        // Bought 4 on Jan 3; sold 2 on Jun 2; bought 5 at b after Jun 2.
        trade('a', '2025-01-03', '4'),
        trade('a', '2025-06-02', '-2'),
        trade('b', '2026-01-15', '5'),
      ],
      coverage: [covered('a'), covered('b', '2025-01-02')],
      accounts: [account('a'), account('b')],
      bars,
      currency,
    });
    // Back from 15: before Jan 15, 2026 there were 10; before Jun 2, 12;
    // before Jan 3, 8. The latest start of activity is Jan 2, 2025.
    expect(result).toEqual({
      kind: 'reconstructed',
      from: '2025-01-02',
      isCutBySplit: false,
      points: [
        { date: '2025-01-02', value: 80000n }, // 8 × 100.00
        { date: '2025-01-03', value: 121800n }, // 12 × 101.50
        { date: '2025-06-02', value: 110250n }, // 10 × 110.25
        // 15 × 120.125 = 1,801.875, half away from zero.
        { date: '2026-12-10', value: 180188n },
      ],
    });
  });

  it('starts with the first day shares were held', () => {
    const result = reconstructValue({
      positions: [position('a', '10')],
      activity: [trade('a', '2025-01-03', '10')],
      coverage: [covered('a')],
      accounts: [account('a')],
      bars,
      currency,
    });
    expect(result).toMatchObject({
      from: '2025-01-03',
      points: [{ date: '2025-01-03', value: 101500n }, {}, {}],
    });
  });

  it('keeps fractional shares exact', () => {
    const result = reconstructValue({
      positions: [position('a', '12500', 3)],
      activity: [
        trade('a', '2025-06-01', '2500', {
          quantity: { units: '25', scale: 1 },
        }),
      ],
      coverage: [covered('a')],
      accounts: [account('a')],
      bars,
      currency,
    });
    expect(result.kind === 'reconstructed' && result.points).toEqual([
      { date: '2025-01-02', value: 100000n }, // 10.000 × 100.00
      { date: '2025-01-03', value: 101500n },
      { date: '2025-06-02', value: 137813n }, // 12.5 × 110.25 = 1,378.125
      { date: '2026-12-10', value: 150156n }, // 12.5 × 120.125 = 1,501.5625
    ]);
  });

  it.each([
    ['short', { positions: [position('a', '3', 0, 'short')] }],
    ['no-activity', { coverage: [] }],
    ['refused', { coverage: [covered('a', '2025-01-01', '2026-12-10', true)] }],
    // Holdings were read after the last activity read: a trade may be unseen.
    [
      'activity-behind',
      { coverage: [covered('a', '2025-01-01', '2026-12-01')] },
    ],
    // Selling 20 of 10 held means a record is missing.
    ['shares', { activity: [trade('a', '2025-06-02', '20')] }],
    ['no-prices', { bars: [bar('2024-12-31', '90.00')] }],
  ] as const)('keeps the reads when it cannot be sure: %s', (gap, patch) => {
    expect(
      reconstructValue({
        positions: [position('a', '10')],
        activity: [],
        coverage: [covered('a')],
        accounts: [account('a')],
        bars,
        currency,
        ...patch,
      }),
    ).toEqual({ kind: 'kept', gap });
  });

  it('starts after a split the closes show and no record explains', () => {
    const split = [
      bar('2025-01-02', '200.00', '100.00'),
      // 2-for-1: the close halves, the adjusted close does not.
      bar('2025-01-03', '101.00', '101.00'),
      bar('2025-01-06', '102.00', '102.00'),
    ];
    const input = {
      positions: [position('a', '10')],
      activity: [],
      coverage: [covered('a')],
      accounts: [account('a')],
      bars: split,
      currency,
    };
    expect(reconstructValue(input)).toMatchObject({
      from: '2025-01-03',
      isCutBySplit: true,
    });
    // With the split's own record, its shares are worked back too.
    expect(
      reconstructValue({
        ...input,
        activity: [
          trade('a', '2025-01-03', '5', {
            type: 'transfer',
            subtype: 'stock split',
          }),
        ],
      }),
    ).toMatchObject({
      from: '2025-01-02',
      isCutBySplit: false,
      points: [{ date: '2025-01-02', value: 100000n }, {}, {}],
    });
  });
});

describe('withMarketValue', () => {
  it('uses the market value back to the first day and the reads after the last close', () => {
    const usd = (minor: string) => ({ ...currency, minor });
    expect(
      withMarketValue(
        [
          { date: '2026-12-10', value: usd('180000'), cost: usd('150000') },
          { date: '2026-12-11', value: usd('181000'), cost: usd('150000') },
        ],
        {
          kind: 'reconstructed',
          from: '2026-12-09',
          isCutBySplit: false,
          points: [
            { date: '2026-12-09', value: 179000n },
            { date: '2026-12-10', value: 180188n },
          ],
        },
        currency,
      ),
    ).toEqual([
      { date: '2026-12-09', value: usd('179000'), cost: null },
      { date: '2026-12-10', value: usd('180188'), cost: usd('150000') },
      { date: '2026-12-11', value: usd('181000'), cost: usd('150000') },
    ]);
  });
});
