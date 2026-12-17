import { format } from 'node:util';

import createDebug from 'debug';
import express from 'express';
import request from 'supertest';
import { onTestFinished } from 'vitest';

import { getAccountDb } from '#account-db';
import type { Observation } from '#financial/models';
import { createFinancialStore } from '#financial/store';
import { captureLog } from '#logging/testing';
import { readEncryptionKey } from '#plaid/user-ownership-migration';
import { createVault } from '#plaid/vault';
import { profileOf, withConnectorSecretsKey } from '#profiles/secrets-testing';

import { geminiReply, startFakeProvider } from './fake-provider';
import type { FakeProvider } from './fake-provider';

import { createInference, createInferenceRouter } from './index';

// The routes on the server's own account database. The server owner is
// genericAdmin (valid-token); genericUser is another person with a profile of
// their own. Invented keys only, and a fake provider on this machine.
withConnectorSecretsKey();
const OWNER = 'valid-token';
const OTHER = 'valid-token-user';
const KEY = 'fixture-gemini-key-0001';

let provider: FakeProvider;

/** A profile's own financial records, as app.ts opens them. */
function records(profileId: string) {
  return createFinancialStore(
    getAccountDb().db,
    createVault(readEncryptionKey()!),
    profileId,
  );
}

function clear() {
  getAccountDb().mutate('DELETE FROM inference_pauses');
  getAccountDb().mutate('DELETE FROM inference_answers');
  getAccountDb().mutate('DELETE FROM inference_usage');
  getAccountDb().mutate('DELETE FROM inference_settings');
}

beforeEach(async () => {
  clear();
  provider = await startFakeProvider();
  provider.answerJson(200, geminiReply('{"answer":"ready"}'));
});
afterEach(async () => {
  await provider.stop();
  clear();
});

const app = express()
  .use(express.json())
  .use(
    createInferenceRouter(caller => {
      const vaultKey = readEncryptionKey();
      return vaultKey
        ? createInference(
            getAccountDb().db,
            vaultKey,
            caller,
            records(caller.profileId),
            { geminiUrl: provider.url },
          )
        : null;
    }),
  );

function read(token: string) {
  return request(app).get('/settings').set('x-actual-token', token);
}
function change(token: string, body: object) {
  return request(app)
    .patch('/settings')
    .set('x-actual-token', token)
    .send(body);
}
function test(token: string) {
  return request(app).post('/test').set('x-actual-token', token);
}

