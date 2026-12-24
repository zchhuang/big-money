import { randomBytes } from 'node:crypto';

import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';

import { getAccountDb } from '#account-db';
import { createVault } from '#plaid/vault';
import { createReadKey, removeReadKey } from '#read-keys/service';
import { validateSessionMiddleware } from '#util/middlewares';

import { createWatchlists, createWatchlistsRouter } from './index';

const vault = createVault(randomBytes(32));
// valid-token signs in as genericAdmin, valid-token-user as genericUser.
const OWNER = 'valid-token';
const OTHER = 'valid-token-user';

function app(configured = true) {
  return express()
    .use(express.json())
    .use(
      '/watchlists',
      createWatchlistsRouter(profileId =>
        configured
          ? createWatchlists(getAccountDb().db, vault, profileId)
          : null,
      ),
    );
}
function send(path: string, body: object = {}, token = OWNER) {
  return request(app())
    .post(`/watchlists${path}`)
    .set('x-actual-token', token)
    .send(body);
}

afterEach(() => {
  getAccountDb().mutate('DELETE FROM watchlists');
});

describe('watchlists API', () => {
  it('makes a list, adds a ticker, and keeps its note and target', async () => {
    const saved = await send('/save', { name: 'Ideas' });
    expect(saved.status).toBe(200);
    const watchlistId = saved.body.data.id;
    const added = await send('/items/add', {
      watchlistId,
      symbol: 'lmng',
      assetType: 'stock',
    });
    expect(added.status).toBe(200);
    const changed = await send('/items/change', {
      id: added.body.data.id,
      change: {
        note: 'Watch the margins.',
        target: { direction: 'below', price: '40' },
      },
    });
    expect(changed.status).toBe(200);

    const listed = await send('/list');
    expect(listed.headers['cache-control']).toBe('no-store');
    expect(listed.body.data).toEqual([
      expect.objectContaining({
        name: 'Ideas',
        items: [
          expect.objectContaining({
            symbol: 'LMNG',
            note: 'Watch the margins.',
            target: {
              direction: 'below',
              price: { code: 'USD', scale: 2, minor: '4000' },
            },
          }),
        ],
      }),
    ]);
    // Another person sees none of it.
    expect((await send('/list', {}, OTHER)).body.data).toEqual([]);
  });

  it('refuses what it cannot keep, with a reason', async () => {
    expect((await send('/save', { name: ' ' })).body).toEqual({
      status: 'error',
      reason: 'invalid-watchlist-name',
    });
    const { id } = (await send('/save', { name: 'Ideas' })).body.data;
    const bad = await send('/items/add', { watchlistId: id, symbol: 'no way' });
    expect(bad.status).toBe(400);
    expect(bad.body.reason).toBe('invalid-watchlist-symbol');
    const missing = await send('/items/add', {
      watchlistId: 'not-a-list',
      symbol: 'LMNG',
    });
    expect(missing.status).toBe(404);
    expect(missing.body.reason).toBe('watchlist-not-found');
    const theirs = await send(
      '/items/add',
      { watchlistId: id, symbol: 'LMNG' },
      OTHER,
    );
    expect(theirs.status).toBe(404);
  });

  it('says so without the server key', async () => {
    const res = await request(app(false))
      .post('/watchlists/list')
      .set('x-actual-token', OWNER);
    expect(res.status).toBe(503);
    expect(res.body.reason).toBe('watchlists-not-configured');
  });

  it('lets a read-only key list, and change nothing', async () => {
    const { id } = (await send('/save', { name: 'Ideas' })).body.data;
    const created = createReadKey('genericAdmin', 'Fixture assistant');
    if ('error' in created) throw new Error(created.error);
    // The server's own session check, which reads READ_KEY_ROUTES.
    const server = express()
      .use(express.json())
      .use('/watchlists', validateSessionMiddleware)
      .use(
        '/watchlists',
        createWatchlistsRouter(profileId =>
          createWatchlists(getAccountDb().db, vault, profileId),
        ),
      );
    try {
      const listed = await request(server)
        .post('/watchlists/list')
        .set('x-actual-token', created.key);
      expect(listed.status).toBe(200);
      expect(listed.body.data).toEqual([
        expect.objectContaining({ id, name: 'Ideas' }),
      ]);
      const add = await request(server)
        .post('/watchlists/items/add')
        .set('x-actual-token', created.key)
        .send({ watchlistId: id, symbol: 'LMNG' });
      expect(add.status).toBe(403);
      expect(add.body.reason).toBe('read-only-key');
    } finally {
      removeReadKey('genericAdmin', created.id);
    }
  });
});
