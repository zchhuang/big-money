import dns from 'node:dns';

import { createPrivateNetworkDispatcher } from '#util/ssrf';

import { startFakeProvider } from './fake-provider';
import { postJson } from './transport';

// Where a name points is decided when connecting, whatever it pointed to when
// the owner saved it.
vi.mock('dns', async original => {
  const actual = await original<typeof dns>();
  return { ...actual, default: { ...actual, lookup: vi.fn() } };
});

function nameResolvesTo(...addresses: string[]) {
  vi.mocked(dns.lookup).mockImplementation(((
    _host: string,
    _options: unknown,
    done: (error: null, found: unknown) => void,
  ) => {
    done(
      null,
      addresses.map(address => ({ address, family: 4 })),
    );
  }) as unknown as typeof dns.lookup);
}

describe('a local server given by name', () => {
  it('is connected to only where every address is private', async () => {
    const server = await startFakeProvider();
    server.answerJson(200, { reached: true });
    const dispatcher = createPrivateNetworkDispatcher();
    const ask = () =>
      postJson(
        {
          url: `http://models.example:${server.port}/v1/chat/completions`,
          headers: {},
          body: {},
        },
        { timeoutMs: 5000, dispatcher },
      );
    try {
      nameResolvesTo('127.0.0.1', '8.8.8.8');
      expect(await ask()).toEqual({ kind: 'address-not-local' });
      expect(server.received).toEqual([]);

      nameResolvesTo('127.0.0.1');
      expect(await ask()).toEqual({
        kind: 'reply',
        status: 200,
        body: { reached: true },
      });
    } finally {
      await dispatcher.close();
      await server.stop();
    }
  });
});
