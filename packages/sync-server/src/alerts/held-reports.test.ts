import { randomBytes } from 'node:crypto';

import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createVault } from '#plaid/vault';
import { addPerson, createOwnerTables } from '#profiles/testing';

import { applyHeldReport, parseHeldReport } from './held-reports';
import { addAlertTables } from './schema';

import { createAlertSettings, createAlertStore } from './index';

// What the app reports bank sync holds back, on real storage. Invented names.
const vault = createVault(randomBytes(32));
const DAY = '2026-12-12';

let db: Database.Database;
beforeEach(() => {
  db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  createOwnerTables(db);
  addPerson(db, 'user-a', 'profile-a');
  addAlertTables(db);
});
afterEach(() => db.close());

function store() {
  return createAlertStore(db, vault, 'profile-a');
}

/** Sends a report as the app does, and answers how many alerts are news. */
function report(
  topics: string[],
  {
    day = DAY,
    at = `${day}T12:00:00Z`,
    budget = 'budget-1',
    count = 1,
  }: { day?: string; at?: string; budget?: string; count?: number } = {},
) {
  const now = Date.parse(at);
  const parsed = parseHeldReport(
    {
      today: day,
      held: topics.map(topic => ({
        topic,
        accountName: 'Fixture Checking',
        count,
      })),
    },
    now,
  );
  if (!parsed) throw new Error('refused');
  return applyHeldReport(store(), budget, 'user-a', parsed, now).length;
}

function inbox() {
  return store().list('user-a', Date.parse(`${DAY}T13:00:00Z`));
}
function shown() {
  return inbox().alerts.map(({ state, payload }) =>
    'accountNames' in payload
      ? [payload.count, state === 'open' ? 'open' : payload.ended]
      : [],
  );
}

describe('held reports', () => {
  it('shows what a budget holds already without telling it', () => {
    expect(report(['a'])).toBe(0);
    expect(shown()).toEqual([[1, 'open']]);
    expect(inbox().unread).toBe(0);
    expect(report(['a', 'b'], { at: `${DAY}T12:05:00Z` })).toBe(1);
    expect(shown()).toEqual([[2, 'open']]);
    expect(inbox().unread).toBe(1);
  });

  it('is one alert, told again only when something new is held back', () => {
    report([]);
    expect(report(['a', 'b'])).toBe(1);
    store().markRead(
      'user-a',
      inbox().alerts.map(({ id }) => id),
      Date.parse(`${DAY}T12:00:00Z`),
    );
    expect(report(['a'])).toBe(0);
    expect(inbox()).toMatchObject({ unread: 0, alerts: [{ isRead: true }] });
    expect(report([])).toBe(0);
    expect(shown()).toEqual([[1, 'settled']]);
    // Back again: known already.
    expect(report(['b'])).toBe(0);
    expect(shown()).toEqual([[1, 'open']]);
    expect(report(['b', 'c'])).toBe(1);
  });

  it('counts what one topic stands for, and is not news when it grows', () => {
    report([]);
    expect(report(['closed:old'], { count: 2 })).toBe(1);
    expect(report(['closed:old'], { count: 3 })).toBe(0);
    expect(shown()).toEqual([[3, 'open']]);
  });

  it('leaves another budget alone, and ignores a device a day behind', () => {
    report([]);
    report(['a']);
    report([], { budget: 'budget-2' });
    expect(report(['z'], { budget: 'budget-2' })).toBe(1);
    expect(shown()).toHaveLength(2);
    report([], { day: '2026-12-11', at: `${DAY}T10:00:00Z` });
    expect(shown()).toEqual([
      [1, 'open'],
      [1, 'open'],
    ]);
  });

  it('ends when turned off, and does not tell what came meanwhile', () => {
    const settings = createAlertSettings(db, vault, 'profile-a', () => []);
    const turn = (enabled: boolean) =>
      settings.change(
        'user-a',
        { profile: { 'held.attention': { enabled } } },
        Date.parse(`${DAY}T12:10:00Z`),
      );
    report([]);
    report(['a']);
    expect(turn(false).profile['held.attention']).toEqual({ enabled: false });
    expect(shown()).toEqual([[1, 'turned-off']]);
    expect(report(['a', 'b'], { at: `${DAY}T12:20:00Z` })).toBe(0);
    expect(shown()).toEqual([[1, 'turned-off']]);
    turn(true);
    expect(report(['a', 'b'], { at: `${DAY}T12:30:00Z` })).toBe(0);
    expect(shown()).toEqual([[2, 'open']]);
    expect(report(['a', 'b', 'c'], { at: `${DAY}T12:40:00Z` })).toBe(1);
  });

  it('keeps names and ids out of the plain columns', () => {
    report([]);
    report(['txn-secret']);
    const stored = JSON.stringify(db.prepare('SELECT * FROM alerts').all());
    expect(stored).not.toMatch(/txn-secret|Checking|budget-1/);
  });

  it('refuses what is not a report of today', () => {
    const now = Date.parse(`${DAY}T12:00:00Z`);
    const entry = { topic: 'a', accountName: null, count: 1 };
    const parse = (patch: object) =>
      parseHeldReport({ today: DAY, held: [entry], ...patch }, now);
    expect(parse({})).not.toBeNull();
    for (const patch of [
      { today: '2027-01-12' },
      { held: {} },
      { held: [entry, entry] },
      { held: [{ ...entry, count: 0 }] },
      { held: [{ ...entry, topic: 'two words' }] },
      { held: [{ ...entry, accountName: 1 }] },
    ]) {
      expect(parse(patch)).toBeNull();
    }
  });
});
