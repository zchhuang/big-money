import { describe, expect, it } from 'vitest';

import { isLikelyExpired, lastTradingDay, parseOrderDraft } from './models';

const draft = {
  accountId: 'demo-brokerage',
  symbol: 'lmng',
  assetType: 'stock',
  side: 'buy',
  size: { kind: 'shares', quantity: '10' },
  type: 'market',
  limitPrice: null,
  stopPrice: null,
  trail: null,
  timeInForce: 'day',
  goodTill: null,
  status: 'planned',
  placedAt: null,
  brokerOrderId: null,
  rationale: null,
  notes: null,
  watchlistItemId: null,
};

describe('an order as entered', () => {
  it('keeps shares, dollars and prices exactly', () => {
    const order = parseOrderDraft({
      ...draft,
      size: { kind: 'shares', quantity: '2.500' },
      type: 'stop-limit',
      stopPrice: '$1,234.5',
      limitPrice: '1230.1234',
      // Not a limit order's: dropped.
      trail: { kind: 'percent', percent: '5' },
      brokerOrderId: ' c12abcd ',
      rationale: '  Adding on the dip.  ',
      notes: '',
    });
    expect(order).toMatchObject({
      symbol: 'LMNG',
      size: { kind: 'shares', quantity: { units: '25', scale: 1 } },
      pricing: {
        type: 'stop-limit',
        stop: { code: 'USD', scale: 2, minor: '123450' },
        limit: { code: 'USD', scale: 4, minor: '12301234' },
      },
      brokerOrderId: 'C12ABCD',
      rationale: 'Adding on the dip.',
      notes: null,
    });
    expect(
      parseOrderDraft({ ...draft, size: { kind: 'amount', amount: '500' } })
        .size,
    ).toEqual({
      kind: 'amount',
      amount: { code: 'USD', scale: 2, minor: '50000' },
    });
    expect(
      parseOrderDraft({
        ...draft,
        type: 'trailing-stop',
        trail: { kind: 'percent', percent: '2.50' },
      }).pricing,
    ).toEqual({
      type: 'trailing-stop',
      trail: { kind: 'percent', percent: '2.5' },
    });
  });

  it('refuses what an order cannot be, with a reason', () => {
    const refusals: [object, string][] = [
      [{ symbol: 'no way' }, 'invalid-trade-order-symbol'],
      [{ side: 'short' }, 'invalid-trade-order-side'],
      [{ status: 'filled' }, 'invalid-trade-order-status'],
      [{ type: 'limit' }, 'invalid-trade-order-limit'],
      [{ type: 'limit', limitPrice: '0' }, 'invalid-trade-order-limit'],
      [{ type: 'stop', stopPrice: '1.23456' }, 'invalid-trade-order-stop'],
      [{ type: 'trailing-stop' }, 'invalid-trade-order-trail'],
      [
        { type: 'trailing-stop', trail: { kind: 'percent', percent: '100' } },
        'invalid-trade-order-trail',
      ],
      [{ size: { kind: 'shares', quantity: '0' } }, 'invalid-trade-order-size'],
      [
        { size: { kind: 'shares', quantity: '1.0000001' } },
        'invalid-trade-order-size',
      ],
      [
        { size: { kind: 'amount', amount: '1.001' } },
        'invalid-trade-order-size',
      ],
      [
        { timeInForce: 'good-till', goodTill: '2026-02-30' },
        'invalid-trade-order-good-till',
      ],
      [
        { placedAt: 'yesterday', status: 'placed' },
        'invalid-trade-order-placed-at',
      ],
      [{ brokerOrderId: 'has spaces' }, 'invalid-trade-order-broker-id'],
      [{ notes: 'x'.repeat(2001) }, 'invalid-trade-order-notes'],
      [{ accountId: '' }, 'invalid-trade-order-account'],
    ];
    for (const [change, reason] of refusals) {
      expect(() => parseOrderDraft({ ...draft, ...change })).toThrow(reason);
    }
  });

  it('forgets a placed time on a plan', () => {
    expect(
      parseOrderDraft({ ...draft, placedAt: '2026-12-21T15:00:00Z' }).placedAt,
    ).toBeNull();
  });
});

describe('a likely expired order', () => {
  const placed = (
    placedAt: string,
    timeInForce = { kind: 'day' as const },
  ) => ({
    status: 'placed' as const,
    placedAt,
    timeInForce,
  });

  it('is a day order still placed after its session closed', () => {
    // Thursday 10:00 in New York.
    const order = placed('2026-12-24T15:00:00.000Z');
    expect(lastTradingDay(order.timeInForce, order.placedAt)).toBe(
      '2026-12-24',
    );
    expect(isLikelyExpired(order, new Date('2026-12-24T20:59:00Z'))).toBe(
      false,
    );
    expect(isLikelyExpired(order, new Date('2026-12-24T21:00:00Z'))).toBe(true);
    // Filled, cancelled or still a plan: not for the reader to guess.
    for (const status of ['filled', 'cancelled', 'planned'] as const) {
      expect(
        isLikelyExpired({ ...order, status }, new Date('2026-12-29T00:00:00Z')),
      ).toBe(false);
    }
  });

  it('is good for the next session when placed after the close', () => {
    // Thursday 17:00 in New York; Friday is Christmas, then a weekend.
    const order = placed('2026-12-24T22:00:00.000Z');
    expect(lastTradingDay(order.timeInForce, order.placedAt)).toBe(
      '2026-12-28',
    );
    expect(isLikelyExpired(order, new Date('2026-12-28T20:00:00Z'))).toBe(
      false,
    );
    expect(isLikelyExpired(order, new Date('2026-12-28T21:00:00Z'))).toBe(true);
  });

  it('runs to its date when good till then, and never when good till cancelled', () => {
    const tillSunday = placed('2026-12-21T15:00:00.000Z', {
      kind: 'good-till',
      date: '2026-12-27',
    } as never);
    expect(isLikelyExpired(tillSunday, new Date('2026-12-24T20:00:00Z'))).toBe(
      false,
    );
    // Sunday's order ends with Thursday's session.
    expect(isLikelyExpired(tillSunday, new Date('2026-12-24T21:00:00Z'))).toBe(
      true,
    );
    const gtc = placed('2026-01-02T15:00:00.000Z', { kind: 'gtc' } as never);
    expect(isLikelyExpired(gtc, new Date('2026-12-24T21:00:00Z'))).toBe(false);
  });
});