describe('/inference', () => {
  it('sets a profile up and tests it, without ever answering or logging the key', async () => {
    const previous = createDebug.disable();
    createDebug.enable('*');
    const logs = [
      vi.spyOn(createDebug, 'log').mockImplementation(() => undefined),
      ...(['log', 'warn', 'error', 'info'] as const).map(level =>
        vi.spyOn(console, level).mockImplementation(() => undefined),
      ),
    ];
    try {
      const saved = await change(OWNER, { enabled: true, geminiKey: KEY });
      expect(saved.status).toBe(200);
      expect(saved.body.data).toMatchObject({
        enabled: true,
        hasGeminiKey: true,
        geminiTier: 'free',
      });
      const tested = await test(OWNER);
      expect(tested.body).toEqual({
        status: 'ok',
        data: {
          status: 'ok',
          value: 'ready',
          provenance: {
            provider: 'gemini',
            model: 'gemini-3.1-flash-lite',
            task: 'connection-test',
            version: 1,
          },
        },
      });
      expect(provider.received[0].headers['x-goog-api-key']).toBe(KEY);

      provider.answerJson(401, {
        error: { code: 'authentication', message: `bad key ${KEY}` },
      });
      const refused = await test(OWNER);
      expect(refused.body.data).toEqual({
        status: 'none',
        reason: 'unavailable',
        problem: 'key-refused',
      });
      const badKey = await change(OWNER, { geminiKey: `${KEY} with spaces` });
      expect(badKey.status).toBe(400);

      const settings = await read(OWNER);
      expect(settings.body.data.usage).toEqual({ today: 2, month: 2 });
      for (const response of [saved, tested, refused, badKey, settings]) {
        expect(response.text).not.toContain(KEY);
      }
      const logged = logs
        .flatMap(log => log.mock.calls)
        .map(args => format(...args))
        .join('\n');
      expect(logged).not.toContain(KEY);
    } finally {
      for (const log of logs) log.mockRestore();
      createDebug.enable(previous);
    }
  });

  it("keeps each person's settings to their own profile", async () => {
    await change(OWNER, { enabled: true, geminiKey: KEY, dailyCap: 7 });
    await change(OTHER, { dailyCap: 9 });

    // Their own, which is off and has no key: nothing leaves.
    expect((await read(OTHER)).body.data).toMatchObject({
      enabled: false,
      hasGeminiKey: false,
      dailyCap: 9,
    });
    expect((await test(OTHER)).body.data).toMatchObject({ reason: 'off' });
    expect(provider.received).toEqual([]);

    // Naming the owner's profile does not open it.
    const named = { 'X-Actual-Profile-Id': profileOf('genericAdmin') };
    const denied = [
      await read(OTHER).set(named),
      await change(OTHER, { geminiKey: null, enabled: false }).set(named),
      await test(OTHER).set(named),
    ];
    for (const response of denied) {
      expect(response.status).toBe(403);
      expect(response.body.reason).toBe('profile-access-denied');
    }
    expect(provider.received).toEqual([]);
    expect((await read(OWNER)).body.data).toMatchObject({
      enabled: true,
      hasGeminiKey: true,
      dailyCap: 7,
    });

    const signedOut = await request(app).get('/settings');
    expect(signedOut.status).toBe(401);
  });

  it('lets only the server owner name a local server', async () => {
    // The shared test fixtures make both people owners.
    const setOwner = (owner: 0 | 1) =>
      getAccountDb().mutate('UPDATE users SET owner = ? WHERE id = ?', [
        owner,
        'genericUser',
      ]);
    setOwner(0);
    onTestFinished(() => void setOwner(1));
    const local = { localAddress: provider.url, localModel: 'fixture' };
    for (const body of [local, { provider: 'local' }]) {
      const refused = await change(OTHER, body);
      expect(refused.status).toBe(403);
      expect(refused.body.reason).toBe('local-address-owner-only');
    }
    expect((await read(OTHER)).body.data).toMatchObject({
      canUseLocal: false,
      provider: 'gemini',
      localAddress: null,
    });
    expect((await change(OWNER, local)).body.data).toMatchObject({
      canUseLocal: true,
      localAddress: provider.url,
    });
  });

  it('cannot be set up without the key that would seal its own', async () => {
    vi.stubEnv('PLAID_ENCRYPTION_KEY', '');
    for (const response of [
      await read(OWNER),
      await change(OWNER, { geminiKey: KEY }),
      await test(OWNER),
    ]) {
      expect(response.status).toBe(503);
      expect(response.body.reason).toBe('inference-no-key');
    }
  });
});

const source = { provider: 'fixture', connectionId: 'fixture-categorize' };

