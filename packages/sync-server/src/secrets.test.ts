import request from 'supertest';

import { getAccountDb } from './account-db';
import { handlers as app } from './app-secrets';
import { runInProfile } from './profiles/request-scope';
import { profileOf, withConnectorSecretsKey } from './profiles/secrets-testing';
import { SecretName, secretsService } from './services/secrets-service';

const name = SecretName.simplefin_accessKey;

withConnectorSecretsKey();

function stored() {
  return getAccountDb()
    .all('SELECT profile_id, name FROM profile_secrets ORDER BY profile_id')
    .map((row: { profile_id: string; name: string }) => [
      row.profile_id,
      row.name,
    ]);
}

describe('secretsService', () => {
  it('needs a profile, given or from the request scope', () => {
    const user = profileOf('genericUser');
    expect(() => secretsService.set(name, 'fixture-value')).toThrow(
      'A financial profile is required',
    );
    runInProfile(user, () => secretsService.set(name, 'fixture-value'));

    expect(secretsService.get(name, user)).toBe('fixture-value');
    expect(secretsService.get(name, profileOf('genericAdmin'))).toBeNull();
    expect(runInProfile(user, () => secretsService.exists(name))).toBe(true);
  });

  it('treats an empty value as set', () => {
    const user = profileOf('genericUser');
    secretsService.set(name, '', user);
    expect(secretsService.exists(name, user)).toBe(true);
  });
});

describe('the /secret API', () => {
  it('refuses a request without a session and writes nothing', async () => {
    await request(app)
      .post('/')
      .send({ name, value: 'fixture-value' })
      .expect(401);
    expect(stored()).toEqual([]);
  });

  it.each(['not_a_secret', 'constructor', 'toString'])(
    'answers 404 for the unknown name %s, and 400 when setting it',
    async unknown => {
      await request(app)
        .get(`/${unknown}`)
        .set('x-actual-token', 'valid-token-user')
        .expect(404);
      await request(app)
        .delete(`/${unknown}`)
        .set('x-actual-token', 'valid-token-user')
        .expect(404);
      await request(app)
        .post('/')
        .set('x-actual-token', 'valid-token-user')
        .send({ name: unknown, value: 'x' })
        .expect(400);
      expect(stored()).toEqual([]);
    },
  );

  it("keeps each person's secrets in their own profile, whatever budget header they send", async () => {
    const admin = profileOf('genericAdmin');
    const user = profileOf('genericUser');
    secretsService.set(name, 'fixture-admin-value', admin);
    getAccountDb().mutate(
      "INSERT OR IGNORE INTO files (id, owner, deleted) VALUES ('secrets-admin-budget', 'genericAdmin', 0)",
    );

    await request(app)
      .get(`/${name}`)
      .set('x-actual-token', 'valid-token-user')
      .set('x-actual-file-id', 'secrets-admin-budget')
      .expect(404);
    await request(app)
      .post('/')
      .set('x-actual-token', 'valid-token-user')
      .set('x-actual-file-id', 'secrets-admin-budget')
      .send({ name, value: 'fixture-user-value' })
      .expect(200);
    await request(app)
      .get(`/${name}`)
      .set('x-actual-token', 'valid-token-user')
      .expect(204);

    expect(secretsService.get(name, user)).toBe('fixture-user-value');
    expect(secretsService.get(name, admin)).toBe('fixture-admin-value');

    await request(app)
      .delete(`/${name}`)
      .set('x-actual-token', 'valid-token-user')
      .expect(200);
    expect(secretsService.get(name, user)).toBeNull();
    expect(secretsService.get(name, admin)).toBe('fixture-admin-value');
    getAccountDb().mutate(
      "DELETE FROM files WHERE id = 'secrets-admin-budget'",
    );
  });

  it("clears the profile's secret whatever budget header the app sends", async () => {
    const user = profileOf('genericUser');
    secretsService.set(name, 'fixture-value', user);

    await request(app)
      .delete(`/${name}`)
      .set('x-actual-token', 'valid-token-user')
      .set('x-actual-file-id', 'any-budget')
      .expect(200);

    expect(secretsService.get(name, user)).toBeNull();
  });

  it('drops the claimed SimpleFIN access key when a new setup token is saved', async () => {
    const user = profileOf('genericUser');
    const admin = profileOf('genericAdmin');
    for (const profile of [user, admin]) {
      secretsService.set(
        SecretName.simplefin_accessKey,
        'fixture-old-key',
        profile,
      );
    }

    await request(app)
      .post('/')
      .set('x-actual-token', 'valid-token-user')
      .send({ name: SecretName.simplefin_token, value: 'fixture-new-token' })
      .expect(200);

    expect(secretsService.get(SecretName.simplefin_token, user)).toBe(
      'fixture-new-token',
    );
    expect(secretsService.get(SecretName.simplefin_accessKey, user)).toBeNull();
    expect(secretsService.get(SecretName.simplefin_accessKey, admin)).toBe(
      'fixture-old-key',
    );
  });

  it('refuses a value that is not a string and stores nothing', async () => {
    await request(app)
      .post('/')
      .set('x-actual-token', 'valid-token-user')
      .send({ name, value: { not: 'a string' } })
      .expect(400);
    expect(stored()).toEqual([]);
  });

  it("refuses another person's profile and writes nothing", async () => {
    const admin = profileOf('genericAdmin');
    profileOf('genericUser');

    for (const send of [
      () => request(app).post('/').send({ name, value: 'fixture-value' }),
      () => request(app).get(`/${name}`),
      () => request(app).delete(`/${name}`),
    ]) {
      const res = await send()
        .set('x-actual-token', 'valid-token-user')
        .set('x-actual-profile-id', admin);
      expect(res.status).toBe(403);
      expect(res.body).toEqual({
        status: 'error',
        reason: 'profile-access-denied',
      });
    }
    expect(stored()).toEqual([]);
  });

  it('answers 503 without the server key and stores nothing', async () => {
    vi.stubEnv('PLAID_ENCRYPTION_KEY', '');
    const res = await request(app)
      .post('/')
      .set('x-actual-token', 'valid-token-user')
      .send({ name, value: 'fixture-value' });
    expect(res.status).toBe(503);
    expect(res.body.reason).toBe('secrets-key-missing');
    expect(stored()).toEqual([]);
  });
});
