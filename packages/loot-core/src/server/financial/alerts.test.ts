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
function alertsUrl(path = '') {
  return getServer()?.ALERTS_SERVER + path;
}

beforeEach(async () => {
  vi.resetAllMocks();
  await global.emptyDatabase()();
  await loadPrefs();
  await savePrefs({ cloudFileId: 'financial-budget' });
  vi.mocked(asyncStorage.getItem).mockResolvedValue('test-token');
});
afterEach(() => vi.restoreAllMocks());

describe('alert handlers', () => {
  it("reads the signed-in person's inbox from the server's /alerts", async () => {
    const inbox = { enabled: true, alerts: [], unread: 0 };
    const list = vi.spyOn(requests, 'getJSON').mockResolvedValue(inbox);
    expect(await app.handlers['alerts-get']()).toEqual({ data: inbox });
    expect(list).toHaveBeenCalledWith(alertsUrl(), headers);
    expect(alertsUrl()).toMatch(/\/alerts$/);
  });

  it('marks read and dismisses by id', async () => {
    const post = vi.spyOn(requests, 'post').mockResolvedValue({ updated: 2 });
    expect(await app.handlers['alerts-mark-read']({ ids: ['a', 'b'] })).toEqual(
      { data: { updated: 2 } },
    );
    expect(post).toHaveBeenLastCalledWith(
      alertsUrl('/read'),
      { ids: ['a', 'b'] },
      headers,
    );
    await app.handlers['alerts-dismiss']({ ids: ['a'] });
    expect(post).toHaveBeenLastCalledWith(
      alertsUrl('/dismiss'),
      { ids: ['a'] },
      headers,
    );
  });

  it('reads and changes the alert settings at /alerts/settings', async () => {
    const settings = {
      profile: {
        'transaction.large': {
          enabled: true,
          threshold: { code: 'USD', scale: 2, minor: '75000' },
        },
        'balance.low': { enabled: false, accounts: [] },
      },
      person: { timezone: null, summaryTime: '08:00' },
    };
    const read = vi.spyOn(requests, 'getJSON').mockResolvedValue(settings);
    expect(await app.handlers['alerts-settings-get']()).toEqual({
      data: settings,
    });
    expect(read).toHaveBeenCalledWith(alertsUrl('/settings'), headers);

    const change = {
      profile: {
        'transaction.large': {
          threshold: { code: 'USD', scale: 2, minor: '75000' },
        },
      },
    };
    const patch = vi.spyOn(requests, 'patch').mockResolvedValue(settings);
    expect(await app.handlers['alerts-settings-set'](change)).toEqual({
      data: settings,
    });
    expect(patch).toHaveBeenCalledWith(alertsUrl('/settings'), change, headers);
  });

  it('returns a refused setting as its reason', async () => {
    vi.spyOn(requests, 'patch').mockRejectedValue(
      new PostError('invalid-alert-threshold'),
    );
    expect(
      await app.handlers['alerts-settings-set']({
        person: { summaryTime: 'x' },
      }),
    ).toEqual({ error: 'invalid-alert-threshold' });
  });

  it("returns the server's reason instead of throwing", async () => {
    vi.spyOn(requests, 'post').mockRejectedValue(
      new PostError('alerts-disabled'),
    );
    expect(await app.handlers['alerts-dismiss']({ ids: ['a'] })).toEqual({
      error: 'alerts-disabled',
    });
  });

  it('asks nothing of the server when nobody is signed in', async () => {
    vi.mocked(asyncStorage.getItem).mockResolvedValue(undefined);
    const list = vi.spyOn(requests, 'getJSON');
    expect(await app.handlers['alerts-get']()).toEqual({
      error: 'unauthorized',
    });
    expect(list).not.toHaveBeenCalled();
  });
});
