import { connectorRefreshJob } from '#connectors/refresh';
import { captureLog } from '#logging/testing';
import { createPlaidConnector } from '#plaid/connector';

import { logPlaidCalls } from './call-log';
import type { PlaidClient } from './client';
import type { PlaidConfig } from './config';
import type { PlaidService } from './service';

const ITEM = 'fixture-item-id-1234567890';
const TOKEN = 'access-sandbox-fixture-secret';

/** An error as Plaid's client throws it, full of what may not be logged. */
function plaidError(error_type: string, error_code: string) {
  return Object.assign(new Error('First Fixture Bank is down'), {
    code: 'ERR_BAD_REQUEST',
    config: { headers: { 'PLAID-SECRET': 'fixture-secret' }, data: TOKEN },
    response: {
      status: 400,
      data: {
        error_type,
        error_code,
        error_message: 'the login details of First Fixture Bank have changed',
        display_message: 'Sign in to First Fixture Bank',
        request_id: 'HNTDNrA8F1shFEW',
      },
    },
  });
}

function fakeClient(accountsGet: () => Promise<unknown>) {
  return logPlaidCalls({ accountsGet } as unknown as PlaidClient);
}

const line = (text: string) => text.replace(/^\S+ /, '').replace(/ ms=\d+/, '');

it("logs each call with Plaid's codes and request ID, and nothing else", async () => {
  const logged = captureLog();
  const failure = plaidError('ITEM_ERROR', 'ITEM_LOGIN_REQUIRED');
  const answers: (() => unknown)[] = [
    () => ({
      data: {
        request_id: 'm8MDnv9okwxFNBV',
        accounts: [{ name: 'Fixture Checking', balances: { current: 12.5 } }],
      },
    }),
    () => {
      throw failure;
    },
    () => {
      throw Object.assign(new Error('connect to Fixture'), {
        code: 'ECONNREFUSED',
      });
    },
  ];
  const client = fakeClient(async () => answers.shift()?.());
  const ask = () => client.accountsGet({ access_token: TOKEN });

  expect((await ask()).data.request_id).toBe('m8MDnv9okwxFNBV');
  await expect(ask()).rejects.toBe(failure);
  await expect(ask()).rejects.toThrow();
  expect(logged.lines.map(line)).toEqual([
    'info plaid.call call=accountsGet outcome=ok request_id=m8MDnv9okwxFNBV',
    'warn plaid.call call=accountsGet outcome=failed status=400 error_type=ITEM_ERROR error_code=ITEM_LOGIN_REQUIRED request_id=HNTDNrA8F1shFEW',
    'warn plaid.call call=accountsGet outcome=failed errno=ECONNREFUSED',
  ]);
});

it('says why a refresh stopped, and for which connection, without naming it', async () => {
  const logged = captureLog();
  const client = fakeClient(async () => {
    throw plaidError('ITEM_ERROR', 'ITEM_LOGIN_REQUIRED');
  });
  const service = {
    metadata: () => ({ products: ['transactions'] }),
    refreshAccounts: () => client.accountsGet({ access_token: TOKEN }),
  } as unknown as PlaidService;
  const job = connectorRefreshJob(() =>
    createPlaidConnector({
      service,
      config: {
        products: ['transactions'],
        optionalProducts: [],
        consentedProducts: [],
      } as unknown as PlaidConfig,
      scope: 'fixture-profile',
    }),
  );
  await expect(
    job.run({
      jobId: 'fixture',
      payload: { provider: 'plaid', connectionId: ITEM },
      owner: { kind: 'profile', id: 'fixture-profile' },
      attempt: 1,
      signal: new AbortController().signal,
    }),
  ).rejects.toThrow();

  const [call, refresh] = logged.lines.map(line);
  const conn = / conn=([0-9a-f]{8})$/.exec(refresh)?.[1];
  expect(conn).toBeDefined();
  expect(call).toContain(`error_code=ITEM_LOGIN_REQUIRED`);
  expect(call).toContain(`conn=${conn}`);
  expect(refresh).toMatch(
    /^warn bank\.refresh outcome=failed code=ITEM_LOGIN_REQUIRED action=reauthorize retryable=false /,
  );
  for (const secret of ['ixture', ITEM, TOKEN, 'Sign in']) {
    expect(logged.text().replace(/ at=\S+/, '')).not.toContain(secret);
  }
});
