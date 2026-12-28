import { randomBytes } from 'node:crypto';

import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createVault } from '#plaid/vault';
import { addPerson, createOwnerTables } from '#profiles/testing';

import { applyBillReport, parseBillReport } from './bill-reports';
import { addAlertTables } from './schema';

import { createAlertSettings, createAlertStore } from './index';

// What the app reports of a budget's bills, on real storage. Invented figures.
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

type Reason = 'low' | 'overdue';
function bill(scheduleId: string, reason: Reason, date = '2026-12-14') {
  return {
    scheduleId,
    date,
    name: `Fixture ${scheduleId}`,
    reason,
    amount: 120000,
    isAbout: false,
    accountName: 'Fixture Checking',
    short: reason === 'low' ? 80000 : null,
  };
}

/** Sends a report as the app does, and answers how many alerts are news. */
function report(
  bills: ReturnType<typeof bill>[],
  {
    day = DAY,
    at,
    budget = 'budget-1',
    unchecked = [],
  }: {
    day?: string;
    at?: string;
    budget?: string;
    unchecked?: { scheduleId: string; date: string }[];
  } = {},
) {
  const now = Date.parse(at ?? `${day}T12:00:00Z`);
  const parsed = parseBillReport(
    { today: day, currency: { code: 'USD', scale: 2 }, bills, unchecked },
    now,
  );
  if (!parsed) throw new Error('refused');
  return applyBillReport(store(), budget, 'user-a', parsed, now).length;
}

function inbox(at = `${DAY}T13:00:00Z`) {
  return store().list('user-a', Date.parse(at));
}
function shown(at?: string) {
  return inbox(at)
    .alerts.map(({ state, payload }) =>
      'scheduleId' in payload
        ? [
            payload.scheduleId,
            payload.reason,
            state === 'open' ? 'open' : payload.ended,
          ]
        : [],
    )
    .sort((a, b) => String(a).localeCompare(String(b)));
}

describe('bill reports', () => {
  it('shows what an existing budget has already without telling it', () => {
    expect(report([bill('gym', 'overdue', '2026-10-01')])).toBe(0);
    expect(shown()).toEqual([['gym', 'overdue', 'open']]);
    expect(inbox().unread).toBe(0);
    expect(
      report([bill('gym', 'overdue', '2026-10-01'), bill('rent', 'low')]),
    ).toBe(1);
    expect(inbox().unread).toBe(1);
  });

  it('tells a low account once, and the same bill again once it is overdue', () => {
    report([]);
    expect(report([bill('rent', 'low')])).toBe(1);
    // Paid into, then spent again.
    expect(report([])).toBe(0);
    expect(shown()).toEqual([['rent', 'low', 'settled']]);
    expect(report([bill('rent', 'low')])).toBe(0);
    expect(shown()).toEqual([['rent', 'low', 'open']]);

    const day = '2026-12-18';
    expect(report([bill('rent', 'overdue')], { day })).toBe(1);
    expect(report([], { day })).toBe(0);
    expect(report([bill('rent', 'overdue')], { day })).toBe(0);
    expect(shown(`${day}T13:00:00Z`)).toEqual([['rent', 'overdue', 'open']]);
    // The next month's is another bill.
    expect(
      report([bill('rent', 'low', '2027-01-14')], { day: '2027-01-12' }),
    ).toBe(1);
  });

  it('keeps an alert the app could not check, and ends the rest', () => {
    report([]);
    report([bill('rent', 'low'), bill('power', 'low')]);
    expect(
      report([], {
        unchecked: [{ scheduleId: 'rent', date: '2026-12-14' }],
      }),
    ).toBe(0);
    expect(shown()).toEqual([
      ['power', 'low', 'settled'],
      ['rent', 'low', 'open'],
    ]);
  });

  it('leaves another budget alone, and ignores a device a day behind', () => {
    report([]);
    report([bill('rent', 'low')]);
    expect(report([bill('gym', 'low')], { budget: 'budget-2' })).toBe(0);
    expect(shown()).toEqual([
      ['gym', 'low', 'open'],
      ['rent', 'low', 'open'],
    ]);
    report([], { day: '2026-12-11', at: `${DAY}T10:00:00Z` });
    expect(shown()).toEqual([
      ['gym', 'low', 'open'],
      ['rent', 'low', 'open'],
    ]);
  });

  it('ends them when turned off, and does not tell what came meanwhile', () => {
    const settings = createAlertSettings(db, vault, 'profile-a', () => []);
    const turn = (enabled: boolean) =>
      settings.change(
        'user-a',
        { profile: { 'bill.attention': { enabled } } },
        Date.parse(`${DAY}T12:10:00Z`),
      );
    report([]);
    report([bill('rent', 'low')]);
    expect(turn(false).profile['bill.attention']).toEqual({ enabled: false });
    expect(shown()).toEqual([['rent', 'low', 'turned-off']]);
    expect(report([bill('gym', 'low')], { at: `${DAY}T12:20:00Z` })).toBe(0);
    expect(shown()).toEqual([['rent', 'low', 'turned-off']]);
    turn(true);
    const later = (bills: ReturnType<typeof bill>[], minute: number) =>
      report(bills, { at: `${DAY}T12:${minute}:00Z` });
    expect(later([bill('gym', 'low')], 30)).toBe(0);
    expect(later([bill('gym', 'low'), bill('power', 'low')], 40)).toBe(1);
    expect(() =>
      settings.change(
        'user-a',
        { profile: { 'bill.attention': { enabled: 'yes' } } },
        Date.parse(`${DAY}T12:50:00Z`),
      ),
    ).toThrow('invalid-alert-settings');
  });

  it('keeps names, amounts and ids out of the plain columns', () => {
    report([]);
    report([bill('rent', 'low')]);
    const stored = JSON.stringify(db.prepare('SELECT * FROM alerts').all());
    expect(stored).not.toMatch(/rent|Checking|budget-1|120000/);
  });

  it('refuses what is not a report of today', () => {
    const now = Date.parse(`${DAY}T12:00:00Z`);
    const rent = bill('rent', 'low');
    const parse = (patch: object) =>
      parseBillReport(
        {
          today: DAY,
          currency: { code: 'USD', scale: 2 },
          bills: [rent],
          unchecked: [],
          ...patch,
        },
        now,
      );
    expect(parse({})).not.toBeNull();
    expect(parse({ bills: [{ ...rent, amount: null }] })).not.toBeNull();
    for (const patch of [
      { today: '2027-01-12' },
      { currency: { code: 'dollars', scale: 2 } },
      { bills: {} },
      { bills: [rent, rent] },
      { bills: [{ ...rent, short: null }] },
      { bills: [{ ...rent, reason: 'overdue' }] },
      { bills: [{ ...rent, reason: 'late' }] },
      { bills: [{ ...rent, amount: 1.5 }] },
      { bills: [{ ...rent, date: '2026-13-45' }] },
      { bills: [{ ...rent, name: null }] },
      { unchecked: undefined },
      { unchecked: [{ scheduleId: 'rent' }] },
    ]) {
      expect(parse(patch)).toBeNull();
    }
  });
});
