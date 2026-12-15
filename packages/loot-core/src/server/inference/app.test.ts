import * as asyncStorage from '#platform/server/asyncStorage';
import { PostError } from '#server/errors';
import * as requests from '#server/post';
import { getServer } from '#server/server-config';

import { app } from './app';

const headers = { 'X-ACTUAL-TOKEN': 'test-token' };
const url = (path: string) => `${getServer()?.BASE_SERVER}/inference${path}`;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(asyncStorage.getItem).mockResolvedValue('test-token');
});
afterEach(() => vi.restoreAllMocks());

describe('AI handlers', () => {
  it('read, change and test at /inference, with the session only', async () => {
    const settings = { enabled: false };
    const get = vi.spyOn(requests, 'getJSON').mockResolvedValue(settings);
    expect(await app.handlers['inference-settings-get']()).toEqual({
      data: settings,
    });
    expect(get).toHaveBeenCalledWith(url('/settings'), headers);

    const patch = vi
      .spyOn(requests, 'patch')
      .mockResolvedValue({ enabled: true });
    expect(
      await app.handlers['inference-settings-set']({ enabled: true }),
    ).toEqual({ data: { enabled: true } });
    expect(patch).toHaveBeenCalledWith(
      url('/settings'),
      { enabled: true },
      headers,
    );

    const result = { status: 'none', reason: 'off', problem: null };
    const post = vi.spyOn(requests, 'post').mockResolvedValue(result);
    expect(await app.handlers['inference-test']()).toEqual({ data: result });
    expect(post).toHaveBeenCalledWith(url('/test'), {}, headers);
  });

  it('give a refusal as its reason, and ask nothing when signed out', async () => {
    const patch = vi
      .spyOn(requests, 'patch')
      .mockRejectedValue(new PostError('invalid-gemini-key'));
    const save = app.handlers['inference-settings-set'];
    expect(await save({ geminiKey: 'bad' })).toEqual({
      error: 'invalid-gemini-key',
    });
    vi.mocked(asyncStorage.getItem).mockResolvedValue(null as never);
    expect(await save({ enabled: true })).toEqual({ error: 'unauthorized' });
    expect(patch).toHaveBeenCalledTimes(1);
  });
});
