import { randomBytes } from 'node:crypto';

import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createVault } from '#plaid/vault';
import { addPerson, createOwnerTables } from '#profiles/testing';

import { MAX_WATCHLISTS, parseItemChange } from './models';
import { applyWatchlistSchema } from './schema';

import { createWatchlists } from './index';

// Invented lists, tickers and notes on a real SQLite database.
const vault = createVault(randomBytes(32));
let db: Database.Database;
let tick = 0;

function open(profileId = 'profile-a') {
  return createWatchlists(db, vault, profileId, {
    // A second apart, so the order they were made in is the order kept.
    now: () => new Date(Date.UTC(2026, 11, 20, 12, 0, tick++)),
  });
}

beforeEach(() => {
  db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  createOwnerTables(db);
  addPerson(db, 'user-a', 'profile-a');
  addPerson(db, 'user-b', 'profile-b');
  applyWatchlistSchema(db);
  tick = 0;
});
afterEach(() => db.close());

describe('watchlists', () => {
  it('keeps named lists of tickers, each once, with a note and a target', () => {
    const watchlists = open();
    const ideas = watchlists.saveList(null, 'Ideas');
    const income = watchlists.saveList(null, 'Income');
    const lmng = watchlists.addItem(ideas, 'LMNG', 'stock');
    watchlists.addItem(ideas, 'HDVX', 'etf');
    watchlists.addItem(income, 'LMNG', 'stock');

    watchlists.changeItem(
      lmng,
      parseItemChange({
        note: '  Cheap if margins hold.  ',
        target: { direction: 'below', price: '41.5' },
      }),
    );
    // Added again: found, and its note and target stay.
    expect(watchlists.addItem(ideas, 'LMNG', 'stock')).toBe(lmng);

    expect(watchlists.list()).toEqual([
      {
        id: ideas,
        name: 'Ideas',
        createdAt: '2026-12-20T12:00:00.000Z',
        items: [
          {
            id: lmng,
            symbol: 'LMNG',
            assetType: 'stock',
            note: 'Cheap if margins hold.',
            target: {
              direction: 'below',
              price: { code: 'USD', scale: 2, minor: '4150' },
            },
            addedAt: '2026-12-20T12:00:02.000Z',
          },
          expect.objectContaining({ symbol: 'HDVX', note: null, target: null }),
        ],
      },
      expect.objectContaining({
        id: income,
        name: 'Income',
        items: [expect.objectContaining({ symbol: 'LMNG' })],
      }),
    ]);
  });

  it('renames and removes lists, with their items', () => {
    const watchlists = open();
    const id = watchlists.saveList(null, 'Ideas');
    const item = watchlists.addItem(id, 'CGRX', 'mutual-fund');
    expect(watchlists.saveList(id, 'Later')).toBe(id);
    expect(watchlists.list()[0].name).toBe('Later');

    watchlists.removeItem(item);
    watchlists.removeItem(item);
    expect(watchlists.list()[0].items).toEqual([]);

    watchlists.addItem(id, 'CGRX', 'mutual-fund');
    watchlists.removeList(id);
    expect(watchlists.list()).toEqual([]);
    expect(
      db.prepare('SELECT COUNT(*) AS count FROM watchlist_items').get(),
    ).toEqual({ count: 0 });
    expect(() => watchlists.addItem(id, 'CGRX', null)).toThrow(
      'watchlist-not-found',
    );
  });

  it("never shows or changes another profile's lists", () => {
    const mine = open('profile-a');
    const theirs = open('profile-b');
    const id = mine.saveList(null, 'Ideas');
    const item = mine.addItem(id, 'LMNG', 'stock');

    expect(theirs.list()).toEqual([]);
    expect(() => theirs.addItem(id, 'HDVX', null)).toThrow(
      'watchlist-not-found',
    );
    expect(() => theirs.saveList(id, 'Mine now')).toThrow(
      'watchlist-not-found',
    );
    expect(() =>
      theirs.changeItem(item, parseItemChange({ note: 'x', target: null })),
    ).toThrow('watchlist-item-not-found');
    theirs.removeItem(item);
    theirs.removeList(id);
    expect(mine.list()).toEqual([
      expect.objectContaining({
        name: 'Ideas',
        items: [expect.objectContaining({ symbol: 'LMNG' })],
      }),
    ]);
  });

  it('seals names, tickers and notes', () => {
    const watchlists = open();
    const id = watchlists.saveList(null, 'Secret ideas');
    const item = watchlists.addItem(id, 'LMNG', 'stock');
    watchlists.changeItem(
      item,
      parseItemChange({ note: 'My thesis', target: null }),
    );
    const stored = JSON.stringify([
      db.prepare('SELECT * FROM watchlists').all(),
      db.prepare('SELECT * FROM watchlist_items').all(),
    ]);
    for (const text of ['Secret ideas', 'LMNG', 'My thesis', 'stock']) {
      expect(stored).not.toContain(text);
    }
    // A sealed item moved to another profile's row does not open.
    db.pragma('foreign_keys = OFF');
    db.prepare("UPDATE watchlists SET profile_id='profile-b'").run();
    expect(() => open('profile-b').list()).toThrow();
  });

  it('holds at most twenty lists', () => {
    const watchlists = open();
    for (let i = 0; i < MAX_WATCHLISTS; i++) {
      watchlists.saveList(null, `List ${i}`);
    }
    expect(() => watchlists.saveList(null, 'One more')).toThrow(
      'watchlist-limit',
    );
  });
});

describe('an item change', () => {
  it('keeps a target price exactly, to four places at most', () => {
    expect(
      parseItemChange({
        note: '',
        target: { direction: 'above', price: '$1,234.5678' },
      }),
    ).toEqual({
      note: null,
      target: {
        direction: 'above',
        price: { code: 'USD', scale: 4, minor: '12345678' },
      },
    });
    for (const price of ['0', '-3', '1.23456', 'ten', '1e3']) {
      expect(() =>
        parseItemChange({ note: null, target: { direction: 'below', price } }),
      ).toThrow('invalid-watchlist-target');
    }
    expect(() =>
      parseItemChange({ target: { direction: 'sideways', price: '1' } }),
    ).toThrow('invalid-watchlist-target');
    expect(() =>
      parseItemChange({ note: 'x'.repeat(2001), target: null }),
    ).toThrow('invalid-watchlist-note');
  });
});
