import { format } from 'node:util';

import createDebug from 'debug';
import request from 'supertest';
import * as undici from 'undici';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { profileOf, withConnectorSecretsKey } from '#profiles/secrets-testing';
import { SecretName, secretsService } from '#services/secrets-service';
import { assertUrlAllowed } from '#util/ssrf';

import { handlers as app } from './app-simplefin';

vi.mock('undici', async importOriginal => ({
  ...(await importOriginal()),
  fetch: vi.fn(),
}));

vi.mock('#util/ssrf', async importOriginal => ({
  ...(await importOriginal()),
  assertUrlAllowed: vi.fn().mockResolvedValue(undefined),
  createSsrfDispatcher: vi.fn(),
}));

const VALID_ACCESS_KEY = 'https://user:pass@bridge.example.com/simplefin';
const SETUP_TOKEN = Buffer.from(
  'https://bridge.example.com/claim/abc',
).toString('base64');

const statusResponse = (status, body = '') => ({
  ok: status >= 200 && status < 300,
  status,
  headers: { get: () => null },
  text: () => Promise.resolve(body),
});

const okResponse = body => statusResponse(200, body);

// The claim is a POST to the bridge; listing accounts is a GET. Route the mock
// by method so a test can stub one or both.
function mockFetch({ claim, accounts }) {
  vi.mocked(undici.fetch).mockImplementation((url, options) =>
    Promise.resolve(options?.method === 'POST' ? claim : accounts),
  );
}

const post = path =>
  request(app).post(path).set('x-actual-token', 'valid-token');

withConnectorSecretsKey();

// The secrets of the profile 'valid-token' (genericAdmin) acts for.
const secret = {
  get: name => secretsService.get(name, profileOf('genericAdmin')),
  set: (name, value) =>
    value == null
      ? secretsService.reset(name, profileOf('genericAdmin'))
      : secretsService.set(name, value, profileOf('genericAdmin')),
};