/** Invented bank records in a person's profile; their IDs by name. */
function ingest(
  userId: string,
  rows: Record<string, Partial<Observation>>,
): Record<string, string> {
  const store = records(profileOf(userId));
  const account = store.registerAccount(source, `${userId}-checking`, {
    name: 'Private Account Name',
    type: 'bank',
    currency: { code: 'USD', scale: 2 },
  });
  const results = store.ingest(
    source,
    Object.entries(rows).map(([name, row]) => ({
      externalId: `${userId}-${name}`,
      accountId: account.id,
      sourceAccountId: `${userId}-checking`,
      version: 1,
      observedAt: '2026-12-10T00:00:00.000Z',
      date: '2026-12-09',
      amount: { code: 'USD', scale: 2, minor: '-98765' },
      description: 'PRIVATE BANK TEXT',
      status: 'posted',
      verification: 'verified',
      transferHint: false,
      raw: { name: 'PRIVATE BANK TEXT', note: 'private note' },
      ...row,
    })),
  );
  onTestFinished(() => {
    getAccountDb().mutate('DELETE FROM financial_transactions');
    getAccountDb().mutate('DELETE FROM financial_accounts');
  });
  return Object.fromEntries(
    Object.keys(rows).map((name, i) => [name, results[i].id]),
  );
}
const merchant = (name: string) => ({
  counterparty: {
    name,
    kind: 'merchant' as const,
    entityId: `entity-${name}`,
  },
});

