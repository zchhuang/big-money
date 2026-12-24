import type { TradeOrder } from '@actual-app/core/types/models';

import {
  draftOfFields,
  fieldsOfOrder,
  isoTimeOf,
  localTimeOf,
  newOrderFields,
} from './tradeOrderFields';

const order: TradeOrder = {
  id: 'o1',
  accountId: 'a1',
  symbol: 'LMNG',
  assetType: 'stock',
  side: 'sell',
  size: { kind: 'shares', quantity: { units: '25', scale: 1 } },
  pricing: {
    type: 'stop-limit',
    stop: { code: 'USD', scale: 2, minor: '4000' },
    limit: { code: 'USD', scale: 4, minor: '395050' },
  },
  timeInForce: { kind: 'good-till', date: '2026-12-31' },
  status: 'placed',
  placedAt: '2026-12-21T15:10:00.000Z',
  brokerOrderId: 'C12ABCD',
  rationale: 'Take the gain.',
  notes: null,
  watchlistItemId: null,
  fillActivityIds: [],
  createdAt: '2026-12-21T15:00:00.000Z',
  updatedAt: '2026-12-21T15:10:00.000Z',
  isLikelyExpired: false,
};

describe('the order form', () => {
  it('edits an order and gives back what was entered, exactly', () => {
    const fields = fieldsOfOrder(order);
    expect(fields).toMatchObject({
      quantity: '2.5',
      stopPrice: '40.00',
      limitPrice: '39.505',
      goodTill: '2026-12-31',
      status: 'placed',
    });
    expect(draftOfFields(fields)).toEqual({
      accountId: 'a1',
      symbol: 'LMNG',
      assetType: 'stock',
      side: 'sell',
      size: { kind: 'shares', quantity: '2.5' },
      type: 'stop-limit',
      limitPrice: '39.505',
      stopPrice: '40.00',
      trail: null,
      timeInForce: 'good-till',
      goodTill: '2026-12-31',
      status: 'placed',
      placedAt: '2026-12-21T15:10:00.000Z',
      brokerOrderId: 'C12ABCD',
      rationale: 'Take the gain.',
      notes: null,
      watchlistItemId: null,
    });
  });

  it('sends only the prices an order type takes, and no time for a plan', () => {
    const fields = {
      ...newOrderFields({
        accountId: 'a1',
        symbol: ' vti ',
        assetType: null,
        watchlistItemId: 'item-1',
      }),
      sizeKind: 'amount' as const,
      amount: '500',
      type: 'trailing-stop' as const,
      limitPrice: '10',
      trail: '5',
      placedAt: '2026-12-21T10:10',
    };
    expect(draftOfFields(fields)).toMatchObject({
      symbol: 'VTI',
      size: { kind: 'amount', amount: '500' },
      limitPrice: null,
      stopPrice: null,
      trail: { kind: 'percent', percent: '5' },
      status: 'planned',
      placedAt: null,
      watchlistItemId: 'item-1',
    });
  });

  it('reads a local time back as the same moment', () => {
    expect(isoTimeOf(localTimeOf(order.placedAt ?? ''))).toBe(
      '2026-12-21T15:10:00.000Z',
    );
    expect(isoTimeOf('')).toBeNull();
  });
});
