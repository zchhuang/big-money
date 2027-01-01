import { randomBytes } from 'node:crypto';

import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { applyFinancialSchema } from '#financial/schema';
import { createFinancialStore } from '#financial/store';
import { createVault } from '#plaid/vault';
import { addPerson, createOwnerTables } from '#profiles/testing';

import { addAlertSettings, addAlertTables, dropAlertSettings } from './schema';
import { connectionAttention } from './sources/connection-attention';

import { createAlertSettings, createAlertStore } from './index';

// Alert settings on real storage: defaults, validation against the
// profile's own accounts, all-or-nothing changes, on and off, and scoping.
// Invented fixture data only.
const vault = createVault(randomBytes(32));
const T0 = Date.parse('2026-12-12T15:00:00Z');
const usd = { code: 'USD', scale: 2 };
const BUDGETS = {
  enabled: true,
  close: 80,
  over: 100,
  month: true,
  categories: [],
};

let db: Database.Database;
let checking: string;
let card: string;
let theirChecking: string;

beforeEach(() => {
  db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  createOwnerTables(db);
  addPerson(db, 'user-a', 'profile-a', ['budget-a']);
  addPerson(db, 'user-b', 'profile-b', ['budget-b']);
  applyFinancialSchema(db);
  addAlertTables(db);
  const source = { provider: 'plaid', connectionId: 'item-1' };
  const mine = createFinancialStore(db, vault, 'profile-a');
  checking = mine.registerAccount(source, 'acct-1', {
    name: 'Fixture Checking',
    type: 'bank',
    currency: usd,
  }).id;
  card = mine.registerAccount(source, 'acct-2', {
    name: 'Fixture Card',
    type: 'credit_card',
    currency: usd,
  }).id;
  theirChecking = createFinancialStore(db, vault, 'profile-b').registerAccount(
    { provider: 'plaid', connectionId: 'item-9' },
    'acct-9',
    { name: 'Fixture Other Checking', type: 'bank', currency: usd },
  ).id;
});
afterEach(() => db.close());

function settings(profileId = 'profile-a') {
  return createAlertSettings(db, vault, profileId, () =>
    createFinancialStore(db, vault, profileId).accounts(),
  );
}

