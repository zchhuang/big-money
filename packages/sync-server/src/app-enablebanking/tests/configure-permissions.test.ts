import request from 'supertest';

import { handlers } from '#app-enablebanking/app-enablebanking';
import { enableBankingService } from '#app-enablebanking/services/enablebanking-service';
import { profileOf, withConnectorSecretsKey } from '#profiles/secrets-testing';
import { SecretName, secretsService } from '#services/secrets-service';

const application = SecretName.enablebanking_applicationId;
const key = SecretName.enablebanking_secretKey;

withConnectorSecretsKey();
afterEach(() => vi.restoreAllMocks());

it("stores each person's configuration in their own profile and leaves the other's alone", async () => {
  const admin = profileOf('genericAdmin');
  const user = profileOf('genericUser');
  secretsService.set(application, 'fixture-admin-id', admin);
  secretsService.set(key, 'fixture-admin-key', admin);
  const validate = vi
    .spyOn(enableBankingService, 'validateCredentials')
    .mockResolvedValue({ name: 'Test app' });

  await request(handlers)
    .post('/configure')
    .set('x-actual-token', 'invalid-token')
    .send({ applicationId: 'fixture-user-id', secretKey: 'fixture-user-key' })
    .expect(401);
  expect(validate).not.toHaveBeenCalled();
  expect(secretsService.get(application, user)).toBeNull();

  await request(handlers)
    .post('/configure')
    .set('x-actual-token', 'valid-token-user')
    .send({ applicationId: 'fixture-user-id', secretKey: 'fixture-user-key' })
    .expect(200);

  expect(validate).toHaveBeenCalledWith('fixture-user-id', 'fixture-user-key');
  expect(secretsService.get(application, user)).toBe('fixture-user-id');
  expect(secretsService.get(key, user)).toBe('fixture-user-key');
  expect(secretsService.get(application, admin)).toBe('fixture-admin-id');
  expect(secretsService.get(key, admin)).toBe('fixture-admin-key');
});

it('refuses without the server key, before sending the credentials anywhere, and stores nothing', async () => {
  vi.stubEnv('PLAID_ENCRYPTION_KEY', '');
  const validate = vi
    .spyOn(enableBankingService, 'validateCredentials')
    .mockResolvedValue({ name: 'Test app' });

  const res = await request(handlers)
    .post('/configure')
    .set('x-actual-token', 'valid-token-user')
    .send({ applicationId: 'fixture-user-id', secretKey: 'fixture-user-key' })
    .expect(200);

  expect(res.body.data.error_code).toBe('CONFIGURATION_FAILED');
  expect(validate).not.toHaveBeenCalled();
  vi.unstubAllEnvs();
  expect(secretsService.get(application, profileOf('genericUser'))).toBeNull();
});