describe('app-simplefin', () => {
  beforeEach(() => {
    secret.set(SecretName.simplefin_token, null);
    secret.set(SecretName.simplefin_accessKey, null);
    vi.spyOn(console, 'log').mockImplementation(vi.fn());
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('preserves format sequences in sensitive provider diagnostics', async () => {
    const previous = createDebug.disable();
    createDebug.enable('actual-sensitive:simplefin');
    const log = vi
      .spyOn(createDebug, 'log')
      .mockImplementation(() => undefined);
    const response = 'Rejected: %O %s %%';
    mockFetch({ claim: okResponse(response) });
    secret.set(SecretName.simplefin_token, SETUP_TOKEN);
    try {
      await post('/accounts');
      expect(log.mock.calls.map(args => format(...args)).join('\n')).toContain(
        response,
      );
      expect(JSON.stringify(vi.mocked(console.log).mock.calls)).not.toContain(
        response,
      );
    } finally {
      createDebug.enable(previous);
    }
  });

  describe('/status', () => {
    it('reports configured when a real token is stored', async () => {
      secret.set(SecretName.simplefin_token, SETUP_TOKEN);

      const res = await post('/status');

      expect(res.body.data.configured).toBe(true);
    });

    it('reports not configured when the stored token is a Forbidden message', async () => {
      secret.set(
        SecretName.simplefin_token,
        'Forbidden (was it already claimed?)',
      );

      const res = await post('/status');

      expect(res.body.data.configured).toBe(false);
    });
  });

  describe('/accounts', () => {
    it('claims the token, trims the access key and returns accounts', async () => {
      secret.set(SecretName.simplefin_token, SETUP_TOKEN);
      mockFetch({
        claim: okResponse(`${VALID_ACCESS_KEY}\n`),
        accounts: okResponse(
          JSON.stringify({ accounts: [{ id: 'account-1' }] }),
        ),
      });

      const res = await post('/accounts');

      expect(res.body.data.accounts).toEqual([{ id: 'account-1' }]);
      expect(secret.get(SecretName.simplefin_accessKey)).toBe(VALID_ACCESS_KEY);
    });

    it('treats a "Forbidden (was it already claimed?)" claim response as invalid and does not persist it', async () => {
      secret.set(SecretName.simplefin_token, SETUP_TOKEN);
      mockFetch({ claim: okResponse('Forbidden (was it already claimed?)') });

      const res = await post('/accounts');

      expect(res.body.data.error_code).toBe('INVALID_ACCESS_TOKEN');
      expect(secret.get(SecretName.simplefin_accessKey)).toBeNull();
    });

    it('treats a blank claim response as invalid and does not persist it', async () => {
      secret.set(SecretName.simplefin_token, SETUP_TOKEN);
      mockFetch({ claim: okResponse('   \n') });

      const res = await post('/accounts');

      expect(res.body.data.error_code).toBe('INVALID_ACCESS_TOKEN');
      expect(secret.get(SecretName.simplefin_accessKey)).toBeNull();
    });

    it('re-claims when a stale Forbidden access key is cached', async () => {
      secret.set(SecretName.simplefin_token, SETUP_TOKEN);
      secret.set(
        SecretName.simplefin_accessKey,
        'Forbidden (was it already claimed?)',
      );
      mockFetch({
        claim: okResponse(VALID_ACCESS_KEY),
        accounts: okResponse(
          JSON.stringify({ accounts: [{ id: 'account-1' }] }),
        ),
      });

      const res = await post('/accounts');

      expect(res.body.data.accounts).toEqual([{ id: 'account-1' }]);
      expect(secret.get(SecretName.simplefin_accessKey)).toBe(VALID_ACCESS_KEY);
    });

    it('re-claims when a stale empty access key is cached', async () => {
      secret.set(SecretName.simplefin_token, SETUP_TOKEN);
      secret.set(SecretName.simplefin_accessKey, '');
      mockFetch({
        claim: okResponse(VALID_ACCESS_KEY),
        accounts: okResponse(
          JSON.stringify({ accounts: [{ id: 'account-1' }] }),
        ),
      });

      const res = await post('/accounts');

      expect(res.body.data.accounts).toEqual([{ id: 'account-1' }]);
      expect(secret.get(SecretName.simplefin_accessKey)).toBe(VALID_ACCESS_KEY);
    });

    it('re-claims when a stale non-URL access key is cached', async () => {
      secret.set(SecretName.simplefin_token, SETUP_TOKEN);
      secret.set(SecretName.simplefin_accessKey, '<html>Bad Gateway</html>');
      mockFetch({
        claim: okResponse(VALID_ACCESS_KEY),
        accounts: okResponse(
          JSON.stringify({ accounts: [{ id: 'account-1' }] }),
        ),
      });

      const res = await post('/accounts');

      expect(res.body.data.accounts).toEqual([{ id: 'account-1' }]);
      expect(secret.get(SecretName.simplefin_accessKey)).toBe(VALID_ACCESS_KEY);
    });

    it('treats a claim response that is not an access URL as invalid and does not persist it', async () => {
      secret.set(SecretName.simplefin_token, SETUP_TOKEN);
      mockFetch({ claim: okResponse('<html>Service unavailable</html>') });

      const res = await post('/accounts');

      expect(res.body.data.error_code).toBe('INVALID_ACCESS_TOKEN');
      expect(secret.get(SecretName.simplefin_accessKey)).toBeNull();
    });

    it('rejects a token that does not decode to a claim URL without contacting SimpleFIN', async () => {
      secret.set(
        SecretName.simplefin_token,
        Buffer.from('not a claim url').toString('base64'),
      );
      vi.mocked(undici.fetch).mockReset();

      const res = await post('/accounts');

      expect(res.body.data.error_code).toBe('INVALID_ACCESS_TOKEN');
      expect(undici.fetch).not.toHaveBeenCalled();
    });

    it('treats a 403 Forbidden claim as an invalid token and does not persist it', async () => {
      secret.set(SecretName.simplefin_token, SETUP_TOKEN);
      mockFetch({
        claim: statusResponse(403, 'Forbidden (was it already claimed?)'),
      });

      const res = await post('/accounts');

      expect(res.body.data.error_code).toBe('INVALID_ACCESS_TOKEN');
      expect(secret.get(SecretName.simplefin_accessKey)).toBeNull();
    });

    it('reports SERVER_DOWN when the claim response is a redirect', async () => {
      secret.set(SecretName.simplefin_token, SETUP_TOKEN);
      mockFetch({ claim: statusResponse(302) });

      const res = await post('/accounts');

      expect(res.body.data.error_code).toBe('SERVER_DOWN');
      expect(secret.get(SecretName.simplefin_accessKey)).toBeNull();
    });

    it('reports SERVER_DOWN when the claim fails with a server error', async () => {
      secret.set(SecretName.simplefin_token, SETUP_TOKEN);
      mockFetch({
        claim: statusResponse(502, '<html>Bad Gateway</html>'),
      });

      const res = await post('/accounts');

      expect(res.body.data.error_code).toBe('SERVER_DOWN');
      expect(secret.get(SecretName.simplefin_accessKey)).toBeNull();
    });

    it('reports SERVER_DOWN when the claim request fails at the network level', async () => {
      secret.set(SecretName.simplefin_token, SETUP_TOKEN);
      vi.mocked(undici.fetch).mockRejectedValue(new TypeError('fetch failed'));

      const res = await post('/accounts');

      expect(res.body.data.error_code).toBe('SERVER_DOWN');
      expect(secret.get(SecretName.simplefin_accessKey)).toBeNull();
    });

    it('reports SERVER_DOWN when the claim URL fails the SSRF preflight', async () => {
      secret.set(SecretName.simplefin_token, SETUP_TOKEN);
      assertUrlAllowed.mockRejectedValueOnce(
        new Error('Unable to resolve host: bridge.example.com'),
      );
      vi.mocked(undici.fetch).mockReset();

      const res = await post('/accounts');

      expect(res.body.data.error_code).toBe('SERVER_DOWN');
      expect(undici.fetch).not.toHaveBeenCalled();
      expect(secret.get(SecretName.simplefin_accessKey)).toBeNull();
    });
  });

  describe('/transactions', () => {
    it('reports an invalid token when the cached access key is not an access URL', async () => {
      secret.set(SecretName.simplefin_accessKey, '<html>Bad Gateway</html>');
      vi.mocked(undici.fetch).mockReset();

      const res = await post('/transactions').send({
        accountId: 'account-1',
        startDate: '2026-07-01',
      });

      expect(res.body.data.error_code).toBe('INVALID_ACCESS_TOKEN');
      expect(undici.fetch).not.toHaveBeenCalled();
    });
  });
});

describe('credentials per financial profile', () => {
  const keyB = 'https://other:password@bridge.example.com/simplefin';
  const accountsBody = JSON.stringify({
    accounts: [
      {
        id: 'account',
        org: { name: 'Bank' },
        balance: '0.00',
        'balance-date': 1704067200,
        transactions: [],
      },
    ],
    errors: [],
  });

  withConnectorSecretsKey();
  afterEach(() => vi.restoreAllMocks());

  it("uses each person's own key and never another's", async () => {
    secretsService.set(
      SecretName.simplefin_accessKey,
      VALID_ACCESS_KEY,
      profileOf('genericAdmin'),
    );
    mockFetch({ accounts: okResponse(accountsBody) });

    const asUser = path =>
      request(app).post(path).set('x-actual-token', 'valid-token-user');
    expect((await asUser('/status')).body.data).toEqual({
      configured: false,
      source: null,
    });
    const refused = await asUser('/transactions').send({
      accountId: 'account',
      startDate: '2024-01-01',
    });
    expect(refused.body.data.error_code).toBe('INVALID_ACCESS_TOKEN');
    expect(undici.fetch).not.toHaveBeenCalled();

    secretsService.set(
      SecretName.simplefin_accessKey,
      keyB,
      profileOf('genericUser'),
    );
    for (const [token, credentials] of [
      ['valid-token', 'user:pass'],
      ['valid-token-user', 'other:password'],
    ]) {
      const res = await request(app)
        .post('/transactions')
        .set('x-actual-token', token)
        .send({ accountId: ['account'], startDate: ['2024-01-01'] });
      expect(res.body.data).not.toHaveProperty('error_code');
      expect(undici.fetch).toHaveBeenLastCalledWith(
        expect.any(String),
        expect.objectContaining({
          headers: {
            Authorization: `Basic ${Buffer.from(credentials).toString('base64')}`,
          },
        }),
      );
    }
  });

  it("stores a claimed key in the claimer's profile only", async () => {
    secretsService.set(
      SecretName.simplefin_token,
      SETUP_TOKEN,
      profileOf('genericUser'),
    );
    mockFetch({
      claim: okResponse(keyB),
      accounts: okResponse(JSON.stringify({ accounts: [], errors: [] })),
    });

    await request(app)
      .post('/accounts')
      .set('x-actual-token', 'valid-token-user')
      .expect(200);

    expect(
      secretsService.get(
        SecretName.simplefin_accessKey,
        profileOf('genericUser'),
      ),
    ).toBe(keyB);
    expect(
      secretsService.get(
        SecretName.simplefin_accessKey,
        profileOf('genericAdmin'),
      ),
    ).toBeNull();
  });
});