describe('alert settings', () => {
  it('starts with budgets at 80% and 100%, large transactions at 500 USD, and low balances off', () => {
    expect(settings().read('user-a')).toEqual({
      profile: {
        'budget.limit': BUDGETS,
        'bill.attention': { enabled: true },
        'held.attention': { enabled: true },
        'transaction.large': {
          enabled: true,
          threshold: { ...usd, minor: '50000' },
        },
        'balance.low': { enabled: false, accounts: [] },
      },
      person: {
        timezone: null,
        summaryTime: '08:00',
        quietHours: { start: '22:00', end: '07:00' },
        lockScreen: 'detailed',
      },
    });
  });

  it('saves a change, keeps what it leaves out, and seals the amounts', () => {
    const saved = settings().change(
      'user-a',
      {
        profile: {
          'transaction.large': { threshold: { ...usd, minor: '75000' } },
          'balance.low': {
            enabled: true,
            accounts: [
              { accountId: checking, threshold: { ...usd, minor: '20000' } },
            ],
          },
        },
        person: { timezone: 'America/Chicago' },
      },
      T0,
    );
    // Read back through a new service, from storage.
    expect(settings().read('user-a')).toEqual(saved);
    expect(saved).toEqual({
      profile: {
        'budget.limit': BUDGETS,
        'bill.attention': { enabled: true },
        'held.attention': { enabled: true },
        'transaction.large': {
          enabled: true,
          threshold: { ...usd, minor: '75000' },
        },
        'balance.low': {
          enabled: true,
          accounts: [
            { accountId: checking, threshold: { ...usd, minor: '20000' } },
          ],
        },
      },
      person: {
        timezone: 'America/Chicago',
        summaryTime: '08:00',
        quietHours: { start: '22:00', end: '07:00' },
        lockScreen: 'detailed',
      },
    });
    const raw = JSON.stringify(
      db.prepare('SELECT * FROM alert_profile_settings').all(),
    );
    expect(raw).not.toContain('75000');
    expect(raw).not.toContain(checking);
  });

  it.each([
    [
      'a threshold that is not whole minor units',
      {
        profile: {
          'transaction.large': { threshold: { ...usd, minor: '5.5' } },
        },
      },
      'invalid-alert-threshold',
    ],
    [
      'a zero threshold',
      {
        profile: { 'transaction.large': { threshold: { ...usd, minor: '0' } } },
      },
      'invalid-alert-threshold',
    ],
    [
      'a currency the profile has no account in',
      {
        profile: {
          'transaction.large': {
            threshold: { code: 'EUR', scale: 2, minor: '50000' },
          },
        },
      },
      'invalid-alert-threshold',
    ],
    [
      'the wrong scale',
      {
        profile: {
          'transaction.large': {
            threshold: { code: 'USD', scale: 0, minor: '500' },
          },
        },
      },
      'invalid-alert-threshold',
    ],
    [
      'a card account for a low balance',
      {
        profile: {
          'balance.low': {
            accounts: [
              { accountId: 'CARD', threshold: { ...usd, minor: '1' } },
            ],
          },
        },
      },
      'invalid-alert-account',
    ],
    [
      "another profile's account",
      {
        profile: {
          'balance.low': {
            accounts: [
              { accountId: 'THEIRS', threshold: { ...usd, minor: '1' } },
            ],
          },
        },
      },
      'invalid-alert-account',
    ],
    [
      'the same account twice',
      {
        profile: {
          'balance.low': {
            accounts: [
              { accountId: 'CHECKING', threshold: { ...usd, minor: '1' } },
              { accountId: 'CHECKING', threshold: { ...usd, minor: '2' } },
            ],
          },
        },
      },
      'invalid-alert-account',
    ],
    [
      'a type that cannot be switched',
      { profile: { 'connection.attention': { enabled: false } } },
      'invalid-alert-type',
    ],
    [
      'an unknown timezone',
      { person: { timezone: 'Mars/Olympus' } },
      'invalid-alert-timezone',
    ],
    [
      'a summary time that is not HH:MM',
      { person: { summaryTime: '8am' } },
      'invalid-alert-summary-time',
    ],
    [
      'quiet hours that are not HH:MM',
      { person: { quietHours: { start: '10pm', end: '07:00' } } },
      'invalid-alert-quiet-hours',
    ],
    [
      'quiet hours that start when they end',
      { person: { quietHours: { start: '07:00', end: '07:00' } } },
      'invalid-alert-quiet-hours',
    ],
    [
      'a lock-screen choice that does not exist',
      { person: { lockScreen: 'everything' } },
      'invalid-alert-lock-screen',
    ],
    [
      // A valid part does not save when another part is refused.
      'a valid threshold beside an invalid timezone',
      {
        profile: {
          'transaction.large': { threshold: { ...usd, minor: '90000' } },
        },
        person: { timezone: 'Nowhere/Here' },
      },
      'invalid-alert-timezone',
    ],
  ])('refuses %s, and saves nothing', (_name, change, reason) => {
    const named = JSON.parse(
      JSON.stringify(change)
        .replaceAll('"CARD"', JSON.stringify(card))
        .replaceAll('"THEIRS"', JSON.stringify(theirChecking))
        .replaceAll('"CHECKING"', JSON.stringify(checking)),
    );
    const before = settings().read('user-a');
    expect(() => settings().change('user-a', named, T0)).toThrow(reason);
    expect(settings().read('user-a')).toEqual(before);
    expect(
      db.prepare('SELECT COUNT(*) AS n FROM alert_profile_settings').get(),
    ).toEqual({ n: 0 });
  });

  it('resolves only that type when it is turned off, and starts from now when turned back on', () => {
    const alerts = createAlertStore(db, vault, 'profile-a');
    alerts.applyEvents(
      {
        kind: 'event',
        type: 'transaction.large',
        current: [
          {
            type: 'transaction.large',
            dedupeKey: 'k1',
            severity: 'info',
            variant: 'event',
            payload: {
              kind: 'transaction',
              provider: 'plaid',
              connectionId: 'item-1',
              accountId: checking,
              accountName: 'Fixture Checking',
              transactionId: 'txn-1',
              amount: { ...usd, minor: '-90000' },
              merchant: 'Fixture Furniture',
              date: '2026-12-12',
              pending: false,
            },
          },
        ],
        ended: [],
        gone: [],
        marked: [],
        unmarked: [],
      },
      T0,
    );
    alerts.apply(
      connectionAttention([
        {
          provider: 'plaid',
          connectionId: 'item-1',
          institution: { name: 'Fixture Credit Union' },
          health: {
            state: 'action_needed',
            action: 'reauthorize',
            code: 'ITEM_LOGIN_REQUIRED',
            message: null,
            lastSuccessAt: null,
            lastFailureAt: null,
            nextRunAt: null,
          },
        },
      ]),
      T0,
    );

    settings().change(
      'user-a',
      { profile: { 'transaction.large': { enabled: false } } },
      T0 + 1000,
    );
    const states = () =>
      alerts
        .list('user-a', T0 + 2000)
        .alerts.map(alert => `${alert.type} ${alert.state}`)
        .sort((a, b) => a.localeCompare(b));
    expect(states()).toEqual([
      'connection.attention open',
      'transaction.large resolved',
    ]);
    expect(settings().enabledAt('transaction.large')).toBeNull();

    settings().change(
      'user-a',
      { profile: { 'transaction.large': { enabled: true } } },
      T0 + 5000,
    );
    expect(settings().enabledAt('transaction.large')).toBe(T0 + 5000);
    // Saving again while on keeps when it was turned on.
    settings().change(
      'user-a',
      {
        profile: { 'transaction.large': { threshold: { ...usd, minor: '1' } } },
      },
      T0 + 9000,
    );
    expect(settings().enabledAt('transaction.large')).toBe(T0 + 5000);
  });

  it("keeps each profile's choices and each person's own settings apart", () => {
    settings().change(
      'user-a',
      {
        profile: { 'transaction.large': { enabled: false } },
        person: { summaryTime: '07:30' },
      },
      T0,
    );
    expect(settings('profile-b').read('user-b')).toEqual({
      profile: {
        'budget.limit': BUDGETS,
        'bill.attention': { enabled: true },
        'held.attention': { enabled: true },
        'transaction.large': {
          enabled: true,
          threshold: { ...usd, minor: '50000' },
        },
        'balance.low': { enabled: false, accounts: [] },
      },
      person: {
        timezone: null,
        summaryTime: '08:00',
        quietHours: { start: '22:00', end: '07:00' },
        lockScreen: 'detailed',
      },
    });
    // Profile B cannot watch profile A's account either.
    expect(() =>
      settings('profile-b').change(
        'user-b',
        {
          profile: {
            'balance.low': {
              accounts: [
                { accountId: checking, threshold: { ...usd, minor: '1' } },
              ],
            },
          },
        },
        T0,
      ),
    ).toThrow('invalid-alert-account');
  });

  it('keeps quiet hours from 22:00 to 07:00 by default, and saves a change or none', () => {
    expect(settings().read('user-a').person.quietHours).toEqual({
      start: '22:00',
      end: '07:00',
    });
    settings().change(
      'user-a',
      {
        person: {
          quietHours: { start: '23:30', end: '06:15' },
          lockScreen: 'generic',
        },
      },
      T0,
    );
    expect(settings().read('user-a').person).toMatchObject({
      quietHours: { start: '23:30', end: '06:15' },
      lockScreen: 'generic',
    });
    settings().change('user-a', { person: { quietHours: null } }, T0);
    expect(settings().read('user-a').person).toMatchObject({
      quietHours: null,
      lockScreen: 'generic',
    });
    // Another person keeps the defaults.
    expect(settings().read('user-b').person).toMatchObject({
      quietHours: { start: '22:00', end: '07:00' },
      lockScreen: 'detailed',
    });
  });

  it('keeps the budget levels, each checked, and is off when both are never', () => {
    const set = (change: object) =>
      settings().change('user-a', { profile: { 'budget.limit': change } }, T0)
        .profile['budget.limit'];
    const categories = [
      { categoryId: 'food', close: 60 },
      { categoryId: 'gifts', close: null },
    ];
    expect(set({ close: 90, categories })).toEqual({
      enabled: true,
      close: 90,
      over: 100,
      month: true,
      categories,
    });
    expect(set({ over: null })).toMatchObject({ enabled: true, categories });
    expect(set({ close: null })).toMatchObject({ enabled: false });
    expect(set({ over: 110 })).toMatchObject({ enabled: true, close: null });
    for (const bad of [
      { close: 100 },
      { close: 0 },
      { close: 80.5 },
      { over: 99 },
      { over: '100' },
      { month: 'yes' },
      { categories: [{ categoryId: 'food', close: 100 }] },
      { categories: [categories[0], categories[0]] },
    ]) {
      expect(() => set(bad)).toThrow('invalid-alert-budget');
    }
  });

  it('watches a wallet account (a Venmo balance) as well as a bank account', () => {
    const wallet = createFinancialStore(db, vault, 'profile-a').registerAccount(
      { provider: 'venmo', connectionId: 'wallet-1' },
      'venmo',
      { name: 'Fixture Wallet', type: 'wallet', currency: usd },
    ).id;
    const accounts = [
      { accountId: checking, threshold: { ...usd, minor: '10000' } },
      { accountId: wallet, threshold: { ...usd, minor: '2500' } },
    ];
    settings().change(
      'user-a',
      { profile: { 'balance.low': { enabled: true, accounts } } },
      T0,
    );
    expect(settings().read('user-a').profile['balance.low'].accounts).toEqual(
      accounts,
    );
  });

  it('creates its tables once, and drops and recreates them', () => {
    const tables = () =>
      db
        .prepare<[], { name: string }>(
          `SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'alert_%settings' ORDER BY name`,
        )
        .all()
        .map(row => row.name);
    addAlertSettings(db);
    expect(tables()).toEqual([
      'alert_person_settings',
      'alert_profile_settings',
    ]);
    dropAlertSettings(db);
    expect(tables()).toEqual([]);
    addAlertSettings(db);
    expect(tables()).toEqual([
      'alert_person_settings',
      'alert_profile_settings',
    ]);
  });
});
