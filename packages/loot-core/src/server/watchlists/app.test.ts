import * as asyncStorage from '#platform/server/asyncStorage';
import { PostError } from '#server/errors';
import * as requests from '#server/post';
import { getServer } from '#server/server-config';

import { app } from './app';

const headers = { 'X-ACTUAL-TOKEN': 'test-token' };
const url = (path: string) => `${getServer()?.BASE_SERVER}/watchlists${path}`;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(asyncStorage.getItem).mockResolvedValue('test-token');
});
afterEach(() => vi.restoreAllMocks());

describe('watchlist handlers', () => {
  it('call /watchlists with the session only, no budget', async () => {
    const post = vi.spyOn(requests, 'post').mockResolvedValue({ id: 'w1' });
    await app.handlers['watchlists-get']();
    await app.handlers['watchlist-save']({ name: 'Ideas' });
    await app.handlers['watchlist-save']({ id: 'w1', name: 'Later' });
    await app.handlers['watchlist-remove']({ id: 'w1' });
    await app.handlers['watchlist-item-add']({
      watchlistId: 'w1',
      symbol: 'FIXT',
      assetType: 'etf',
    });
    const change = {
      note: 'A note',
      target: { direction: 'below', price: '10.50' },
    } as const;
    await app.handlers['watchlist-item-change']({ id: 'i1', change });
    await app.handlers['watchlist-item-remove']({ id: 'i1' });
    expect(post.mock.calls).toEqual([
      [url('/list'), {}, headers],
      [url('/save'), { id: null, name: 'Ideas' }, headers],
      [url('/save'), { id: 'w1', name: 'Later' }, headers],
      [url('/remove'), { id: 'w1' }, headers],
      [
        url('/items/add'),
        { watchlistId: 'w1', symbol: 'FIXT', assetType: 'etf' },
        headers,
      ],
      [url('/items/change'), { id: 'i1', change }, headers],
      [url('/items/remove'), { id: 'i1' }, headers],
    ]);
  });

  it('give a refusal as its reason, and ask nothing when signed out', async () => {
    const post = vi
      .spyOn(requests, 'post')
      .mockRejectedValue(new PostError('watchlists-not-configured'));
    const list = app.handlers['watchlists-get'];
    expect(await list()).toEqual({ error: 'watchlists-not-configured' });
    vi.mocked(asyncStorage.getItem).mockResolvedValue(null as never);
    expect(await list()).toEqual({ error: 'unauthorized' });
    expect(post).toHaveBeenCalledTimes(1);
  });
});
