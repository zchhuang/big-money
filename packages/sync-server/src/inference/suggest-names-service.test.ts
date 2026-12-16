import { randomBytes } from 'node:crypto';

import Database from 'better-sqlite3';

import { createProfileSecretsSchema } from '#profiles/secrets';

import { geminiReply, startFakeProvider } from './fake-provider';
import type { FakeProvider } from './fake-provider';
import type { BankTransaction } from './merchants';
import {
  addInferenceNames,
  addInferenceSuggestions,
  addInferenceTables,
} from './schema';
import { createSuggestNamesService } from './suggest-names-service';

import { createInference } from './index';

const CALLER = { profileId: 'profile', userId: 'user' };
let provider: FakeProvider;
let db: Database.Database;
let settings: ReturnType<typeof createInference>['settings'];
let service: ReturnType<typeof createSuggestNamesService>;

function bankTransaction(
  id: string,
  change: Partial<BankTransaction>,
): BankTransaction {
  return {
    id,
    minor: '-98765',
    isRemoved: false,
    description: 'PRIVATE BANK TEXT',
    transferHint: false,
    isMatchedTransfer: false,
    sourceTexts: [],
    ...change,
  };
}
const RECORDS = [
  bankTransaction('known', {
    counterparty: {
      name: 'WHOLEFDS MKT 10482',
      kind: 'merchant',
      entityId: 'entity',
    },
  }),
  bankTransaction('unknown', {
    counterparty: { name: 'PNFIFF 0423', kind: 'merchant' },
  }),
  bankTransaction('wording', { description: 'SQ *BLUE BTL 0423' }),
  bankTransaction('own-transfer', {
    description: 'TO SAVINGS',
    isMatchedTransfer: true,
  }),
];
const ALL = { transactions: RECORDS.map(({ id }) => id) };

beforeEach(async () => {
  provider = await startFakeProvider();
  db = new Database(':memory:');
  db.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, owner INTEGER, enabled INTEGER);
    CREATE TABLE profiles (id TEXT PRIMARY KEY, personal_user_id TEXT);
    INSERT INTO users VALUES ('user', 1, 1);
    INSERT INTO profiles VALUES ('profile', 'user');
  `);
  createProfileSecretsSchema(db);
  addInferenceTables(db);
  addInferenceSuggestions(db);
  addInferenceNames(db);
  const inference = createInference(db, randomBytes(32), CALLER, null, {
    geminiUrl: provider.url,
  });
  settings = inference.settings;
  service = createSuggestNamesService(inference.tasks, ids =>
    RECORDS.filter(({ id }) => ids.includes(id)),
  );
});
afterEach(async () => {
  db.close();
  await provider.stop();
});

function answerWith(...names: unknown[]) {
  provider.answerJson(
    200,
    geminiReply(
      JSON.stringify({
        answers: names.map((name, i) => ({ item: i + 1, name })),
      }),
    ),
  );
}
function sentItems() {
  return provider.received.map(
    ({ body }) => JSON.parse((body as { input: string }).input).items,
  );
}

describe('suggestNames', () => {
  it('sends nothing while AI is off or the owner has not agreed', async () => {
    expect((await service.suggestNames(ALL))?.stopped?.reason).toBe('off');
    settings.change({ enabled: true, geminiKey: 'fixture-key' });
    expect((await service.suggestNames(ALL))?.stopped).toEqual({
      reason: 'not-allowed',
      problem: 'consent-needed',
    });
    expect(provider.received).toEqual([]);
  });

  it('sends only recognized businesses, by name alone', async () => {
    settings.change({ enabled: true, geminiKey: 'fixture-key' });
    settings.change({ freeMerchantConsent: true });
    answerWith('Whole Foods Market');

    expect(await service.suggestNames(ALL)).toMatchObject({
      answers: {
        known: { kind: 'answer', value: 'Whole Foods Market' },
        unknown: { kind: 'skipped' },
        wording: { kind: 'skipped' },
        'own-transfer': { kind: 'skipped' },
      },
      stopped: null,
      provenance: { task: 'suggest-names' },
    });
    expect(sentItems()).toEqual([[{ item: 1, name: 'WHOLEFDS MKT' }]]);
    expect(JSON.stringify(provider.received)).not.toMatch(/PRIVATE|987/);
  });

  it('asks about every name once the owner turned that on', async () => {
    settings.change({ enabled: true, geminiKey: 'fixture-key' });
    settings.change({ freeMerchantConsent: true });
    settings.change({ sendAllNames: true });
    answerWith('Whole Foods Market', null, 'Blue Bottle Coffee');

    expect(await service.suggestNames(ALL)).toMatchObject({
      answers: {
        known: { kind: 'answer', value: 'Whole Foods Market' },
        unknown: { kind: 'abstained' },
        wording: { kind: 'answer', value: 'Blue Bottle Coffee' },
        'own-transfer': { kind: 'skipped' },
      },
      provenance: { task: 'suggest-any-names' },
    });
    expect(sentItems()[0].map(({ name }: { name: string }) => name)).toEqual([
      'WHOLEFDS MKT',
      'PNFIFF',
      'SQ *BLUE BTL',
    ]);
  });

  it.each([
    ['a link', 'Pay at https://example.com'],
    ['markup', '<b>Shop</b>'],
    ['a paragraph', 'A shop '.repeat(20)],
    ['no name at all', '***'],
    ['another type', 7],
  ])('refuses %s as a name', async (_what, name) => {
    settings.change({ enabled: true, geminiKey: 'fixture-key' });
    settings.change({ freeMerchantConsent: true });
    answerWith(name);
    const result = await service.suggestNames({ transactions: ['known'] });
    expect(result?.answers).toEqual({ known: { kind: 'invalid' } });
  });

  it.each([
    null,
    {},
    { transactions: 'known' },
    { transactions: [''] },
    { transactions: Array.from({ length: 101 }, (_, i) => `id-${i}`) },
  ])('refuses %j as a request', async raw => {
    expect(await service.suggestNames(raw)).toBeNull();
  });
});
