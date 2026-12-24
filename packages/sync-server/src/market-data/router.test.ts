import express from 'express';
import request from 'supertest';

import { getAccountDb } from '#account-db';
import { readEncryptionKey } from '#plaid/user-ownership-migration';
import { createProfileSecrets } from '#profiles/secrets';
import { profileOf, withConnectorSecretsKey } from '#profiles/secrets-testing';
import { createReadKey, removeReadKey } from '#read-keys/service';

import { createDemoMarketProvider } from './demo';
import { createMarketDataRepository } from './repository';
import { fakeFetch, fixtureBar, json, usd } from './testing';

import { createMarketDataRouter, createMarketDataRuntime } from './index';

// The routes on the server's own account database, with an invented
// provider behind a fake fetch. genericAdmin (valid-token) and genericUser
// (valid-token-user) each have a profile of their own.
withConnectorSecretsKey();
const OWNER = 'valid-token';
const OTHER = 'valid-token-user';
const KEY = 'fixture-tiingo-key-0001';

let answer: (url: URL) => Response;
const provider = fakeFetch(url => answer(url));
const changes: [string, boolean][] = [];

function clear() {
  getAccountDb().mutate('DELETE FROM market_daily_bars');
  getAccountDb().mutate('DELETE FROM market_quotes');
  getAccountDb().mutate('DELETE FROM market_instruments');
}
beforeEach(() => {
  clear();
  provider.seen.length = 0;
  changes.length = 0;
  answer = () => json([]);
});
afterEach(clear);

function marketDataRouter() {
  return createMarketDataRouter({
    runtime: () => {
      const key = readEncryptionKey();
      if (!key) return null;
      return createMarketDataRuntime({
        db: getAccountDb().db,
        secrets: () => createProfileSecrets(getAccountDb().db, key),
        fetch: provider.fetch,
      });
    },
    onTiingoKeyChanged: (profileId, hasKey) =>
      changes.push([profileId, hasKey]),
  });
}
const app = express().use(express.json()).use(marketDataRouter());
// Where the server mounts it: a read-only key opens listed paths only.
const server = express()
  .use(express.json())
  .use('/market-data', marketDataRouter());

function settings(token: string) {
  return request(app).get('/settings').set('x-actual-token', token);
}
function change(token: string, body: object) {
  return request(app)
    .patch('/settings')
    .set('x-actual-token', token)
    .send(body);
}
function search(token: string, query: string) {
  return request(app)
    .post('/search')
    .set('x-actual-token', token)
    .send({ query });
}