describe('/inference/categorize', () => {
  const categories = ['Groceries', 'Eating out'];

  function categorize(token: string, body: object) {
    return request(app)
      .post('/categorize')
      .set('x-actual-token', token)
      .send(body);
  }

  it('sends only business names, the direction of money and category names', async () => {
    const logged = captureLog();
    const ids = ingest('genericAdmin', {
      market: merchant('Fixture Market #4417 12/09'),
      refund: {
        ...merchant('Fixture Cafe'),
        amount: { code: 'USD', scale: 2, minor: '1234' },
      },
      person: { counterparty: { name: 'Ana Private', kind: 'person' } },
      unknown: {},
      transfer: { ...merchant('Fixture Bank'), transferHint: true },
      zelle: {
        ...merchant('Ben Private'),
        raw: { name: 'ZELLE TO BEN PRIVATE' },
      },
    });
    const asked = Object.values(ids);
    await change(OWNER, { enabled: true, geminiKey: KEY });
    const body = { transactions: asked, categories };

    // On the free tier, nothing until the owner agrees.
    const before = await categorize(OWNER, body);
    expect(before.body.data).toEqual({
      answers: {},
      stopped: { reason: 'not-allowed', problem: 'consent-needed' },
      provenance: null,
      round: expect.any(String),
    });
    expect(provider.received).toEqual([]);
    expect(logged.of('ai.round')).toEqual([
      expect.stringMatching(
        /warn ai\.round task=categorize asked=6 categories=2 stopped=not-allowed problem=consent-needed round=/,
      ),
    ]);

    await change(OWNER, { freeMerchantConsent: true });
    provider.answerJson(
      200,
      geminiReply(
        '{"answers":[{"item":1,"category":"Groceries"},{"item":2,"category":null}]}',
      ),
    );
    const response = await categorize(OWNER, body);
    expect(response.body).toEqual({
      status: 'ok',
      data: {
        answers: {
          [ids.market]: { kind: 'answer', value: 'Groceries' },
          [ids.refund]: { kind: 'abstained' },
          [ids.person]: { kind: 'skipped' },
          [ids.unknown]: { kind: 'skipped' },
          [ids.transfer]: { kind: 'skipped' },
          [ids.zelle]: { kind: 'skipped' },
        },
        stopped: null,
        provenance: {
          provider: 'gemini',
          model: 'gemini-3.1-flash-lite',
          task: 'categorize',
          version: 2,
        },
        round: expect.any(String),
      },
    });

    // The log says what was decided, without saying about what.
    const [, round] = logged.of('ai.round');
    expect(round).toContain(
      ' info ai.round task=categorize version=2 provider=gemini model=gemini-3.1-flash-lite asked=6 skipped=4 skipped_why=person:1,no-merchant:1,transfer:1,names-anyone:1 answered=1 abstained=1 invalid=0 left=0 sent=2 remembered=0 categories=2 round=',
    );
    expect(logged.of('ai.call')[0]).toContain('outcome=ok items=2');
    for (const secret of ['ixture', 'rivate', 'PRIVATE', 'Groceries', KEY]) {
      expect(logged.text()).not.toContain(secret);
    }

    // The whole of what left, word for word.
    expect(provider.received).toHaveLength(1);
    const sent = provider.received[0].body as { input: string };
    expect(JSON.parse(sent.input)).toEqual({
      categories,
      addable: [],
      items: [
        { item: 1, business: 'Fixture Market', money: 'out' },
        { item: 2, business: 'Fixture Cafe', money: 'in' },
      ],
    });
    const all = JSON.stringify(sent);
    for (const secret of ['rivate', 'PRIVATE', '987', '1234', ...asked]) {
      expect(all).not.toContain(secret);
    }
  });

  it.each(['free', 'paid'] as const)(
    "sends Google's %s tier only businesses the source recognized",
    async geminiTier => {
      const ids = ingest('genericAdmin', {
        known: merchant('Fixture Market'),
        ...Object.fromEntries(
          [
            'Jane Private',
            'ACH FROM JANE PRIVATE',
            'Check 1042 Jane Private',
            'BILL PAY JANE PRIVATE',
            'Zel*Jane',
          ].map(name => [
            name,
            { counterparty: { name, kind: 'merchant' as const } },
          ]),
        ),
      });
      await change(OWNER, { enabled: true, geminiKey: KEY });
      await change(
        OWNER,
        geminiTier === 'paid' ? { geminiTier } : { freeMerchantConsent: true },
      );
      provider.answerJson(
        200,
        geminiReply('{"answers":[{"item":1,"category":"Groceries"}]}'),
      );
      const { body } = await categorize(OWNER, {
        transactions: Object.values(ids),
        categories,
      });
      expect(body.data.answers[ids['Jane Private']]).toEqual({
        kind: 'skipped',
      });
      const sent = JSON.stringify(provider.received.map(r => r.body));
      expect(sent).toContain('Fixture Market');
      expect(sent).not.toMatch(/jane/i);
    },
  );

  it('asks about every name only once the owner turned that on, and not after', async () => {
    const ids = ingest('genericAdmin', {
      shop: { counterparty: { name: 'Corner Fixture', kind: 'merchant' } },
      zelle: {
        description: 'ZELLE TO BEN FIXTURE 4417882',
        transferHint: true,
      },
    });
    const body = { transactions: Object.values(ids), categories };
    await change(OWNER, { enabled: true, geminiKey: KEY });
    // On the free tier it needs the permission for business names first.
    const early = await change(OWNER, { sendAllNames: true });
    expect(early.status).toBe(400);
    await change(OWNER, { freeMerchantConsent: true });
    await categorize(OWNER, body);
    expect(provider.received).toEqual([]);

    const saved = await change(OWNER, { sendAllNames: true });
    expect(saved.body.data.sendAllNames).toBe(true);
    provider.answerJson(
      200,
      geminiReply(
        '{"answers":[{"item":1,"category":"Groceries"},{"item":2,"category":null}]}',
      ),
    );
    const response = await categorize(OWNER, body);
    expect(response.body.data).toMatchObject({
      answers: {
        [ids.shop]: { kind: 'answer', value: 'Groceries' },
        [ids.zelle]: { kind: 'abstained' },
      },
      provenance: { task: 'categorize-names', version: 2 },
    });
    const sent = provider.received[0].body as { input: string };
    expect(JSON.parse(sent.input).items).toEqual([
      { item: 1, business: 'Corner Fixture', money: 'out' },
      { item: 2, business: 'ZELLE TO BEN FIXTURE', money: 'out' },
    ]);

    // Taking back the first takes this along, and it does not return with it.
    await change(OWNER, { freeMerchantConsent: false });
    const again = await change(OWNER, { freeMerchantConsent: true });
    expect(again.body.data.sendAllNames).toBe(false);
    const after = await categorize(OWNER, body);
    expect(after.body.data.answers[ids.shop]).toEqual({ kind: 'skipped' });
    expect(provider.received).toHaveLength(1);
  });

  it('forgets that every name may be sent when the key changes', async () => {
    await change(OWNER, { enabled: true, geminiKey: KEY, geminiTier: 'paid' });
    await change(OWNER, { sendAllNames: true });
    const other = await change(OWNER, {
      geminiKey: 'fixture-gemini-key-0002',
      geminiTier: 'paid',
    });
    expect(other.body.data.sendAllNames).toBe(false);
    const both = await change(OWNER, { geminiKey: KEY, sendAllNames: true });
    expect(both.status).toBe(400);
  });

  it('can answer with a category the budget could add, and with no other', async () => {
    const ids = ingest('genericAdmin', {
      gym: merchant('Fixture Gym'),
      market: merchant('Fixture Market'),
    });
    await change(OWNER, { enabled: true, geminiKey: KEY, geminiTier: 'paid' });
    provider.answerJson(
      200,
      geminiReply(
        '{"answers":[{"item":1,"category":"Health"},{"item":2,"category":"Invented"}]}',
      ),
    );
    const body = { transactions: [ids.gym, ids.market], categories };
    const response = await categorize(OWNER, { ...body, addable: ['Health'] });
    expect(response.body.data.answers).toEqual({
      [ids.gym]: { kind: 'answer', value: 'Health' },
      [ids.market]: { kind: 'invalid' },
    });
    // One name in both lists could not be told apart.
    const both = await categorize(OWNER, { ...body, addable: [categories[0]] });
    expect(both.status).toBe(400);
  });

  it('answers once for a bank transaction named twice', async () => {
    const { market } = ingest('genericAdmin', {
      market: merchant('Fixture Market'),
    });
    await change(OWNER, { enabled: true, geminiKey: KEY, geminiTier: 'paid' });
    provider.answerJson(
      200,
      geminiReply('{"answers":[{"item":1,"category":"Groceries"}]}'),
    );
    const response = await categorize(OWNER, {
      transactions: [market, market],
      categories,
    });
    expect(response.status).toBe(200);
    expect(response.body.data.answers).toEqual({
      [market]: { kind: 'answer', value: 'Groceries' },
    });
  });

  it("does not look up another profile's transactions", async () => {
    const { market } = ingest('genericAdmin', {
      market: merchant('Fixture Market'),
    });
    await change(OTHER, { enabled: true, geminiKey: KEY, geminiTier: 'paid' });
    const response = await categorize(OTHER, {
      transactions: [market],
      categories,
    });
    expect(response.body.data.answers).toEqual({
      [market]: { kind: 'skipped' },
    });
    expect(provider.received).toEqual([]);
  });

  it('sends nothing with AI off', async () => {
    const { market } = ingest('genericAdmin', {
      market: merchant('Fixture Market'),
    });
    await change(OWNER, { geminiKey: KEY, geminiTier: 'paid' });
    const response = await categorize(OWNER, {
      transactions: [market],
      categories,
    });
    expect(response.body.data).toMatchObject({
      answers: {},
      stopped: { reason: 'off' },
    });
    expect(provider.received).toEqual([]);
  });

  it.each([
    {},
    { transactions: 'all', categories },
    { transactions: ['a'], categories: [] },
    { transactions: ['a'], categories: ['Same', 'Same'] },
    { transactions: Array.from({ length: 101 }, (_, i) => `${i}`), categories },
  ])('refuses a request it does not know (%#)', async body => {
    const response = await categorize(OWNER, body);
    expect(response.status).toBe(400);
    expect(response.body.reason).toBe('invalid-categorize-request');
  });
});

