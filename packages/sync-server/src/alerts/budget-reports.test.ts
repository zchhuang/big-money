import { randomBytes } from 'node:crypto';

import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createVault } from '#plaid/vault';
import { addPerson, createOwnerTables } from '#profiles/testing';

import {
  applyBudgetReport,
  parseBudgetReport,
  readEndedBudgetMonths,
} from './budget-reports';
import { addAlertTables } from './schema';

import { createAlertSettings, createAlertStore } from './index';

// What the app reports of a budget, on real storage. Invented figures only.
const vault = createVault(randomBytes(32));
const NOON = 'T12:00:00Z';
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

type Level = 'close' | 'over';
function crossing(id: string | null, level: Level) {
  return {
    categoryId: id,
    name: id && `Fixture ${id}`,
    level,
    spent: level === 'close' ? 45000 : 51000,
    limit: 50000,
    due: 0,
  };
}

/** Sends a report as the app does, and answers how many alerts are news. */
function report(
  crossings: Record<string, Level>,
  {
    day = DAY,
    at,
    budget = 'budget-1',
  }: Partial<{
    day: string;
    at: string;
    budget: string;
  }> = {},
) {
  const now = Date.parse(at ?? `${day}${NOON}`);
  const parsed = parseBudgetReport(
    {
      today: day,
      currency: { code: 'USD', scale: 2 },
      crossings: Object.entries(crossings).map(([id, level]) =>
        crossing(id === 'month' ? null : id, level),
      ),
    },
    now,
  );
  if (!parsed) throw new Error('refused');
  return applyBudgetReport(store(), budget, 'user-a', parsed, now).length;
}

function inbox(at = `${DAY}T13:00:00Z`) {
  return store().list('user-a', Date.parse(at));
}
function shown(at?: string) {
  return inbox(at)
    .alerts.map(({ state, payload }) =>
      'budgetId' in payload
        ? [
            payload.categoryId ?? 'month',
            payload.level,
            state === 'open' ? 'open' : payload.ended,
          ]
        : [],
    )
    .sort((a, b) => String(a).localeCompare(String(b)));
}

