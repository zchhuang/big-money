import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import * as asyncStorage from '#platform/server/asyncStorage';
import { fetch } from '#platform/server/fetch';
import { handlers, initApp } from '#server/main';
import { setServer } from '#server/server-config';

// Real storage in memory, the real request code, and a recorded network.
vi.mock('#platform/server/asyncStorage', () =>
  vi.importActual('../platform/server/asyncStorage/__mocks__/index'),
);
vi.unmock('#server/post');
vi.mock('#platform/server/fetch', () => ({ fetch: vi.fn() }));

const OLD_TOKEN = 'token-issued-by-the-old-server';
const documentDir = mkdtempSync(join(tmpdir(), 'big-money-init-app-'));

type SentRequest = { url: string; sent: string };

/** Everything that crossed the network: each URL and all it carried. */
function sentRequests(): SentRequest[] {
  return vi.mocked(fetch).mock.calls.map(([url, init]) => ({
    url: String(url),
    sent: JSON.stringify([url, init?.headers ?? {}, init?.body ?? '']),
  }));
}

/** The app's first request at start: is anyone signed in? */
async function startApp(accountServerURL: string) {
  await initApp(false, undefined, accountServerURL);
  return handlers['subscribe-get-user']();
}

describe('initApp', () => {
  beforeEach(async () => {
    vi.mocked(fetch).mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            status: 'ok',
            data: { validated: true, userId: 'owner', userName: 'owner' },
          }),
        ),
    );
    await asyncStorage.setItem('document-dir', documentDir);
    await asyncStorage.setItem('user-token', OLD_TOKEN);
    await asyncStorage.setItem('account-user-id', 'owner');
  });

  afterEach(async () => {
    vi.mocked(fetch).mockReset();
    await asyncStorage.multiRemove([
      'server-url',
      'user-token',
      'account-user-id',
    ]);
    setServer(null);
  });

  afterAll(() => {
    rmSync(documentDir, { recursive: true, force: true });
  });

  it('never sends the session of another server', async () => {
    await asyncStorage.setItem('server-url', 'https://old.example');

    const user = await startApp('https://new.example');

    expect(user).toBeNull();
    const sent = sentRequests();
    expect(sent.filter(r => r.sent.includes(OLD_TOKEN))).toEqual([]);
    expect(sent.filter(r => r.url.includes('old.example'))).toEqual([]);
    expect(await asyncStorage.getItem('user-token')).toBeUndefined();
    expect(await asyncStorage.getItem('server-url')).toBe(
      'https://new.example',
    );
  });

  it.each(['https://new.example/', 'HTTPS://New.Example:443'])(
    'keeps the session when the stored %s is the same server',
    async stored => {
      await asyncStorage.setItem('server-url', stored);

      const user = await startApp('https://new.example');

      // The session goes to its own server, and the recording sees it.
      expect(user).toMatchObject({ userId: 'owner' });
      expect(sentRequests()).toEqual([
        {
          url: 'https://new.example/account/validate',
          sent: expect.stringContaining(OLD_TOKEN),
        },
      ]);
    },
  );
});
