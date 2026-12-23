import * as asyncStorage from '#platform/server/asyncStorage';
import { PostError } from '#server/errors';
import * as requests from '#server/post';
import { getServer } from '#server/server-config';

import { app } from './app';

const headers = { 'X-ACTUAL-TOKEN': 'test-token' };
const url = (path: string) => `${getServer()?.BASE_SERVER}/market-data${path}`;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(asyncStorage.getItem).mockResolvedValue('test-token');
});
afterEach(() => vi.restoreAllMocks());

describe('market-data handlers', () => {
  it('call /market-data with the session only, no budget', async () => {
    const get = vi
      .spyOn(requests, 'getJSON')
      .mockResolvedValue({ hasTiingoKey: false, hasAlphaVantageKey: false });
    expect(await app.handlers['market-data-settings-get']()).toEqual({
      data: { hasTiingoKey: false, hasAlphaVantageKey: false },
    });
    expect(get).toHaveBeenCalledWith(url('/settings'), headers);

    const patch = vi
      .spyOn(requests, 'patch')
      .mockResolvedValue({ hasTiingoKey: true, hasAlphaVantageKey: false });
    await app.handlers['market-data-settings-set']({ tiingoKey: 'k' });
    expect(patch).toHaveBeenCalledWith(
      url('/settings'),
      { tiingoKey: 'k' },
      headers,
    );

    const post = vi.spyOn(requests, 'post').mockResolvedValue({});
    await app.handlers['market-data-search']({ query: 'index fund' });
    await app.handlers['market-data-quotes']({ symbols: ['FIXT'] });
    await app.handlers['market-data-history']({ symbol: 'FIXT', range: '1y' });
    const query = {
      symbol: 'FIXT',
      from: '2020-01-02',
      interval: 'monthly',
      refresh: false,
    } as const;
    await app.handlers['market-data-history'](query);
    await app.handlers['market-data-intraday']({ symbol: 'FIXT', range: '5d' });
    expect(post.mock.calls).toEqual([
      [url('/search'), { query: 'index fund' }, headers],
      [url('/quote'), { symbols: ['FIXT'] }, headers],
      [url('/history'), { symbol: 'FIXT', range: '1y' }, headers],
      [url('/history'), query, headers],
      [url('/intraday'), { symbol: 'FIXT', range: '5d' }, headers],
    ]);
  });

  it('give a refusal as its reason, and ask nothing when signed out', async () => {
    const post = vi
      .spyOn(requests, 'post')
      .mockRejectedValue(new PostError('market-data-rate-limited'));
    const quotes = app.handlers['market-data-quotes'];
    expect(await quotes({ symbols: ['FIXT'] })).toEqual({
      error: 'market-data-rate-limited',
    });
    vi.mocked(asyncStorage.getItem).mockResolvedValue(null as never);
    expect(await quotes({ symbols: ['FIXT'] })).toEqual({
      error: 'unauthorized',
    });
    expect(post).toHaveBeenCalledTimes(1);
  });
});