describe('budget reports', () => {
  it('shows what an existing budget has already crossed without telling it', () => {
    expect(report({ food: 'over', fun: 'close', month: 'close' })).toBe(0);
    expect(shown()).toEqual([
      ['food', 'over', 'open'],
      ['fun', 'close', 'open'],
      ['month', 'close', 'open'],
    ]);
    expect(inbox().unread).toBe(0);
    // From then on, what is new is told.
    expect(
      report(
        { food: 'over', fun: 'over', month: 'close', gas: 'close' },
        { at: `${DAY}T12:05:00Z` },
      ),
    ).toBe(2);
    expect(inbox().unread).toBe(2);
  });

  it('tells each level once, whatever comes back down in between', () => {
    report({});
    expect(report({ food: 'close' })).toBe(1);
    expect(report({ food: 'close' })).toBe(0);
    expect(report({ food: 'over' })).toBe(1);
    // A refund, and money spent again.
    expect(report({ food: 'close' })).toBe(0);
    expect(shown()).toEqual([['food', 'close', 'open']]);
    expect(report({})).toBe(0);
    expect(shown()).toEqual([['food', 'close', 'within']]);
    expect(report({ food: 'close' })).toBe(0);
    expect(report({ food: 'over' })).toBe(0);
    expect(shown()).toEqual([['food', 'over', 'open']]);
    expect(inbox().alerts).toHaveLength(1);
  });

  it('keeps a dismissed alert dismissed when it comes back, until it is over', () => {
    report({});
    report({ food: 'close' });
    const [{ id }] = inbox().alerts;
    store().dismiss('user-a', [id], Date.parse(`${DAY}T12:30:00Z`));
    report({}, { at: `${DAY}T12:40:00Z` });
    report({ food: 'close' }, { at: `${DAY}T12:41:00Z` });
    expect(inbox().alerts[0]).toMatchObject({
      state: 'open',
      isDismissed: true,
    });
    report({ food: 'over' }, { at: `${DAY}T12:50:00Z` });
    expect(inbox().alerts[0].isDismissed).toBe(false);
  });

  it('starts over in a new month', () => {
    report({});
    expect(report({ food: 'over' })).toBe(1);
    expect(report({ food: 'close' }, { day: '2027-01-02' })).toBe(1);
    expect(shown('2027-01-02T13:00:00Z')).toEqual([
      ['food', 'close', 'open'],
      ['food', 'over', 'month-over'],
    ]);
    // A device still in the old month changes nothing.
    expect(
      report(
        { fun: 'over' },
        { day: '2026-12-31', at: '2027-01-01T06:00:00Z' },
      ),
    ).toBe(0);
  });

  it('ends a month that is over with no app open, once it is everywhere', () => {
    report({});
    report({ food: 'over' }, { day: '2026-12-31' });
    const ended = (at: string) =>
      readEndedBudgetMonths(store(), Date.parse(at));
    expect(ended('2027-01-01T11:00:00Z')).toEqual([]);
    const at = '2027-01-02T01:00:00Z';
    const [over] = ended(at);
    expect(store().apply(over, Date.parse(at)).surfaced).toEqual([]);
    expect(shown(at)).toEqual([['food', 'over', 'month-over']]);
  });

  it('leaves the alerts of another budget alone', () => {
    report({});
    report({ food: 'close' });
    expect(report({ rent: 'over' }, { budget: 'budget-2' })).toBe(0);
    expect(shown()).toEqual([
      ['food', 'close', 'open'],
      ['rent', 'over', 'open'],
    ]);
  });

  it('ends them when turned off, and does not tell what was crossed meanwhile', () => {
    const now = Date.parse(`${DAY}T12:10:00Z`);
    const settings = createAlertSettings(db, vault, 'profile-a', () => []);
    const set = (change: object) =>
      settings.change('user-a', { profile: { 'budget.limit': change } }, now);
    report({});
    report({ food: 'close' });
    set({ close: null, over: null });
    expect(shown()).toEqual([['food', 'close', 'turned-off']]);
    expect(report({ food: 'over' }, { at: `${DAY}T12:20:00Z` })).toBe(0);
    set({ over: 100 });
    expect(
      report({ food: 'over', fun: 'over' }, { at: `${DAY}T12:30:00Z` }),
    ).toBe(0);
    expect(
      report({ fun: 'over', gas: 'over' }, { at: `${DAY}T12:40:00Z` }),
    ).toBe(1);
  });

  it('keeps names, amounts and ids out of the plain columns', () => {
    report({});
    report({ food: 'over' });
    const stored = JSON.stringify(db.prepare('SELECT * FROM alerts').all());
    expect(stored).not.toMatch(/food|budget-1|51000/);
  });

  it('refuses what is not a report of today', () => {
    const now = Date.parse(`${DAY}${NOON}`);
    const good = {
      today: DAY,
      currency: { code: 'USD', scale: 2 },
      crossings: [crossing('food', 'close')],
    };
    const parse = (patch: object) =>
      parseBudgetReport({ ...good, ...patch }, now);
    expect(parse({})).not.toBeNull();
    expect(parse({ today: '2026-12-13' })).not.toBeNull();
    for (const patch of [
      { today: '2027-01-12' },
      { today: 'today' },
      { today: '2026-13-45' },
      { currency: { code: 'dollars', scale: 2 } },
      { crossings: {} },
      { crossings: [{ ...crossing('food', 'close'), spent: 1.5 }] },
      { crossings: [{ ...crossing('food', 'close'), level: 'near' }] },
      { crossings: [{ ...crossing('food', 'close'), name: null }] },
      { crossings: [crossing('food', 'close'), crossing('food', 'over')] },
    ]) {
      expect(parse(patch)).toBeNull();
    }
  });
});