describe('the market-data routes', () => {
  it('need a session', async () => {
    for (const res of [
      await request(app).get('/settings'),
      await request(app).post('/search').send({ query: 'fix' }),
      await request(app)
        .post('/quote')
        .send({ symbols: ['FIXA'] }),
      await request(app).post('/history').send({ symbol: 'FIXA' }),
    ]) {
      expect(res.status).toBe(401);
    }
    expect(provider.seen).toEqual([]);
  });

  it("keep each profile's key sealed and its own, never sending it back", async () => {
    expect((await settings(OWNER)).body.data).toEqual({
      hasTiingoKey: false,
      hasAlphaVantageKey: false,
    });
    const saved = await change(OWNER, { tiingoKey: ` ${KEY} ` });
    expect(saved.status).toBe(200);
    expect(saved.body.data).toEqual({
      hasTiingoKey: true,
      hasAlphaVantageKey: false,
    });
    expect(JSON.stringify(saved.body)).not.toContain(KEY);
    expect(changes).toEqual([[profileOf('genericAdmin'), true]]);

    // Sealed in profile_secrets under the owner's profile only.
    const stored: { value: string } | undefined = getAccountDb()
      .db.prepare(
        "SELECT value FROM profile_secrets WHERE profile_id = ? AND name = 'tiingo_apiKey'",
      )
      .get(profileOf('genericAdmin'));
    expect(stored?.value).toBeTruthy();
    expect(stored?.value).not.toContain(KEY);
    expect((await settings(OTHER)).body.data.hasTiingoKey).toBe(false);

    // The other person has no key, so nothing is asked with the owner's.
    const refused = await search(OTHER, 'fixture');
    expect(refused.status).toBe(409);
    expect(refused.body.reason).toBe('market-data-no-key');
    expect(provider.seen).toEqual([]);

    answer = () =>
      json([
        {
          ticker: 'FIXA',
          name: 'Fixture A Corp',
          assetType: 'Stock',
          isActive: true,
        },
      ]);
    const found = await search(OWNER, 'fixture');
    expect(found.body.data).toEqual({
      instruments: [
        {
          symbol: 'FIXA',
          name: 'Fixture A Corp',
          assetType: 'stock',
          exchange: null,
          isActive: true,
        },
      ],
      source: 'tiingo',
    });
    expect(provider.seen[0].headers.authorization).toBe(`Token ${KEY}`);

    const removed = await change(OWNER, { tiingoKey: null });
    expect(removed.body.data.hasTiingoKey).toBe(false);
    expect(changes.at(-1)).toEqual([profileOf('genericAdmin'), false]);
  });

  it('refuse a bad key, symbol or range before asking anyone', async () => {
    await change(OWNER, { tiingoKey: KEY });
    for (const [res, reason] of [
      [
        await change(OWNER, { tiingoKey: 'two words' }),
        'market-data-invalid-key',
      ],
      [await change(OWNER, { tiingoKey: 42 }), 'market-data-invalid-key'],
      [
        await request(app)
          .post('/quote')
          .set('x-actual-token', OWNER)
          .send({ symbols: ['not a ticker'] }),
        'market-data-invalid',
      ],
      [
        await request(app)
          .post('/history')
          .set('x-actual-token', OWNER)
          .send({ symbol: 'FIXA', range: '2w' }),
        'market-data-invalid',
      ],
      [
        await request(app)
          .post('/intraday')
          .set('x-actual-token', OWNER)
          .send({ symbol: 'FIXA', range: '1w' }),
        'market-data-invalid',
      ],
      [
        await request(app)
          .post('/intraday')
          .set('x-actual-token', OWNER)
          .send({ symbol: 'FIXA', range: '1d', maxAgeMinutes: 1440 }),
        'market-data-invalid',
      ],
    ] as const) {
      expect(res.status).toBe(400);
      expect(res.body.reason).toBe(reason);
    }
    expect(provider.seen).toEqual([]);
    await change(OWNER, { tiingoKey: null });
  });

  it("pass on Tiingo's 429 with when to try again", async () => {
    await change(OWNER, { tiingoKey: KEY });
    answer = () => json({ detail: 'fixture' }, 429, { 'Retry-After': '90' });
    const res = await request(app)
      .post('/history')
      .set('x-actual-token', OWNER)
      .send({ symbol: 'FIXA', range: '1y' });
    expect(res.status).toBe(429);
    expect(res.body.reason).toBe('market-data-rate-limited');
    expect(res.headers['retry-after']).toBe('90');
    await change(OWNER, { tiingoKey: null });
  });

  it("say when the key's plan has no intraday prices", async () => {
    await change(OWNER, { tiingoKey: KEY });
    answer = () => json({ detail: 'fixture' }, 403);
    const res = await request(app)
      .post('/intraday')
      .set('x-actual-token', OWNER)
      .send({ symbol: 'FIXA', range: '1d' });
    expect(res.status).toBe(502);
    expect(res.body.reason).toBe('market-data-plan-refused');
    expect(provider.seen.map(({ url }) => url.pathname)).toEqual([
      '/iex/FIXA/prices',
    ]);
    await change(OWNER, { tiingoKey: null });
  });

  it('let a read-only key read stored prices, asking no provider and changing nothing', async () => {
    await change(OWNER, { tiingoKey: KEY });
    const repository = createMarketDataRepository(getAccountDb().db);
    repository.describeInstruments(
      [
        {
          symbol: 'FIXA',
          name: 'Fixture A Corp',
          assetType: 'etf',
          exchange: 'NYSE',
          isActive: true,
        },
      ],
      0,
    );
    repository.saveBars(
      'FIXA',
      [fixtureBar('2026-12-14', '100'), fixtureBar('2026-12-16', '102')],
      { historyStart: '2026-12-14', checkedAt: 0 },
    );
    const created = createReadKey('genericAdmin', 'Fixture assistant');
    if ('error' in created) throw new Error(created.error);
    const key = created.key;
    try {
      const history = await request(server)
        .post('/market-data/history')
        .set('x-actual-token', key)
        .send({ symbol: 'fixa', range: 'max', refresh: true });
      expect(history.status).toBe(200);
      expect(history.body.data).toMatchObject({
        storedOnly: true,
        through: '2026-12-16',
        missingDays: ['2026-12-15'],
        summary: { totalReturnPct: 2, last: { close: usd('102') } },
      });

      const found = await request(server)
        .post('/market-data/search')
        .set('x-actual-token', key)
        .send({ query: 'fixture a' });
      expect(found.body.data).toEqual({
        instruments: [expect.objectContaining({ symbol: 'FIXA' })],
        source: 'stored',
      });

      const unknown = await request(server)
        .post('/market-data/history')
        .set('x-actual-token', key)
        .send({ symbol: 'NOPE' });
      expect(unknown.status).toBe(404);
      expect(unknown.body.reason).toBe('market-data-not-stored');
      expect(provider.seen).toEqual([]);

      // Everything else stays shut: keys, quotes (which store what they get).
      for (const res of [
        await request(server)
          .patch('/market-data/settings')
          .set('x-actual-token', key)
          .send({ tiingoKey: null }),
        await request(server)
          .get('/market-data/settings')
          .set('x-actual-token', key),
        await request(server)
          .post('/market-data/quote')
          .set('x-actual-token', key)
          .send({ symbols: ['FIXA'] }),
        await request(server)
          .post('/market-data/intraday')
          .set('x-actual-token', key)
          .send({ symbol: 'FIXA', range: '1d' }),
      ]) {
        expect(res.status).toBe(403);
        expect(res.body.reason).toBe('read-only-key');
      }
      expect((await settings(OWNER)).body.data.hasTiingoKey).toBe(true);
    } finally {
      removeReadKey('genericAdmin', created.id);
      await change(OWNER, { tiingoKey: null });
    }
  });
});