describe('/inference/suggest-names', () => {
  const post = (token: string, body: object) =>
    request(app).post('/suggest-names').set('x-actual-token', token).send(body);

  it('sends names alone: recognized businesses, and the rest once switched on', async () => {
    const ids = ingest('genericAdmin', {
      known: merchant('Fixture Market #4417 12/09'),
      unknown: { counterparty: { name: 'PNFIFF 0423', kind: 'merchant' } },
      zelle: {
        description: 'ZELLE TO BEN FIXTURE 4417882',
        transferHint: true,
      },
    });
    // The app's own text is not read, whatever it adds.
    const body = { transactions: Object.values(ids), names: ['Typed Payee'] };
    await change(OWNER, { enabled: true, geminiKey: KEY });
    const early = await post(OWNER, body);
    expect(early.body.data.stopped.problem).toBe('consent-needed');
    expect(provider.received).toEqual([]);

    await change(OWNER, { freeMerchantConsent: true });
    provider.answerJson(
      200,
      geminiReply('{"answers":[{"item":1,"name":"Fixture Market Hall"}]}'),
    );
    const some = await post(OWNER, body);
    expect(some.body.data).toMatchObject({
      answers: {
        [ids.known]: { kind: 'answer', value: 'Fixture Market Hall' },
        [ids.unknown]: { kind: 'skipped' },
        [ids.zelle]: { kind: 'skipped' },
      },
      provenance: { task: 'suggest-names', version: 1 },
    });

    await change(OWNER, { sendAllNames: true });
    await post(OWNER, body);
    const inputs = provider.received.map(({ body: sent }) =>
      JSON.parse((sent as { input: string }).input),
    );
    expect(inputs).toEqual([
      { items: [{ item: 1, name: 'Fixture Market' }] },
      {
        items: [
          { item: 1, name: 'Fixture Market' },
          { item: 2, name: 'PNFIFF' },
          { item: 3, name: 'ZELLE TO BEN FIXTURE' },
        ],
      },
    ]);
    const all = JSON.stringify(provider.received);
    for (const secret of ['Typed', 'rivate', 'PRIVATE', '987', ids.known]) {
      expect(all).not.toContain(secret);
    }
  });

  it("does not read another person's transactions", async () => {
    const ids = ingest('genericAdmin', { known: merchant('Fixture Market') });
    await change(OTHER, { enabled: true, geminiKey: KEY, geminiTier: 'paid' });
    const response = await post(OTHER, { transactions: [ids.known] });
    expect(response.body.data.answers).toEqual({
      [ids.known]: { kind: 'skipped' },
    });
    expect(provider.received).toEqual([]);
  });

  it('refuses what is not a request', async () => {
    const refused = await post(OWNER, { transactions: 'all' });
    expect(refused.status).toBe(400);
    expect(refused.body.reason).toBe('invalid-suggest-names-request');
  });
});

describe('/inference/app-report', () => {
  const post = (body: object) =>
    request(app).post('/app-report').set('x-actual-token', OWNER).send(body);

  it('logs the counts the app sends, tied to its round', async () => {
    const logged = captureLog();
    const response = await post({
      step: 'applied',
      trigger: 'arrivals',
      applied: 3,
      failed: 1,
      left: 2,
      round: '0a1b2c3d',
    });
    expect(response.status).toBe(200);
    expect(logged.lines).toEqual([
      expect.stringMatching(
        /warn ai\.app step=applied trigger=arrivals applied=3 failed=1 left=2 round=0a1b2c3d$/,
      ),
    ]);
  });

  it.each<object>([
    {},
    { step: 'applied' },
    { step: 'applied', trigger: 'Joe Private' },
    { step: 'applied', trigger: 'review', applied: 'Joe Private' },
    { step: 'applied', trigger: 'review', stopped: 'Joe Private' },
    { step: 'applied', trigger: 'review', payee: 'Joe Private' },
    { step: 'applied', trigger: 'review', constructor: 1 },
  ])('refuses %j', async body => {
    const logged = captureLog();
    expect((await post(body)).status).toBe(400);
    expect(logged.lines).toEqual([]);
  });
});
