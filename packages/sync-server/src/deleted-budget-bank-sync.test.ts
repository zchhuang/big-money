import request from 'supertest';
import { afterEach, beforeEach, expect, it } from 'vitest';

import { getAccountDb } from './account-db';
import { handlers as sync } from './app-sync';
import { secretsOf, withConnectorSecretsKey } from './profiles/secrets-testing';
import { SecretName } from './services/secrets-service';

const fileId = 'deleted-bank-sync-budget';
const secrets = secretsOf('genericUser');

withConnectorSecretsKey();
beforeEach(() => {
  getAccountDb().mutate(
    'INSERT INTO files (id, deleted, owner) VALUES (?, 0, ?)',
    [fileId, 'genericUser'],
  );
});
afterEach(() => {
  getAccountDb().mutate('DELETE FROM files WHERE id = ?', [fileId]);
});

it("deletes a budget and keeps its owner's connector secrets for their other budgets", async () => {
  secrets.set(SecretName.simplefin_accessKey, 'fixture-access');

  await request(sync)
    .post('/delete-user-file')
    .set('x-actual-token', 'valid-token-user')
    .send({ fileId })
    .expect(200);

  expect(
    getAccountDb().first('SELECT deleted FROM files WHERE id = ?', [fileId]),
  ).toEqual({ deleted: 1 });
  expect(secrets.get(SecretName.simplefin_accessKey)).toBe('fixture-access');
});
