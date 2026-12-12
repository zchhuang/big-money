import type { SourceBatch } from '#financial/models';

import type { SourcePosition, SourceSecurity } from './models';

// An invented fixture brokerage for tests (W5.1): a taxable account and an
// IRA, a money market sweep, settled cash, one option, one position with no
// basis, one with no price, and fractional shares at sub-cent prices. Every
// name, figure and ID is made up. Each account's broker total is the sum of
// its holdings rounded one by one, so the fixture reconciles.
export const FIXTURE_SOURCE = {
  provider: 'fixture-broker',
  connectionId: 'fixture-1',
};
const usd = { code: 'USD', scale: 2 };
function dollars(minor: string) {
  return { ...usd, minor };
}
function price(units: string, scale: number) {
  return { code: 'USD', units, scale };
}

export const FIXTURE_SECURITIES: SourceSecurity[] = [
  {
    externalId: 'fx-index',
    name: 'Fixture Total Market Index',
    ticker: 'FXIDX',
    figi: null,
    type: 'mutual fund',
    subtype: null,
    isCashEquivalent: false,
    closePrice: price('10125', 2),
    closePriceAsOf: '2026-12-10',
  },
  {
    externalId: 'fx-bond',
    name: 'Fixture Bond ETF',
    ticker: 'FXBND',
    figi: null,
    type: 'etf',
    subtype: null,
    isCashEquivalent: false,
    closePrice: price('10002', 3),
    closePriceAsOf: '2026-12-10',
  },
  {
    externalId: 'fx-growth',
    name: 'Fixture Growth Co',
    ticker: 'FXGRO',
    figi: null,
    type: 'equity',
    subtype: 'common stock',
    isCashEquivalent: false,
    closePrice: price('4001', 2),
    closePriceAsOf: '2026-12-10',
  },
  {
    externalId: 'fx-call',
    name: 'FXGRO Jan 2027 45 Call',
    ticker: 'FXGRO270115C00045000',
    figi: null,
    type: 'derivative',
    subtype: 'option',
    isCashEquivalent: false,
    closePrice: price('125', 2),
    closePriceAsOf: '2026-12-10',
  },
  {
    externalId: 'fx-sweep',
    name: 'Fixture Money Market Sweep',
    ticker: 'FXMMF',
    figi: null,
    type: 'cash',
    subtype: 'money market',
    isCashEquivalent: true,
    closePrice: price('1', 0),
    closePriceAsOf: '2026-12-10',
  },
  {
    externalId: 'fx-usd',
    name: 'U S Dollar',
    ticker: 'USD',
    figi: null,
    type: 'cash',
    subtype: 'cash',
    isCashEquivalent: true,
    closePrice: price('1', 0),
    closePriceAsOf: null,
  },
  {
    externalId: 'fx-private',
    name: 'Fixture Private Placement',
    ticker: null,
    figi: null,
    type: 'other',
    subtype: null,
    isCashEquivalent: false,
    closePrice: null,
    closePriceAsOf: null,
  },
];

function position(
  securityExternalId: string,
  patch: Partial<SourcePosition>,
): SourcePosition {
  return {
    securityExternalId,
    side: 'long',
    quantity: { units: '1', scale: 0 },
    price: null,
    priceAsOf: '2026-12-10',
    value: null,
    costBasis: null,
    taxLots: [],
    ...patch,
  };
}

// Taxable: 3,275.77 in all.
//   FXIDX 12.5 × 101.25   = 1,265.625  → 1,265.63, basis 1,000.00
//   FXBND  2.5 × 10.002   =    25.005  →    25.01, basis unknown
//   FXGRO  0.5 × 40.01    =    20.005  →    20.01, basis 15.00
//   Call 100 (1 contract) × 1.25 = 125.00, basis 90.00
//   Sweep 1,500 × 1       = 1,500.00
//   Cash 340.12 × 1       =   340.12
// FXBND and FXGRO each round up half a cent: rounded one by one they add to
// 45.02, while rounding their exact sum (45.010) would give 45.01.
export const FIXTURE_TAXABLE: SourcePosition[] = [
  position('fx-index', {
    quantity: { units: '125', scale: 1 },
    price: price('10125', 2),
    value: dollars('126563'),
    costBasis: dollars('100000'),
  }),
  position('fx-bond', {
    quantity: { units: '25', scale: 1 },
    price: price('10002', 3),
    value: dollars('2501'),
    costBasis: null,
  }),
  position('fx-growth', {
    quantity: { units: '5', scale: 1 },
    price: price('4001', 2),
    value: dollars('2001'),
    costBasis: dollars('1500'),
  }),
  position('fx-call', {
    quantity: { units: '100', scale: 0 },
    price: price('125', 2),
    value: dollars('12500'),
    costBasis: dollars('9000'),
  }),
  position('fx-sweep', {
    quantity: { units: '1500', scale: 0 },
    price: price('1', 0),
    value: dollars('150000'),
    costBasis: dollars('150000'),
  }),
  position('fx-usd', {
    quantity: { units: '34012', scale: 2 },
    price: price('1', 0),
    priceAsOf: null,
    value: dollars('34012'),
    costBasis: null,
  }),
];
export const FIXTURE_TAXABLE_TOTAL = dollars('327577');

// IRA: 4,562.34 in all.
//   FXIDX 40 × 101.25 = 4,050.00, basis 3,600.00
//   Private placement, no price: the broker's value 500.00, basis 400.00
//   Cash 12.34
export const FIXTURE_IRA: SourcePosition[] = [
  position('fx-index', {
    quantity: { units: '40', scale: 0 },
    price: price('10125', 2),
    value: dollars('405000'),
    costBasis: dollars('360000'),
  }),
  position('fx-private', {
    quantity: { units: '100', scale: 0 },
    price: null,
    priceAsOf: null,
    value: dollars('50000'),
    costBasis: dollars('40000'),
  }),
  position('fx-usd', {
    quantity: { units: '1234', scale: 2 },
    price: price('1', 0),
    priceAsOf: null,
    value: dollars('1234'),
    costBasis: null,
  }),
];
export const FIXTURE_IRA_TOTAL = dollars('456234');

export const FIXTURE_OBSERVED_AT = '2026-12-11T12:00:00Z';

/** The fixture brokerage as one source batch. */
export function fixtureBrokerageBatch(
  patch: Partial<SourceBatch> = {},
): SourceBatch {
  const observedAt = patch.observedAt ?? FIXTURE_OBSERVED_AT;
  return {
    source: FIXTURE_SOURCE,
    version: 1,
    observedAt,
    accounts: [
      {
        externalId: 'fx-taxable',
        definition: {
          name: 'Fixture Brokerage Taxable',
          type: 'investment',
          currency: usd,
        },
        balance: { current: FIXTURE_TAXABLE_TOTAL, asOf: observedAt },
      },
      {
        externalId: 'fx-ira',
        definition: {
          name: 'Fixture Brokerage IRA',
          type: 'investment',
          currency: usd,
        },
        balance: { current: FIXTURE_IRA_TOTAL, asOf: observedAt },
      },
    ],
    transactions: [],
    coverage: { kind: 'partial', removed: [] },
    rejected: [],
    securities: FIXTURE_SECURITIES,
    holdings: [
      { sourceAccountId: 'fx-taxable', positions: FIXTURE_TAXABLE },
      { sourceAccountId: 'fx-ira', positions: FIXTURE_IRA },
    ],
    ...patch,
  };
}
