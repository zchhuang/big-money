import * as asyncStorage from '#platform/server/asyncStorage';
import { PostError } from '#server/errors';
import * as requests from '#server/post';
import { getServer } from '#server/server-config';
import type { TradeOrderDraft } from '#types/models';

import { app } from './app';

const headers = { 'X-ACTUAL-TOKEN': 'test-token' };
const url = (path: string) => `${getServer()?.BASE_SERVER}/trade-orders${path}`;

const order: TradeOrderDraft = {
  accountId: 'a1',
  symbol: 'FIXT',
  assetType: 'etf',
  side: 'buy',
  size: { kind: 'shares', quantity: '1.5' },
  type: 'limit',
  limitPrice: '10.50',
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

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(asyncStorage.getItem).mockResolvedValue('test-token');
});
afterEach(() => vi.restoreAllMocks());

describe('trade order handlers', () => {
  it('call /trade-orders with the session only, no budget', async () => {
    const post = vi.spyOn(requests, 'post').mockResolvedValue({ id: 'o1' });
    await app.handlers['trade-orders-get']();
    await app.handlers['trade-order-save']({ order });
    await app.handlers['trade-order-save']({ id: 'o1', order });
    await app.handlers['trade-order-remove']({ id: 'o1' });
    expect(post.mock.calls).toEqual([
      [url('/list'), {}, headers],
      [url('/save'), { id: null, order }, headers],
      [url('/save'), { id: 'o1', order }, headers],
      [url('/remove'), { id: 'o1' }, headers],
    ]);
  });

  it('give a refusal as its reason, and ask nothing when signed out', async () => {
    const post = vi
      .spyOn(requests, 'post')
      .mockRejectedValue(new PostError('trade-orders-not-configured'));
    const list = app.handlers['trade-orders-get'];
    expect(await list()).toEqual({ error: 'trade-orders-not-configured' });
    vi.mocked(asyncStorage.getItem).mockResolvedValue(null as never);
    expect(await list()).toEqual({ error: 'unauthorized' });
    expect(post).toHaveBeenCalledTimes(1);
  });
});
