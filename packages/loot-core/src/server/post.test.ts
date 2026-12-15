import { onTestFinished } from 'vitest';

import { fetch } from '#platform/server/fetch';
import { logger } from '#platform/server/log';

import { PostError } from './errors';
import { del, patch, post, postBinary } from './post';

vi.unmock('#server/post');
vi.mock('#platform/server/fetch', () => ({
  fetch: vi.fn(),
}));

const mockedFetch = vi.mocked(fetch);

async function captureError(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
    return null;
  } catch (err) {
    return err;
  }
}

describe('postBinary', () => {
  beforeEach(() => {
    mockedFetch.mockReset();
  });

  it('does not set Content-Length manually and lets fetch derive it', async () => {
    mockedFetch.mockResolvedValue(
      new Response(new Uint8Array([1, 2, 3]), { status: 200 }),
    );

    await postBinary('https://test.env/sync/sync', new Uint8Array([9, 9, 9]), {
      'X-ACTUAL-TOKEN': 'token',
    });

    expect(mockedFetch).toHaveBeenCalledTimes(1);
    const options = mockedFetch.mock.calls[0][1];
    expect(options?.headers).not.toHaveProperty('Content-Length');
    expect(options?.headers).toMatchObject({
      'Content-Type': 'application/actual-sync',
      'X-ACTUAL-TOKEN': 'token',
    });
  });

  it('preserves the underlying fetch error as cause on network failure', async () => {
    const underlying = new TypeError('fetch failed');
    mockedFetch.mockRejectedValue(underlying);

    const error = await captureError(
      postBinary('https://test.env/sync/sync', new Uint8Array([1]), {}),
    );

    expect(error).toBeInstanceOf(PostError);
    expect((error as PostError).reason).toBe('network-failure');
    expect((error as PostError).cause).toBe(underlying);
  });

  it('treats a missing server session as an expired token', async () => {
    mockedFetch.mockResolvedValue(
      new Response(
        JSON.stringify({
          status: 'error',
          reason: 'unauthorized',
          details: 'token-not-found',
        }),
        {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        },
      ),
    );

    const error = await captureError(
      postBinary('https://test.env/sync/sync', new Uint8Array([1]), {}),
    );

    expect(error).toBeInstanceOf(PostError);
    expect((error as PostError).reason).toBe('token-expired');
  });
});

describe('post', () => {
  beforeEach(() => {
    mockedFetch.mockReset();
  });

  it('preserves the underlying fetch error as cause on network failure', async () => {
    const underlying = new TypeError('fetch failed');
    mockedFetch.mockRejectedValue(underlying);

    const error = await captureError(
      post('https://test.env/sync/sync', { foo: 'bar' }),
    );

    expect(error).toBeInstanceOf(PostError);
    expect((error as PostError).reason).toBe('network-failure');
    expect((error as PostError).cause).toBe(underlying);
  });
});

describe('del', () => {
  beforeEach(() => {
    mockedFetch.mockReset();
  });

  it('preserves the underlying fetch error as cause on network failure', async () => {
    const underlying = new TypeError('fetch failed');
    mockedFetch.mockRejectedValue(underlying);

    const error = await captureError(
      del('https://test.env/sync/sync', { foo: 'bar' }),
    );

    expect(error).toBeInstanceOf(PostError);
    expect((error as PostError).reason).toBe('network-failure');
    expect((error as PostError).cause).toBe(underlying);
  });
});

describe('patch', () => {
  beforeEach(() => {
    mockedFetch.mockReset();
  });

  it('preserves the underlying fetch error as cause on network failure', async () => {
    const underlying = new TypeError('fetch failed');
    mockedFetch.mockRejectedValue(underlying);

    const error = await captureError(
      patch('https://test.env/sync/sync', { foo: 'bar' }),
    );

    expect(error).toBeInstanceOf(PostError);
    expect((error as PostError).reason).toBe('network-failure');
    expect((error as PostError).cause).toBe(underlying);
  });
});

describe('a 200 reply that is not ok', () => {
  it.each([
    ['post', post],
    ['patch', patch],
    ['del', del],
  ])('%s logs the reason and never the body', async (_name, call) => {
    const secret = 'fixture-api-key-0001';
    const log = vi.spyOn(logger, 'log').mockImplementation(() => undefined);
    onTestFinished(() => log.mockRestore());
    mockedFetch.mockResolvedValue(
      new Response(
        JSON.stringify({
          status: 'error',
          reason: 'fixture-reason',
          echoed: secret,
        }),
        { status: 200 },
      ),
    );

    const error = await captureError(
      call('https://test.env/inference/settings', { geminiKey: secret }),
    );

    expect((error as PostError).reason).toBe('fixture-reason');
    const logged = JSON.stringify(log.mock.calls);
    expect(logged).toContain('fixture-reason');
    expect(logged).not.toContain(secret);
  });
});