describe('the demo market data of development servers', () => {
  const demo = express()
    .use(express.json())
    .use(
      createMarketDataRouter({
        runtime: () =>
          createMarketDataRuntime({
            db: getAccountDb().db,
            secrets: () => null,
            fetch: provider.fetch,
            fixture: createDemoMarketProvider(),
          }),
        onTiingoKeyChanged: () => undefined,
      }),
    );

  it('answers for Tiingo with no key and no request, ending on the demo broker closes', async () => {
    const settingsRes = await request(demo)
      .get('/settings')
      .set('x-actual-token', OWNER);
    expect(settingsRes.body.data.hasTiingoKey).toBe(true);
    const res = await request(demo)
      .post('/history')
      .set('x-actual-token', OWNER)
      .send({ symbol: 'HTMX', range: 'max', interval: 'monthly' });
    expect(res.status).toBe(200);
    const history = res.body.data;
    expect(history.historyStart).toBe('2019-01-02');
    // demo.ts: HTMX closes at 284.16 on its last day, after 282.91.
    expect(history.through).toBe('2026-12-10');
    expect(history.summary.last.close).toEqual(usd('284.16'));
    // A fund's dividends make its total return beat its price return.
    expect(history.summary.totalReturnPct).toBeGreaterThan(
      history.summary.priceReturnPct,
    );
    expect(provider.seen).toEqual([]);
  });

  it('finds tickers the demo does not hold, and draws its last sessions', async () => {
    const found = await request(demo)
      .post('/search')
      .set('x-actual-token', OWNER)
      .send({ query: 'calder' });
    expect(
      found.body.data.instruments.map(
        ({ symbol, assetType }: { symbol: string; assetType: string }) => [
          symbol,
          assetType,
        ],
      ),
    ).toEqual([
      ['CBAX', 'mutual-fund'],
      ['CGRX', 'mutual-fund'],
    ]);

    const day = await request(demo)
      .post('/intraday')
      .set('x-actual-token', OWNER)
      .send({ symbol: 'HTMX', range: '1d' });
    expect(day.status).toBe(200);
    expect(day.body.data.sessions).toEqual([
      {
        day: '2026-12-10',
        opensAt: '2026-12-10T14:30:00.000Z',
        closesAt: '2026-12-10T21:00:00.000Z',
      },
    ]);
    expect(day.body.data.bars).toHaveLength(78);
    // Its last bar is the day's close, measured from the close before.
    expect(day.body.data.bars.at(-1).close).toEqual(usd('284.16'));
    expect(day.body.data.previousClose).toEqual(usd('282.91'));
    const week = await request(demo)
      .post('/intraday')
      .set('x-actual-token', OWNER)
      .send({ symbol: 'HTMX', range: '5d' });
    expect(week.body.data.sessions).toHaveLength(5);
    expect(week.body.data.bars).toHaveLength(5 * 13);

    const fund = await request(demo)
      .post('/intraday')
      .set('x-actual-token', OWNER)
      .send({ symbol: 'CGRX', range: '1d' });
    expect(fund.status).toBe(404);
    expect(fund.body.reason).toBe('market-data-no-intraday');
    expect(provider.seen).toEqual([]);
  });
});
