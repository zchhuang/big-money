import { randomBytes } from 'node:crypto';

import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createVault } from '#plaid/vault';
import { addPerson, createOwnerTables } from '#profiles/testing';

import { parseOrderDraft } from './models';
import { createTradeOrderRepository } from './repository';
import { applyTradeOrderSchema } from './schema';

import { createTradeOrders } from './index';

// Invented accounts, tickers and reasons on a real SQLite database.
const vault = createVault(randomBytes(32));
let db: Database.Database;
let clock = Date.UTC(2026, 11, 21, 15, 0, 0);

function open(profileId = 'profile-a') {
  return createTradeOrders(db, vault, profileId, {
    now: () => new Date(clock),
  });
}
function order(change: object = {}) {
  return parseOrderDraft({
    accountId: 'demo-brokerage',
    symbol: 'LMNG',
    assetType: 'stock',
    side: 'buy',
    size: { kind: 'shares', quantity: '10' },
    type: 'limit',
    limitPrice: '41.50',
    stopPrice: null,
    trail: null,
    timeInForce: 'day',
    goodTill: null,
    status: 'planned',
    placedAt: null,
    brokerOrderId: null,
    rationale: 'Cheap if margins hold.',
    notes: null,
    watchlistItemId: 'item-1',
    ...change,
  });
}

beforeEach(() => {
  db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  createOwnerTables(db);
  addPerson(db, 'user-a', 'profile-a');
  addPerson(db, 'user-b', 'profile-b');
  applyTradeOrderSchema(db);
  clock = Date.UTC(2026, 11, 21, 15, 0, 0);
});
afterEach(() => db.close());

describe('the trade log', () => {
  it('keeps a planned order, then the time it was placed', () => {
    const orders = open();
    const id = orders.save(null, order());
    expect(orders.list()).toEqual([
      {
        ...order(),
        id,
        status: 'planned',
        placedAt: null,
        fillActivityIds: [],
        createdAt: '2026-12-21T15:00:00.000Z',
        updatedAt: '2026-12-21T15:00:00.000Z',
        isLikelyExpired: false,
      },
    ]);

    // Placed at the broker ten minutes later, with its order number.
    clock += 10 * 60_000;
    orders.save(id, order({ status: 'placed', brokerOrderId: 'C12ABCD' }));
    expect(orders.list()[0]).toMatchObject({
      status: 'placed',
      placedAt: '2026-12-21T15:10:00.000Z',
      brokerOrderId: 'C12ABCD',
      createdAt: '2026-12-21T15:00:00.000Z',
      updatedAt: '2026-12-21T15:10:00.000Z',
    });
    // Saved again later: the time it was placed stays.
    clock += 60_000;
    orders.save(id, order({ status: 'placed', notes: 'Watching it.' }));
    expect(orders.list()[0].placedAt).toBe('2026-12-21T15:10:00.000Z');

    // A day order still placed after the close: most likely expired.
    clock = Date.UTC(2026, 11, 21, 21, 30);
    expect(orders.list()[0].isLikelyExpired).toBe(true);
    orders.save(id, order({ status: 'cancelled' }));
    expect(orders.list()[0]).toMatchObject({
      status: 'cancelled',
      placedAt: '2026-12-21T15:10:00.000Z',
      isLikelyExpired: false,
    });
  });

  it('lists the order logged last first, and removes one', () => {
    const orders = open();
    const first = orders.save(null, order());
    clock += 1000;
    const second = orders.save(
      null,
      order({
        side: 'sell',
        status: 'placed',
        placedAt: '2026-12-21T14:45:00Z',
      }),
    );
    expect(orders.list().map(entry => entry.id)).toEqual([second, first]);
    expect(orders.list()[0].placedAt).toBe('2026-12-21T14:45:00.000Z');
    orders.remove(first);
    orders.remove(first);
    expect(orders.list().map(entry => entry.id)).toEqual([second]);
    expect(() => orders.save(first, order())).toThrow('trade-order-not-found');
  });

  it('keeps the status a fill gave an order, and its fills', () => {
    const orders = open();
    const id = orders.save(null, order({ status: 'placed' }));
    // As plan step 8 will: the broker's activity filled it.
    const sealed = orders.list()[0];
    createTradeOrderRepository(db, vault, 'profile-a').save(
      id,
      {
        ...order({ status: 'placed' }),
        status: 'filled',
        placedAt: sealed.placedAt,
        fillActivityIds: ['activity-1'],
        updatedAt: sealed.updatedAt,
      },
      sealed.createdAt,
    );
    orders.save(id, order({ status: 'cancelled', notes: 'Filled at 41.20.' }));
    expect(orders.list()[0]).toMatchObject({
      status: 'filled',
      fillActivityIds: ['activity-1'],
      notes: 'Filled at 41.20.',
    });
  });

  it("never shows or changes another profile's orders", () => {
    const mine = open('profile-a');
    const theirs = open('profile-b');
    const id = mine.save(null, order());
    expect(theirs.list()).toEqual([]);
    expect(() => theirs.save(id, order({ notes: 'Mine now' }))).toThrow(
      'trade-order-not-found',
    );
    theirs.remove(id);
    expect(mine.list()).toHaveLength(1);
  });

  it('seals what the person entered', () => {
    const orders = open();
    orders.save(
      null,
      order({ brokerOrderId: 'C99ZZZZ', notes: 'My own note' }),
    );
    const stored = JSON.stringify(
      db.prepare('SELECT * FROM trade_orders').all(),
    );
    for (const text of [
      'LMNG',
      'demo-brokerage',
      'Cheap if margins hold.',
      'My own note',
      'C99ZZZZ',
      '4150',
    ]) {
      expect(stored).not.toContain(text);
    }
    // A sealed order moved to another profile's row does not open.
    db.pragma('foreign_keys = OFF');
    db.prepare("UPDATE trade_orders SET profile_id='profile-b'").run();
    expect(() => open('profile-b').list()).toThrow();
  });
});
