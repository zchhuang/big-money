import { randomBytes } from 'node:crypto';

import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';

import { getAccountDb } from '#account-db';
import { createVault } from '#plaid/vault';
import { createReadKey, removeReadKey } from '#read-keys/service';
import { validateSessionMiddleware } from '#util/middlewares';

import { createTradeOrders, createTradeOrdersRouter } from './index';

const vault = createVault(randomBytes(32));
// valid-token signs in as genericAdmin, valid-token-user as genericUser.
const OWNER = 'valid-token';
const OTHER = 'valid-token-user';

const order = {
  accountId: 'demo-brokerage',
  symbol: 'hdvx',
  assetType: 'etf',
  side: 'buy',
  size: { kind: 'amount', amount: '500' },
  type: 'market',
  limitPrice: null,
  stopPrice: null,
  trail: null,
  timeInForce: 'day',
  goodTill: null,
  status: 'planned',
  placedAt: null,
  brokerOrderId: null,
  rationale: 'Monthly buy.',
  notes: null,
  watchlistItemId: null,
};

function app(configured = true) {
  return express()
    .use(express.json())
    .use(
      '/trade-orders',
      createTradeOrdersRouter(profileId =>
        configured
          ? createTradeOrders(getAccountDb().db, vault, profileId)
          : null,
      ),
    );
}
function send(path: string, body: object = {}, token = OWNER) {
  return request(app())
    .post(`/trade-orders${path}`)
    .set('x-actual-token', token)
    .send(body);
}

afterEach(() => {
  getAccountDb().mutate('DELETE FROM trade_orders');
});

describe('trade orders API', () => {
  it('logs an order, changes it, and lists it for its profile only', async () => {
    const saved = await send('/save', { order });
    expect(saved.status).toBe(200);
    const { id } = saved.body.data;
    const changed = await send('/save', {
      id,
      order: { ...order, status: 'placed', brokerOrderId: 'c12abcd' },
    });
    expect(changed.status).toBe(200);

    const listed = await send('/list');
    expect(listed.headers['cache-control']).toBe('no-store');
    expect(listed.body.data).toEqual([
      expect.objectContaining({
        id,
        symbol: 'HDVX',
        status: 'placed',
        brokerOrderId: 'C12ABCD',
        size: {
          kind: 'amount',
          amount: { code: 'USD', scale: 2, minor: '50000' },
        },
        rationale: 'Monthly buy.',
        fillActivityIds: [],
      }),
    ]);
    expect((await send('/list', {}, OTHER)).body.data).toEqual([]);

    expect((await send('/remove', { id })).status).toBe(200);
    expect((await send('/list')).body.data).toEqual([]);
  });

  it('refuses what it cannot keep, with a reason', async () => {
    const bad = await send('/save', { order: { ...order, type: 'limit' } });
    expect(bad.status).toBe(400);
    expect(bad.body.reason).toBe('invalid-trade-order-limit');
    const missing = await send('/save', { id: 'not-an-order', order });
    expect(missing.status).toBe(404);
    expect(missing.body.reason).toBe('trade-order-not-found');
    const { id } = (await send('/save', { order })).body.data;
    const theirs = await send('/save', { id, order }, OTHER);
    expect(theirs.status).toBe(404);
  });

  it('says so without the server key', async () => {
    const res = await request(app(false))
      .post('/trade-orders/list')
      .set('x-actual-token', OWNER);
    expect(res.status).toBe(503);
    expect(res.body.reason).toBe('trade-orders-not-configured');
  });

  it('lets a read-only key list, and change nothing', async () => {
    const { id } = (await send('/save', { order })).body.data;
    const created = createReadKey('genericAdmin', 'Fixture assistant');
    if ('error' in created) throw new Error(created.error);
    const server = express()
      .use(express.json())
      .use('/trade-orders', validateSessionMiddleware)
      .use(
        '/trade-orders',
        createTradeOrdersRouter(profileId =>
          createTradeOrders(getAccountDb().db, vault, profileId),
        ),
      );
    try {
      const listed = await request(server)
        .post('/trade-orders/list')
        .set('x-actual-token', created.key);
      expect(listed.status).toBe(200);
      expect(listed.body.data).toEqual([expect.objectContaining({ id })]);
      const save = await request(server)
        .post('/trade-orders/save')
        .set('x-actual-token', created.key)
        .send({ order });
      expect(save.status).toBe(403);
      expect(save.body.reason).toBe('read-only-key');
    } finally {
      removeReadKey('genericAdmin', created.id);
    }
  });
});
