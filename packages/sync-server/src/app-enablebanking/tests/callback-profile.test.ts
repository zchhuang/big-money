import request from 'supertest';

import { handlers } from '#app-enablebanking/app-enablebanking';
import { enableBankingService } from '#app-enablebanking/services/enablebanking-service';
import { currentProfileId } from '#profiles/request-scope';
import { profileOf, withConnectorSecretsKey } from '#profiles/secrets-testing';

withConnectorSecretsKey();
afterEach(() => vi.restoreAllMocks());

it('finishes a bank callback as the profile that started the authorization', async () => {
  vi.spyOn(enableBankingService, 'startAuth').mockResolvedValue({
    url: 'https://bank.example.test/auth',
    authorization_id: 'fixture-authorization',
  });
  const profiles: Array<string | undefined> = [];
  vi.spyOn(enableBankingService, 'createSession').mockImplementation(
    async () => {
      // Where the real call reads that profile's secrets.
      profiles.push(currentProfileId());
      return { session_id: 'fixture-session', accounts: [] };
    },
  );

  for (const token of ['valid-token-user', 'valid-token-admin']) {
    const started = await request(handlers)
      .post('/start-auth')
      .set('x-actual-token', token)
      .send({
        aspsp: { name: 'Fixture bank', country: 'FI' },
        redirectUrl: 'https://app.example.test/callback',
      })
      .expect(200);
    await request(handlers)
      .get('/auth_callback')
      .query({ code: 'fixture-code', state: started.body.data.state })
      .expect(200);
  }

  expect(profiles).toEqual([
    profileOf('genericUser'),
    profileOf('genericAdmin'),
  ]);
});
