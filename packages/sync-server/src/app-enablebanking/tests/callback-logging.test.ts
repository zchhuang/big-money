import { format } from 'node:util';

import createDebug from 'debug';
import request from 'supertest';

import { handlers } from '#app-enablebanking/app-enablebanking';
import { enableBankingService } from '#app-enablebanking/services/enablebanking-service';
import { withConnectorSecretsKey } from '#profiles/secrets-testing';

withConnectorSecretsKey();

// The bank callback finishes only an authorization a profile started.
async function startedState() {
  vi.spyOn(enableBankingService, 'startAuth').mockResolvedValueOnce({
    url: 'https://bank.example.test/auth',
    authorization_id: 'fixture-authorization',
  });
  const res = await request(handlers)
    .post('/start-auth')
    .set('x-actual-token', 'valid-token-user')
    .send({
      aspsp: { name: 'Fixture bank', country: 'FI' },
      redirectUrl: 'https://app.example.test/callback',
    })
    .expect(200);
  return res.body.data.state as string;
}

it.each(['', 'actual:*', 'actual-sensitive:enable-banking'])(
  'keeps callback credentials and provider details behind the sensitive namespace (%s)',
  async namespaces => {
    const previous = createDebug.disable();
    createDebug.enable(namespaces);
    const log = vi
      .spyOn(createDebug, 'log')
      .mockImplementation(() => undefined);
    const provider = vi.spyOn(enableBankingService, 'createSession');
    const secret = 'private-callback-credential';
    try {
      provider.mockResolvedValueOnce({
        session_id: secret,
        accounts: [],
      });
      await request(handlers)
        .get('/auth_callback')
        .query({ code: secret, state: await startedState() })
        .expect(200);
      provider.mockRejectedValueOnce(new Error(secret));
      await request(handlers)
        .get('/auth_callback')
        .query({ code: secret, state: await startedState() })
        .expect(500);
      const output = log.mock.calls.map(args => format(...args)).join('\n');
      expect(output.includes(secret)).toBe(
        namespaces === 'actual-sensitive:enable-banking',
      );
      if (namespaces === 'actual-sensitive:enable-banking') {
        expect(output).toContain('Error:');
        expect(output).toContain('callback-logging.test.ts:');
      }
    } finally {
      provider.mockRestore();
      log.mockRestore();
      createDebug.enable(previous);
    }
  },
);
