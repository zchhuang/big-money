import { describe, expect, it } from 'vitest';

import { withDerivedBasis } from './derived-basis';
import type {
  Activity,
  ActivityCoverage,
  HoldingSnapshot,
  Position,
  Security,
} from './models';
import { valueSnapshot } from './valuation';

// Cost from trades, first in first out (FINANCIAL_DATA.md, Cost from
// trades). Every figure below is worked out by hand in its comment.
const usd = { code: 'USD', scale: 2 };
const source = { provider: 'fixture', connectionId: 'one' };
const HELD_AT = '2026-12-10T22:00:00Z';

function security(id: string, type = 'etf'): Security {
  return {
    id,
    name: id,
    ticker: id.toUpperCase(),
    figi: null,
    type,
    subtype: null,
    isCashEquivalent: false,
    closePrice: null,
    closePriceAsOf: null,
  };
}
const securities = new Map(
  [security('fund'), security('call', 'derivative')].map(entry => [
    entry.id,
    entry,
  ]),
);
const holdingIds = new Map([
  ['fund', 'fund'],
  ['call', 'call'],
]);

const dollars = (minor: string) => ({ ...usd, minor });
const price = (units: string, scale = 2) => ({ code: 'USD', units, scale });
const shares = (units: string, scale = 0) => ({ units, scale });

let next = 0;
function record(patch: Partial<Activity>): Activity {
  next++;
  return {
    id: `record-${next}`,
    accountId: 'account',
    securityId: 'fund',
    date: '2026-01-05',
    type: 'buy',
    subtype: 'buy',
    quantity: shares('0'),
    price: null,
    amount: dollars('0'),
    fees: null,
    description: '',
    version: 1,
    source,
    missing: null,
    ...patch,
  };
}
function buy(date: string, quantity: string, cents: string, fees?: string) {
  return record({
    date,
    quantity: shares(quantity),
    price: price(cents),
    amount: dollars(String(-Number(quantity) * Number(cents))),
    fees: fees === undefined ? null : dollars(fees),
  });
}
function sell(date: string, quantity: string, cents: string) {
  return record({
    date,
    type: 'sell',
    subtype: 'sell',
    quantity: shares(`-${quantity}`),
    price: price(cents),
    amount: dollars(String(Number(quantity) * Number(cents))),
  });
}
function position(patch: Partial<Position> = {}): Position {
  return {
    securityId: 'fund',
    side: 'long',
    quantity: shares('10'),
    price: price('5000'),
    priceAsOf: '2026-12-10',
    value: null,
    costBasis: null,
    taxLots: [],
    ...patch,
  };
}
function coverage(patch: Partial<ActivityCoverage> = {}): ActivityCoverage {
  return {
    source,
    from: '2025-12-11',
    to: '2026-12-10',
    readAt: '2026-12-10T23:00:00Z',
    refusedOn: [],
    ...patch,
  };
}
function snapshot(positions: Position[]): HoldingSnapshot {
  return {
    id: 'snapshot',
    accountId: 'account',
    source,
    version: 1,
    observedAt: HELD_AT,
    confirmedVersion: 1,
    confirmedAt: HELD_AT,
    positions,
  };
}
function based(
  held: Position,
  activity: Activity[],
  covered: ActivityCoverage[] = [coverage()],
) {
  const [result] = withDerivedBasis(snapshot([held]), {
    activity,
    coverage: covered,
    securities,
    holdingIds,
    currency: usd,
  });
  return result;
}

