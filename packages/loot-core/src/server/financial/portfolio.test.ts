import * as asyncStorage from '#platform/server/asyncStorage';
import { PostError } from '#server/errors';
import * as requests from '#server/post';
import { loadPrefs, savePrefs } from '#server/prefs';
import { getServer } from '#server/server-config';

import { app } from './app';

const getOverview = app.handlers['portfolio-overview-get'];
const getAccount = app.handlers['portfolio-account-get'];
const getHolding = app.handlers['portfolio-holding-get'];
const loadFixture = app.handlers['portfolio-fixture-load'];
const headers = {
  'X-ACTUAL-TOKEN': 'test-token',
  'X-Actual-File-Id': 'financial-budget',
};

beforeEach(async () => {
  vi.resetAllMocks();
  await global.emptyDatabase()();
  await loadPrefs();
  await savePrefs({ cloudFileId: 'financial-budget' });
  vi.mocked(asyncStorage.getItem).mockResolvedValue('test-token');
});
afterEach(() => vi.restoreAllMocks());

describe('portfolio handlers', () => {
  it("asks the server for the overview, one account and one holding, with the user's session and this budget", async () => {
    const overview = { accounts: [], totals: [] };
    const request = vi.spyOn(requests, 'post').mockResolvedValue(overview);
    expect(await getOverview()).toEqual({ data: overview });
    expect(request).toHaveBeenLastCalledWith(
      getServer()?.FINANCIAL_SERVER + '/portfolio/overview',
      {},
      headers,
    );
    await getAccount({ id: 'account/1' });
    expect(request).toHaveBeenLastCalledWith(
      getServer()?.FINANCIAL_SERVER + '/portfolio/accounts/account%2F1',
      {},
      headers,
    );
    await getHolding({ id: 'holding/1' });
    expect(request).toHaveBeenLastCalledWith(
      getServer()?.FINANCIAL_SERVER + '/portfolio/holdings/holding%2F1',
      {},
      headers,
    );
  });

  it("returns the server's reason, and does not call it for a budget that is not synced", async () => {
    const request = vi
      .spyOn(requests, 'post')
      .mockRejectedValue(new PostError('financial-account-not-found'));
    expect(await getAccount({ id: 'account-1' })).toEqual({
      error: 'financial-account-not-found',
    });
    request.mockClear();
    await savePrefs({ cloudFileId: undefined });
    expect(await getOverview()).toEqual({ error: 'budget-not-synced' });
    expect(request).not.toHaveBeenCalled();
  });

  it("asks the server to load the fixture, and passes on a server's refusal", async () => {
    const request = vi.spyOn(requests, 'post').mockResolvedValue(null);
    expect(await loadFixture()).toEqual({ data: null });
    expect(request).toHaveBeenLastCalledWith(
      getServer()?.FINANCIAL_SERVER + '/dev/portfolio-fixture',
      {},
      headers,
    );
    // A deployed server has no such route.
    request.mockRejectedValue(new PostError('not-found'));
    expect(await loadFixture()).toEqual({ error: 'not-found' });
  });
});
