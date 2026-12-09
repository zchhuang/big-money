import * as asyncStorage from '#platform/server/asyncStorage';
import { PostError } from '#server/errors';
import * as requests from '#server/post';
import { loadPrefs, savePrefs } from '#server/prefs';
import { getServer } from '#server/server-config';

import { app } from './app';

const headers = {
  'X-ACTUAL-TOKEN': 'test-token',
  'X-Actual-File-Id': 'financial-budget',
};
function plaidUrl(path: string) {
  return getServer()?.PLAID_SERVER + path;
}

beforeEach(async () => {
  vi.resetAllMocks();
  await global.emptyDatabase()();
  await loadPrefs();
  await savePrefs({ cloudFileId: 'financial-budget' });
  vi.mocked(asyncStorage.getItem).mockResolvedValue('test-token');
});
afterEach(() => vi.restoreAllMocks());

describe('bank connection handlers', () => {
  it('starts Hosted Link without handing the link token to the screen', async () => {
    const request = vi.spyOn(requests, 'post').mockResolvedValue({
      sessionId: 'session-1',
      linkToken: 'link-sandbox-secret',
      url: 'https://secure.plaid.com/link/fixture',
      expiration: '2026-12-09T12:00:00Z',
    });
    const result = await app.handlers['bank-connection-link']({});
    expect(result).toEqual({
      data: {
        sessionId: 'session-1',
        url: 'https://secure.plaid.com/link/fixture',
        expiration: '2026-12-09T12:00:00Z',
      },
    });
    expect(request).toHaveBeenCalledWith(plaidUrl('/link'), {}, headers);
  });

  it('opens update mode for the connection being repaired', async () => {
    const request = vi
      .spyOn(requests, 'post')
      .mockResolvedValue({ sessionId: 's', url: 'u' });
    await app.handlers['bank-connection-link']({ connectionId: 'item-1' });
    expect(request).toHaveBeenCalledWith(
      plaidUrl('/link'),
      { itemId: 'item-1' },
      headers,
    );
  });

  it('completes a session and reports a person who has not finished yet', async () => {
    const request = vi
      .spyOn(requests, 'post')
      .mockRejectedValueOnce(new PostError('plaid-link-pending'))
      .mockResolvedValueOnce({ itemId: 'item-1', ingestion: {} });
    const complete = app.handlers['bank-connection-link-complete'];
    expect(await complete({ sessionId: 'session/1' })).toEqual({
      error: 'plaid-link-pending',
    });
    expect(await complete({ sessionId: 'session/1' })).toEqual({
      data: { connectionId: 'item-1' },
    });
    expect(request).toHaveBeenLastCalledWith(
      plaidUrl('/sessions/session%2F1/complete'),
      {},
      headers,
    );
  });

  it('lists, refreshes and removes connections by their encoded id', async () => {
    const list = vi.spyOn(requests, 'getJSON').mockResolvedValue([]);
    const post = vi
      .spyOn(requests, 'post')
      .mockResolvedValue({ jobId: 'job-1', joined: false });
    const del = vi.spyOn(requests, 'del').mockResolvedValue(null);
    expect(await app.handlers['bank-connections-get']()).toEqual({ data: [] });
    expect(list).toHaveBeenCalledWith(plaidUrl('/connections'), headers);
    expect(
      await app.handlers['bank-connection-refresh']({ connectionId: 'a/b' }),
    ).toEqual({ data: { jobId: 'job-1', joined: false } });
    expect(post).toHaveBeenCalledWith(
      plaidUrl('/items/a%2Fb/refresh'),
      {},
      headers,
    );
    await app.handlers['bank-connection-remove']({ connectionId: 'a/b' });
    expect(del).toHaveBeenCalledWith(plaidUrl('/items/a%2Fb'), {}, headers);
  });

  it('does not call the server for a signed-out user', async () => {
    const list = vi.spyOn(requests, 'getJSON');
    vi.mocked(asyncStorage.getItem).mockResolvedValue(undefined);
    expect(await app.handlers['bank-connections-get']()).toEqual({
      error: 'unauthorized',
    });
    expect(list).not.toHaveBeenCalled();
  });
});