describe('cost from trades', () => {
  it('replays two buys and a partial sale first in first out, with fees', () => {
    // Bought 8 at 40.00 with a 4.95 fee (324.95), then 6 at 45.00 with a
    // 4.95 fee (274.95). Sold 4: they come from the first lot, and take
    // half its cost, 162.475 rounded to 162.48; the 4 left keep the rest,
    // 162.47. 162.47 + 274.95 = 437.42 for the 10 shares held.
    const result = based(position(), [
      buy('2026-01-05', '8', '4000', '495'),
      buy('2026-03-02', '6', '4500', '495'),
      sell('2026-06-01', '4', '5200'),
    ]);
    expect(result.costBasis).toEqual(dollars('43742'));
    expect(result.derived).toMatchObject({
      source: 'derived',
      since: '2026-01-05',
      lots: [
        {
          purchasedOn: '2026-01-05',
          quantity: shares('4'),
          cost: dollars('16247'),
        },
        {
          purchasedOn: '2026-03-02',
          quantity: shares('6'),
          cost: dollars('27495'),
        },
      ],
    });

    // The gain uses it: 10 × 50.00 = 500.00, less 437.42.
    const valued = valueSnapshot([result], securities, usd);
    expect(valued.holdings[0]).toMatchObject({
      costBasis: dollars('43742'),
      unrealizedGain: dollars('6258'),
      basis: { source: 'derived', since: '2026-01-05' },
    });
    expect(valued).toMatchObject({ knownBasis: 1, derivedBasis: 1 });
  });

  it('adds reinvested dividends to the cost, and not the cash dividend', () => {
    // 10 bought at 20.00 (200.00); a 3.00 dividend paid, then reinvested
    // as 0.125 shares at 24.00 (3.00). 10.125 shares cost 203.00.
    const result = based(position({ quantity: shares('10125', 3) }), [
      buy('2026-02-02', '10', '2000'),
      record({
        date: '2026-03-20',
        type: 'cash',
        subtype: 'dividend',
        amount: dollars('300'),
      }),
      record({
        date: '2026-03-20',
        subtype: 'dividend reinvestment',
        quantity: shares('125', 3),
        price: price('2400'),
        amount: dollars('-300'),
      }),
    ]);
    expect(result.costBasis).toEqual(dollars('20300'));
    expect(result.derived?.source).toBe('derived');
  });

  it('keeps the shares bought before the trades read unknown, never free', () => {
    // 10 held; the trades read show 4 bought at 30.00. The other 6 were
    // held before 2025-12-11: 120.00 for 4 of the 10 shares.
    const result = based(position(), [buy('2026-04-01', '4', '3000')]);
    expect(result.costBasis).toBeNull();
    expect(result.derived).toMatchObject({
      source: 'partial',
      cost: dollars('12000'),
      quantity: shares('4'),
      gap: { reason: 'before-history', historyFrom: '2025-12-11' },
    });
    const valued = valueSnapshot([result], securities, usd);
    expect(valued.holdings[0]).toMatchObject({
      costBasis: null,
      unrealizedGain: null,
      basis: { source: 'partial', cost: dollars('12000') },
    });
    expect(valued).toMatchObject({
      knownBasis: 0,
      unknownBasis: 1,
      partialBasis: 1,
      unrealizedGain: null,
    });
  });

  it('sells the shares held before the trades read first', () => {
    // 6 held from before, 4 bought at 30.00, 6 sold: the old 6 leave
    // first, so the 4 left cost 120.00, all of them known.
    const result = based(position({ quantity: shares('4') }), [
      buy('2026-04-01', '4', '3000'),
      sell('2026-05-01', '6', '3500'),
    ]);
    expect(result.costBasis).toEqual(dollars('12000'));
    expect(result.derived?.source).toBe('derived');
  });

  it('is unknown when no share was bought within the trades read', () => {
    const result = based(position(), []);
    expect(result.costBasis).toBeNull();
    expect(result.derived).toEqual({
      source: 'unknown',
      gap: { reason: 'before-history', historyFrom: '2025-12-11' },
    });
  });

  it('is unknown when the trades explain more shares than are held', () => {
    const result = based(position({ quantity: shares('3') }), [
      buy('2026-04-01', '4', '3000'),
    ]);
    expect(result.derived).toEqual({
      source: 'unknown',
      gap: { reason: 'shares' },
    });
    expect(result.costBasis).toBeNull();
  });

  it('is unknown when the trades were not read up to the holdings', () => {
    const trades = [buy('2026-04-01', '10', '3000')];
    expect(
      based(position(), trades, [coverage({ to: '2026-12-01' })]).derived,
    ).toEqual({ source: 'unknown', gap: { reason: 'activity' } });
    expect(
      based(position(), trades, [coverage({ refusedOn: ['2026-05-01'] })])
        .derived,
    ).toEqual({ source: 'unknown', gap: { reason: 'activity' } });
    expect(based(position(), trades, []).derived).toEqual({
      source: 'unknown',
      gap: { reason: 'no-history' },
    });
  });

  it('keeps the broker cost, from the position or its lots', () => {
    const trades = [buy('2026-04-01', '10', '3000')];
    const reported = based(position({ costBasis: dollars('99999') }), trades);
    expect(reported.costBasis).toEqual(dollars('99999'));
    expect(reported.derived).toBeUndefined();
    expect(
      valueSnapshot([reported], securities, usd).holdings[0].basis,
    ).toEqual({ source: 'broker' });

    const lots = based(
      position({
        taxLots: [
          {
            quantity: shares('10'),
            costBasis: dollars('25000'),
            purchasedOn: '2024-01-02',
          },
        ],
      }),
      trades,
    );
    expect(lots.costBasis).toEqual(dollars('25000'));
    expect(lots.derived).toBeUndefined();
  });

  it('keeps dates and total cost through a 2-for-1 split', () => {
    // 5 at 40.00 (200.00) and 5 at 60.00 (300.00), then a split adds 10.
    const result = based(position({ quantity: shares('20') }), [
      buy('2026-01-05', '5', '4000'),
      buy('2026-02-05', '5', '6000'),
      record({
        date: '2026-06-01',
        type: 'transfer',
        subtype: 'split',
        quantity: shares('10'),
      }),
    ]);
    expect(result.costBasis).toEqual(dollars('50000'));
    expect(result.derived).toMatchObject({
      lots: [
        {
          purchasedOn: '2026-01-05',
          quantity: shares('10'),
          cost: dollars('20000'),
        },
        {
          purchasedOn: '2026-02-05',
          quantity: shares('10'),
          cost: dollars('30000'),
        },
      ],
    });
  });

  it('leaves shares moved in without a cost unknown', () => {
    const result = based(position(), [
      buy('2026-01-05', '4', '3000'),
      record({
        date: '2026-02-01',
        type: 'transfer',
        subtype: 'transfer',
        quantity: shares('6'),
        price: price('3100'),
      }),
    ]);
    expect(result.derived).toMatchObject({
      source: 'partial',
      cost: dollars('12000'),
      quantity: shares('4'),
      gap: { reason: 'transfer-in', on: '2026-02-01' },
    });
  });

  it('does not work out a short, an option or a spin-off', () => {
    expect(based(position({ side: 'short' }), []).derived).toEqual({
      source: 'unknown',
      gap: { reason: 'short' },
    });
    expect(
      based(position({ securityId: 'call' }), [buy('2026-01-05', '10', '300')])
        .derived,
    ).toEqual({ source: 'unknown', gap: { reason: 'option' } });
    expect(
      based(position({ quantity: shares('12') }), [
        buy('2026-01-05', '10', '3000'),
        record({
          date: '2026-03-01',
          type: 'transfer',
          subtype: 'spin off',
          quantity: shares('2'),
        }),
      ]).derived,
    ).toEqual({
      source: 'unknown',
      gap: { reason: 'corporate-action', on: '2026-03-01' },
    });
  });

  it('counts a buy without a price at the cash it took', () => {
    const result = based(position(), [
      record({
        date: '2026-01-05',
        quantity: shares('10'),
        amount: dollars('-31234'),
      }),
    ]);
    expect(result.costBasis).toEqual(dollars('31234'));
  });
});
