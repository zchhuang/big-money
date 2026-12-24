import { randomBytes } from 'node:crypto';

import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { SourceBatch } from '#financial/models';
import { applyFinancialSchema } from '#financial/schema';
import { createFinancialStore } from '#financial/store';
import { createVault } from '#plaid/vault';
import { addPerson, createOwnerTables } from '#profiles/testing';

import type { SourceActivity, SourcePosition, SourceSecurity } from './models';
import { addActivityCoverage, dropActivityCoverage } from './schema';
import { FIXTURE_SECURITIES } from './testing';

// The holdings read model end to end, from batches to figures
// (docs/big-money/FINANCIAL_DATA.md, Day change and Money added).
const vault = createVault(randomBytes(32));
const usd = { code: 'USD', scale: 2 };
const dollars = (minor: string) => ({ ...usd, minor });
let db: Database.Database;
let store: ReturnType<typeof createFinancialStore>;

type Read = {
  broker?: string;
  day: string;
  /** The fund's price in cents, and the day it is dated. */
  price: string;
  priced?: string | null;
  closed?: string;
  /** The close, when it is not the broker's price. */
  close?: string;
  shares?: string;
  type?: string;
  position?: Partial<SourcePosition>;
  positions?: SourcePosition[];
  activity?: Array<Partial<SourceActivity>>;
  window?: { from: string; to: string } | null;
  /** When the activity was read from the broker, if before the holdings. */
  activityReadAt?: string;
  /** Fields of the fund's security record. */
  security?: Partial<SourceSecurity>;
  /** Securities read besides the fund and cash. */
  others?: SourceSecurity[];
  rejected?: SourceBatch['rejected'];
  /** The hour this batch was read, when a day has several. */
  hour?: string;
};
// One read of a broker holding shares of the index fund. The batch's version
// is its day and hour, so a later one is a later read.
function read(
  {
    broker = 'one',
    day,
    price,
    priced = day,
    closed = priced ?? day,
    close = price,
    shares = '10',
    type = 'etf',
    position = {},
    positions,
    activity = [],
    window = { from: '2026-01-01', to: day },
    hour = '22',
    activityReadAt = `${day}T${hour}:00:00Z`,
    security = {},
    others = [],
    rejected: refused = [],
  }: Read,
  into = store,
) {
  const batch: SourceBatch = {
    source: { provider: 'fixture-broker', connectionId: broker },
    version: Number(`${day.replaceAll('-', '')}${hour}`),
    observedAt: `${day}T${hour}:00:00Z`,
    accounts: [
      {
        externalId: 'account',
        definition: { name: broker, type: 'investment', currency: usd },
      },
    ],
    transactions: [],
    coverage: { kind: 'partial', removed: [] },
    rejected: refused,
    securities: [
      {
        ...FIXTURE_SECURITIES[0],
        type,
        closePrice: { code: 'USD', units: close, scale: 2 },
        closePriceAsOf: closed,
        ...security,
      },
      { ...FIXTURE_SECURITIES[5] },
      ...others,
    ],
    holdings: [
      {
        sourceAccountId: 'account',
        positions: positions ?? [
          {
            securityExternalId: 'fx-index',
            side: 'long',
            quantity: { units: shares, scale: 0 },
            price: { code: 'USD', units: price, scale: 2 },
            priceAsOf: priced,
            value: null,
            costBasis: null,
            taxLots: [],
            ...position,
          },
        ],
      },
    ],
    ...(window
      ? {
          activity: {
            window,
            readAt: activityReadAt,
            records: activity.map((patch, index) => ({
              externalId: `activity-${index}`,
              sourceAccountId: 'account',
              securityExternalId: null,
              date: day,
              type: 'cash',
              subtype: 'deposit',
              quantity: { units: '0', scale: 0 },
              price: null,
              amount: dollars('0'),
              fees: null,
              description: 'Invented',
              ...patch,
            })),
          },
        }
      : {}),
  };
  const { rejected } = into.ingestBatch(batch);
  return rejected;
}
function change(from = store) {
  return from.portfolioHoldings().positions.map(p => p.dayChange);
}
function gap(from = store) {
  return from.portfolioHoldings().positions.map(p => p.dayChangeGap);
}

beforeEach(() => {
  db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  createOwnerTables(db);
  addPerson(db, 'user-a', 'profile-a');
  addPerson(db, 'user-b', 'profile-b');
  applyFinancialSchema(db);
  store = createFinancialStore(db, vault, 'profile-a');
});
afterEach(() => db.close());

// 2026-12-10 is a Thursday, 12-11 a Friday and 12-14 a Monday.
describe('day change', () => {
  it('is unknown after one read, and known from the second close', () => {
    read({ day: '2026-12-10', price: '10000' });
    expect(change()).toEqual([null]);
    expect(gap()).toEqual([
      { reason: 'first-close', firstClose: '2026-12-10' },
    ]);
    read({ day: '2026-12-11', price: '10150' });
    expect(gap()).toEqual([null]);
    expect(change()).toEqual([
      {
        on: '2026-12-11',
        since: '2026-12-10',
        sessions: 1,
        amount: dollars('1500'),
        previousValue: dollars('100000'),
      },
    ]);
  });

  it("compares with the close before, not the broker's midday price", () => {
    read({ day: '2026-12-10', price: '9000', close: '10000' });
    read({ day: '2026-12-11', price: '10100' });
    expect(change()[0]?.amount).toEqual(dollars('1000'));
  });

  it('compares Monday with Friday', () => {
    read({ day: '2026-12-11', price: '10000' });
    read({ day: '2026-12-14', price: '9900' });
    expect(change()[0]).toMatchObject({
      since: '2026-12-11',
      sessions: 1,
      amount: dollars('-1000'),
    });
  });

  it('compares with the last close kept when the trading day before was never read', () => {
    read({ day: '2026-12-09', price: '10000' });
    read({ day: '2026-12-11', price: '10100' });
    expect(change()[0]).toMatchObject({
      on: '2026-12-11',
      since: '2026-12-09',
      sessions: 2,
      amount: dollars('1000'),
    });
  });

  it('spans a gap of several days, across a weekend, and says how many', () => {
    // The server was off from Thursday 12-03 to the next Friday.
    read({ day: '2026-12-03', price: '10000' });
    read({ day: '2026-12-11', price: '9500' });
    expect(change()[0]).toMatchObject({
      on: '2026-12-11',
      since: '2026-12-03',
      sessions: 6,
      amount: dollars('-5000'),
      previousValue: dollars('100000'),
    });
  });

  it('spans a market holiday without counting it', () => {
    // Thanksgiving is 2026-11-26; the server did not read 11-25.
    read({ day: '2026-11-24', price: '10000' });
    read({ day: '2026-11-27', price: '10100' });
    expect(change()[0]).toMatchObject({ since: '2026-11-24', sessions: 2 });
  });

  it('compares crypto with the calendar day before, or says how many days', () => {
    const type = 'cryptocurrency';
    read({ day: '2026-12-11', price: '10000', type });
    read({ day: '2026-12-14', price: '10100', type });
    expect(change()[0]).toMatchObject({ since: '2026-12-11', sessions: 3 });
    read({ day: '2026-12-15', price: '10200', type });
    expect(change()[0]).toMatchObject({
      sessions: 1,
      amount: dollars('1000'),
    });
  });

  it('compares with a stale close the source has not moved on', () => {
    read({ day: '2026-12-10', price: '10000' });
    // The broker's price moves on; the source's close stays at 12-10.
    read({
      day: '2026-12-11',
      price: '10100',
      closed: '2026-12-10',
      close: '10000',
    });
    expect(change()[0]).toMatchObject({ since: '2026-12-10', sessions: 1 });
    read({
      day: '2026-12-14',
      price: '10300',
      closed: '2026-12-10',
      close: '10000',
    });
    expect(change()[0]).toMatchObject({
      on: '2026-12-14',
      since: '2026-12-10',
      sessions: 2,
      amount: dollars('3000'),
    });
  });

  it('says a new holding has no close before its first day, until the next', () => {
    const usdPrice = (units: string) => ({ code: 'USD', units, scale: 2 });
    // Five shares of a bond fund, first read on 12-11.
    const withBond = (day: string, units: string): Read => ({
      day,
      price: '10100',
      others: [
        {
          ...FIXTURE_SECURITIES[1],
          closePrice: usdPrice(units),
          closePriceAsOf: day,
        },
      ],
      positions: [
        {
          securityExternalId: 'fx-index',
          side: 'long',
          quantity: { units: '10', scale: 0 },
          price: usdPrice('10100'),
          priceAsOf: day,
          value: null,
          costBasis: null,
          taxLots: [],
        },
        {
          securityExternalId: 'fx-bond',
          side: 'long',
          quantity: { units: '5', scale: 0 },
          price: usdPrice(units),
          priceAsOf: day,
          value: null,
          costBasis: null,
          taxLots: [],
        },
      ],
    });
    const bond = () =>
      store.portfolioHoldings().positions.find(p => p.ticker === 'FXBND');
    read(withBond('2026-12-11', '2000'));
    expect(bond()?.dayChange).toBeNull();
    expect(bond()?.dayChangeGap).toEqual({
      reason: 'first-close',
      firstClose: '2026-12-11',
    });
    read(withBond('2026-12-14', '2010'));
    expect(bond()?.dayChangeGap).toBeNull();
    expect(bond()?.dayChange).toMatchObject({
      since: '2026-12-11',
      sessions: 1,
      amount: dollars('50'),
    });
  });

  it('dates a price sent without a date that differs from the close by the read', () => {
    read({ day: '2026-12-10', price: '10000' });
    const undated = { priced: null, closed: '2026-12-10', close: '10000' };
    // 7 a.m. in New York, before the market opens: the price can only be
    // from 12-10 or before, but it is not the 12-10 close.
    read({ day: '2026-12-11', hour: '12', price: '10100', ...undated });
    expect(change()).toEqual([null]);
    expect(gap()).toEqual([{ reason: 'no-price-date' }]);
    // The same price read again later is still the one first read before
    // the open: its day stays unknown.
    read({ day: '2026-12-11', hour: '20', price: '10100', ...undated });
    expect(gap()).toEqual([{ reason: 'no-price-date' }]);
    // A new price first read at 5 p.m. in New York: 12-11 has opened, and
    // the close is 12-10's.
    read({ day: '2026-12-11', hour: '22', price: '10150', ...undated });
    expect(gap()).toEqual([null]);
    expect(change()[0]).toMatchObject({
      on: '2026-12-11',
      since: '2026-12-10',
      sessions: 1,
      amount: dollars('1500'),
    });
  });

  it('takes the date of an undated price from the close it equals, and no other', () => {
    read({ day: '2026-12-10', price: '10000' });
    const undated = { priced: null, closed: '2026-12-11' };
    read({ day: '2026-12-11', price: '10100', ...undated });
    expect(change()[0]?.on).toBe('2026-12-11');
    read({ day: '2026-12-12', price: '10050', close: '10100', ...undated });
    expect(change()).toEqual([null]);
  });

  it('is unknown across a split', () => {
    read({ day: '2026-12-10', price: '10000' });
    read({
      day: '2026-12-11',
      price: '5000',
      shares: '20',
      activity: [
        { type: 'transfer', subtype: 'split', securityExternalId: 'fx-index' },
      ],
    });
    expect(change()).toEqual([null]);
  });

  // 100 shares at $1,200 split 10:1. Compared as they are, the two prices
  // make a fall of $1,079,000.
  const split = {
    type: 'transfer',
    subtype: 'split',
    securityExternalId: 'fx-index',
  } as const;
  const friday = { day: '2026-12-11', price: '120000', shares: '100' };
  const monday = { day: '2026-12-14', price: '12100', shares: '1000' };

  it('is unknown when the split is dated the day of the close before', () => {
    read(friday);
    read({ ...monday, activity: [{ ...split, date: '2026-12-11' }] });
    expect(change()).toEqual([null]);
    expect(gap()).toEqual([{ reason: 'split' }]);
  });

  it('is unknown until activity is read after the price, then finds the split, dated late', () => {
    read(friday);
    read({ ...monday, activityReadAt: '2026-12-14T10:00:00Z' });
    expect(change()).toEqual([null]);
    read({
      ...monday,
      day: '2026-12-15',
      priced: monday.day,
      activity: [split],
    });
    expect(change()).toEqual([null]);
  });

  it.each<[string, Partial<Read>]>([
    ['was never read', { window: null }],
    [
      'starts after the close before',
      { window: { from: '2026-12-12', to: '2026-12-14' } },
    ],
    [
      'ends before the price',
      { window: { from: '2026-01-01', to: '2026-12-13' } },
    ],
    ['had a record refused', { activity: [{ amount: dollars('ten') }] }],
  ])('is unknown when activity %s', (_case, patch) => {
    read({ ...friday, window: null });
    read({ ...monday, ...patch });
    expect(change()).toEqual([null]);
  });

  it('says when activity was not read for the days it covers', () => {
    read({ day: '2026-12-10', price: '10000', window: null });
    read({ day: '2026-12-11', price: '10100', window: null });
    expect(gap()).toEqual([{ reason: 'activity' }]);
  });

  it('is unknown when only another broker reports the split', () => {
    read(friday);
    read({ ...friday, broker: 'two', shares: '1' });
    read(monday);
    read({
      ...monday,
      broker: 'two',
      shares: '10',
      activity: [{ ...split, date: '2026-12-14' }],
    });
    expect(change()).toEqual([null, null]);
  });

  it("finds another broker's split while one has no close to match by", () => {
    read(friday);
    read({ ...friday, broker: 'two', shares: '1' });
    read({ ...monday, security: { closePrice: null, closePriceAsOf: null } });
    read({
      ...monday,
      broker: 'two',
      shares: '10',
      activity: [{ ...split, date: '2026-12-14' }],
    });
    expect(change()).toEqual([null, null]);
  });

  it("keeps Friday's change when the price is dated again on Saturday", () => {
    read({ day: '2026-12-10', price: '10000' });
    read({ day: '2026-12-11', price: '11000' });
    const want = {
      on: '2026-12-11',
      since: '2026-12-10',
      sessions: 1,
      amount: dollars('10000'),
      previousValue: dollars('100000'),
    };
    expect(change()).toEqual([want]);
    read({ day: '2026-12-12', price: '11000' });
    expect(change()).toEqual([want]);
    expect(store.portfolioHoldings().positions[0]).toMatchObject({
      priceAsOf: '2026-12-12',
      pricedOn: '2026-12-11',
    });
    // And Monday still compares with Friday.
    read({ day: '2026-12-14', price: '11500' });
    expect(change()[0]).toMatchObject({
      since: '2026-12-11',
      amount: dollars('5000'),
    });
  });

  it("prices it at its day's close when the broker sends an older price under that day", () => {
    read({ day: '2026-12-09', price: '9900' });
    read({ day: '2026-12-10', price: '10100' });
    // The broker sends 12-09's price again, dated 12-11; the source's close
    // for 12-11 is 100.50.
    read({ day: '2026-12-11', price: '9900', close: '10050' });
    expect(store.portfolioHoldings().positions[0]).toMatchObject({
      price: { code: 'USD', units: '1005', scale: 1 },
      priceAsOf: '2026-12-11',
      pricedOn: '2026-12-11',
      value: dollars('100500'),
      dayChange: {
        on: '2026-12-11',
        since: '2026-12-10',
        sessions: 1,
        amount: dollars('-500'),
        previousValue: dollars('101000'),
      },
    });
  });

  it("keeps the broker's price when it is newer than the last close", () => {
    read({ day: '2026-12-10', price: '10000' });
    read({
      day: '2026-12-11',
      price: '10100',
      closed: '2026-12-10',
      close: '10000',
    });
    expect(store.portfolioHoldings().positions[0]).toMatchObject({
      price: { code: 'USD', units: '101', scale: 0 },
      pricedOn: '2026-12-11',
    });
  });

  it('compares the day after a market holiday with the day before it', () => {
    // Thanksgiving is 2026-11-26, a Thursday.
    read({ day: '2026-11-25', price: '10000' });
    read({ day: '2026-11-27', price: '10100' });
    expect(change()[0]).toMatchObject({
      on: '2026-11-27',
      since: '2026-11-25',
      sessions: 1,
      amount: dollars('1000'),
    });
  });

  it('gains on a short position when the price falls', () => {
    const position = { side: 'short' } as const;
    read({ day: '2026-12-10', price: '10000', position });
    read({ day: '2026-12-11', price: '9900', position });
    expect(change()[0]).toMatchObject({
      amount: dollars('1000'),
      previousValue: dollars('-100000'),
    });
  });
});

describe('one security at two brokers', () => {
  it('gives both positions one holding ID, and keeps the accounts apart', () => {
    read({ broker: 'one', day: '2026-12-10', price: '10000', shares: '3' });
    read({ broker: 'two', day: '2026-12-10', price: '10000', shares: '5' });
    const { positions, accounts } = store.portfolioHoldings();
    expect(positions.map(p => p.quantity.units)).toEqual(['5', '3']);
    expect(new Set(positions.map(p => p.holdingId)).size).toBe(1);
    expect(new Set(positions.map(p => p.securityId)).size).toBe(2);
    expect(new Set(positions.map(p => p.accountId))).toEqual(
      new Set(accounts.map(a => a.accountId)),
    );
  });

  it("never reads another profile's positions or closes", () => {
    const theirs = createFinancialStore(db, vault, 'profile-b');
    read({ day: '2026-12-10', price: '10000' }, theirs);
    read({ day: '2026-12-11', price: '10100' });
    expect(store.portfolioHoldings().positions).toHaveLength(1);
    expect(change()).toEqual([null]);
  });
});

describe('money added', () => {
  // The shares a deposit bought: these accounts list no cash.
  const bought = (units: string, amount: string, date?: string) => ({
    type: 'buy' as const,
    subtype: 'buy',
    securityExternalId: 'fx-index',
    quantity: { units, scale: 0 },
    amount: dollars(amount),
    ...(date ? { date } : {}),
  });
  const added = () =>
    store
      .portfolioHoldings()
      .history[0].points.map(p => [
        p.date,
        p.value?.minor,
        p.added && p.added.minor,
        p.started && p.started.minor,
      ]);

  it('tells a deposit from the market, on each day the value changed', () => {
    read({ day: '2026-12-10', price: '10000' });
    read({
      day: '2026-12-11',
      price: '10100',
      shares: '12',
      activity: [{ amount: dollars('20200') }, bought('2', '-20200')],
    });
    expect(added()).toEqual([
      ['2026-12-10', '100000', '0', '100000'],
      // 21,200 more, of which 20,200 was put in.
      ['2026-12-11', '121200', '20200', '0'],
    ]);
  });

  it('is unknown, not zero, when activity was never read', () => {
    read({ day: '2026-12-10', price: '10000', window: null });
    read({ day: '2026-12-11', price: '10100', window: null });
    expect(added()[1][2]).toBeNull();
  });

  it('is unknown while a record is refused, and known once it is read', () => {
    read({ day: '2026-12-10', price: '10000' });
    const bad = { amount: { ...usd, minor: 'ten' } };
    expect(
      read({ day: '2026-12-11', price: '10100', activity: [bad] }),
    ).toHaveLength(1);
    expect(added()[1][2]).toBeNull();
    read({
      day: '2026-12-14',
      price: '10200',
      shares: '11',
      activity: [
        { date: '2026-12-11', amount: dollars('10150') },
        bought('1', '-10150', '2026-12-14'),
      ],
    });
    expect(added().map(([, , minor]) => minor)).toEqual(['0', null, '10150']);
  });

  it('is unknown for a deposit made after activity was read, then known', () => {
    read({ day: '2026-12-10', price: '10000' });
    const morning = { activityReadAt: '2026-12-11T10:00:00Z' };
    read({ day: '2026-12-11', price: '10000', shares: '110', ...morning });
    expect(added()[1]).toEqual(['2026-12-11', '1100000', null, '0']);
    read({
      day: '2026-12-12',
      price: '10000',
      shares: '110',
      priced: '2026-12-11',
      activity: [
        { date: '2026-12-11', amount: dollars('1000000') },
        bought('100', '-1000000', '2026-12-11'),
      ],
    });
    expect(added()[1]).toEqual(['2026-12-11', '1100000', '1000000', '0']);
  });

  it("is unknown after a deposit on an account's first day: it may be in its first value", () => {
    read({ day: '2026-12-10', price: '10000', hour: '10' });
    read({
      day: '2026-12-11',
      price: '10000',
      shares: '110',
      activity: [{ date: '2026-12-10', amount: dollars('1000000') }],
    });
    expect(added()).toEqual([
      ['2026-12-10', '100000', '0', '100000'],
      ['2026-12-11', '1100000', null, '0'],
    ]);
  });

  it('does not call a value first known later a gain', () => {
    read({
      day: '2026-12-10',
      price: '10000',
      position: { price: null, priceAsOf: null },
    });
    read({ day: '2026-12-11', price: '10000', shares: '500' });
    expect(added()).toEqual([
      ['2026-12-10', undefined, '0', null],
      ['2026-12-11', '5000000', null, '0'],
    ]);
  });

  it('is unknown for a deposit that is not invested, where no cash is listed', () => {
    read({ day: '2026-12-10', price: '10000' });
    const deposit = { date: '2026-12-11', amount: dollars('1000000') };
    read({ day: '2026-12-11', price: '10100', activity: [deposit] });
    // $10,000 in and the value as it was would read as $10,000 lost.
    expect(added()[1][2]).toBeNull();
    read({
      day: '2026-12-14',
      price: '10000',
      shares: '110',
      activity: [deposit, bought('100', '-1000000')],
    });
    expect(added().map(([, , minor]) => minor)).toEqual(['0', null, '1000000']);
  });

  it('is unknown when an account empties: its source may have dropped it', () => {
    read({ day: '2026-12-10', price: '10000' });
    read({ day: '2026-12-11', price: '10000', positions: [] });
    expect(added()[1]).toEqual(['2026-12-11', '0', null, '0']);
  });

  it('counts an account first read later as started, not added', () => {
    read({ broker: 'one', day: '2026-12-10', price: '10000' });
    read({ broker: 'two', day: '2026-12-11', price: '5000' });
    expect(added()).toEqual([
      ['2026-12-10', '100000', '0', '100000'],
      ['2026-12-11', '150000', '0', '50000'],
    ]);
  });

  it("gives an account's own history the same, its first point unknown", () => {
    read({ day: '2026-12-10', price: '10000' });
    read({ day: '2026-12-11', price: '10100' });
    const [{ accountId }] = store.portfolioHoldings().accounts;
    expect(store.portfolioAccount(accountId).history.map(p => p.added)).toEqual(
      [null, dollars('0')],
    );
  });
});

// One account with ten shares and $1,000 of cash, read each day.
describe('activity the broker posts late, or not at all', () => {
  const fund = (shares: string, price: string, priced: string) =>
    ({
      securityExternalId: 'fx-index',
      side: 'long',
      quantity: { units: shares, scale: 0 },
      price: { code: 'USD', units: price, scale: 2 },
      priceAsOf: priced,
      value: null,
      costBasis: null,
      taxLots: [],
    }) satisfies SourcePosition;
  const cash = (cents: string) =>
    ({
      ...fund('0', '100', '2026-12-10'),
      securityExternalId: 'fx-usd',
      quantity: { units: cents, scale: 2 },
      priceAsOf: null,
    }) satisfies SourcePosition;
  type Day = {
    day?: string;
    price?: string;
    shares?: string;
    cents?: string;
    activity?: Array<Partial<SourceActivity>>;
    rejected?: SourceBatch['rejected'];
  };
  const thursday = '2026-12-10';
  const friday = '2026-12-11';
  const monday = '2026-12-14';
  function day({
    day: on = friday,
    price = '10100',
    shares = '10',
    cents = '100000',
    activity,
    rejected,
  }: Day) {
    return read({
      day: on,
      price,
      positions: [fund(shares, price, on), cash(cents)],
      activity,
      rejected,
    });
  }
  beforeEach(() => day({ day: thursday, price: '10000' }));
  const isSuspected = () =>
    store.portfolioHoldings().positions.find(p => !p.isCash)?.isSplitSuspected;
  const fundChange = () =>
    store.portfolioHoldings().positions.find(p => !p.isCash)?.dayChange?.amount
      .minor;
  const added = () =>
    store.portfolioHoldings().history[0].points.map(p => p.added?.minor);

  const trade = (
    type: 'buy' | 'sell',
    units: string,
    amount: string,
    patch: Partial<SourceActivity> = {},
  ) => ({
    type,
    subtype: type,
    securityExternalId: 'fx-index',
    quantity: { units, scale: 0 },
    amount: dollars(amount),
    ...patch,
  });
  const deposit = { amount: dollars('1000000') };

  it.each<[string, Day]>([
    ['nothing', {}],
    [
      'a buy',
      { shares: '15', cents: '49500', activity: [trade('buy', '5', '-50500')] },
    ],
    [
      'a sell, with its fee outside the amount',
      {
        shares: '5',
        cents: '150005',
        activity: [trade('sell', '-5', '50500', { fees: dollars('495') })],
      },
    ],
    [
      'a dividend',
      {
        cents: '104200',
        activity: [
          {
            subtype: 'dividend',
            securityExternalId: 'fx-index',
            amount: dollars('4200'),
          },
        ],
      },
    ],
    [
      'a fee',
      {
        cents: '97500',
        activity: [
          { type: 'fee', subtype: 'account fee', amount: dollars('-2500') },
        ],
      },
    ],
  ])('keeps an ordinary day with %s known', (_case, patch) => {
    day(patch);
    expect(fundChange()).toBe(`${Number(patch.shares ?? 10) * 100}`);
    expect(added()).toEqual(['0', '0']);
  });

  it('does not know the money added when a cent is unexplained', () => {
    // A lost $1.80 fee once passed for a $1.81 one that had not settled.
    day({ cents: '100001' });
    expect(added()).toEqual(['0', undefined]);
  });

  it('is unknown after a split the broker has not posted', () => {
    day({ price: '5000', shares: '20' });
    expect(fundChange()).toBeUndefined();
    // Shares shown at the new count before the new price.
    day({ day: monday, price: '5100', shares: '20' });
    expect(fundChange()).toBeUndefined();
    day({ day: '2026-12-15', price: '5200', shares: '20' });
    expect(fundChange()).toBe('2000');
  });

  it.each([
    ['2 for 1', '5100', undefined],
    ['3 for 2', '6600', undefined],
    ['20 for 1', '505', undefined],
    ['1 for 10', '98000', undefined],
    ['no common split', '8000', '-20000'],
  ])(
    'knows no day change when the price alone moves by %s',
    (_case, price, change) => {
      day({ price });
      expect(fundChange()).toBe(change);
      expect(isSuspected()).toBe(change === undefined);
      expect(added()).toEqual(['0', change && '0']);
    },
  );

  it('counts a split whose price came a day before its shares once', () => {
    day({ price: '5000' });
    const split = {
      ...trade('buy', '10', '0'),
      type: 'transfer',
      subtype: 'split',
      date: friday,
    } satisfies Partial<SourceActivity>;
    day({ day: monday, price: '5100', shares: '20', activity: [split] });
    // $20 up since Thursday: never $500 down, then $520 up.
    expect(added()).toEqual(['0', undefined, '0']);
    expect(store.portfolioHoldings().history[0].points[2].addedSince).toBe(
      thursday,
    );
    expect(isSuspected()).toBe(false);
  });

  it('knows a real fall of a half again from the next day', () => {
    day({ price: '5000' });
    expect([fundChange(), ...added()]).toEqual([undefined, '0', undefined]);
    day({ day: monday, price: '5100' });
    expect([fundChange(), ...added()]).toEqual(['1000', '0', undefined, '0']);
  });

  it('finds a split whose shares came before its price', () => {
    read({
      day: friday,
      hour: '12',
      price: '10000',
      priced: thursday,
      positions: [fund('20', '10000', thursday), cash('100000')],
    });
    day({ price: '5000', shares: '20' });
    expect(fundChange()).toBeUndefined();
  });

  it.each([
    ['the day the cash came', friday],
    ['the next trading day', monday],
  ])(
    'is unknown while a deposit is not posted, then known, dated %s',
    (_case, date) => {
      day({ cents: '1100000' });
      expect(added()).toEqual(['0', undefined]);
      expect(fundChange()).toBe('1000');
      day({
        day: monday,
        price: '10200',
        cents: '1100000',
        activity: [{ ...deposit, date }],
      });
      // Two days in one step, when its record is dated after its cash.
      expect(added()).toEqual(
        date === friday ? ['0', '1000000', '0'] : ['0', undefined, '1000000'],
      );
    },
  );

  it('counts a posted deposit on the day its cash comes', () => {
    const activity = [{ ...deposit, date: friday }];
    day({ activity });
    day({ day: monday, price: '10200', cents: '1100000', activity });
    expect(added()).toEqual(['0', undefined, '1000000']);
  });

  it('waits for a buy to settle: its shares alone are not a gain', () => {
    const buy = { ...trade('buy', '4', '-40000'), date: friday };
    day({ shares: '14', activity: [buy] });
    expect(added()).toEqual(['0', undefined]);
    day({ day: monday, shares: '14', cents: '60000', activity: [buy] });
    const { points } = store.portfolioHoldings().history[0];
    // Thursday to Monday: $14 up, all of it the market's, and nothing between.
    expect(points.map(p => [p.value?.minor, p.added?.minor])).toEqual([
      ['200000', '0'],
      ['241400', undefined],
      ['201400', '0'],
    ]);
    expect(points.map(p => p.addedSince)).toEqual([null, null, thursday]);
  });

  it.each([
    [
      'a buy of 10 shares, a later split of 10 into 20',
      trade('buy', '10', '-100000'),
      { price: '5000', shares: '20' },
    ],
    [
      'a deposit of $500, a later dividend of $500',
      { amount: dollars('50000') },
      { cents: '150000' },
    ],
  ])('never uses a record again: %s', (_case, record, unposted) => {
    // Its own change was in Thursday's read already.
    const activity = [{ ...record, date: '2026-12-08' }];
    day({ ...unposted, activity });
    expect(added()).toEqual(['0', undefined]);
    if ('shares' in unposted) expect(fundChange()).toBeUndefined();
  });

  it('starts to count again after a record that never comes', () => {
    day({ cents: '1100000' });
    for (const on of ['14', '15', '16', '17', '18', '21']) {
      day({ day: `2026-12-${on}`, price: `102${on}`, cents: '1100000' });
    }
    expect(added()).toEqual(['0', undefined, '0', '0', '0', '0', '0', '0']);
  });

  it('is unknown when an unposted deposit was invested the same day', () => {
    const buy = trade('buy', '5', '-50500');
    day({ shares: '15', activity: [buy] });
    expect(added()).toEqual(['0', undefined]);
    day({
      shares: '15',
      day: monday,
      activity: [
        { ...buy, date: friday },
        { date: friday, amount: dollars('50500') },
      ],
    });
    expect(added()[1]).toBe('50500');
  });

  it('is unknown when shares arrive with no record', () => {
    day({ shares: '110' });
    expect(added()).toEqual(['0', undefined]);
  });

  it('counts a refused record only against the days it is dated in', () => {
    const refused = (date?: string) => [
      {
        kind: 'activity' as const,
        externalId: 'refused',
        reason: 'unsupported-currency',
        ...(date ? { date } : {}),
      },
    ];
    day({ rejected: refused('2026-02-10') });
    expect([fundChange(), added()]).toEqual(['1000', ['0', '0']]);
    day({ day: monday, price: '10200', rejected: refused(friday) });
    expect(added()).toEqual(['0', undefined, undefined]);
    expect(fundChange()).toBeUndefined();
    for (const on of ['15', '16', '17', '18', '21']) {
      day({
        day: `2026-12-${on}`,
        price: `103${on}`,
        rejected: refused(friday),
      });
    }
    // The days before it, then from the first quiet day after it.
    expect(added().map(minor => minor === '0')).toEqual([
      true,
      false,
      false,
      false,
      true,
      true,
      true,
      true,
    ]);
    day({ day: '2026-12-22', price: '10400', rejected: refused() });
    expect(added().slice(1).filter(Boolean)).toEqual([]);
  });
});

describe('activity coverage', () => {
  it('is added to a database with rows: unknown until the next refresh', () => {
    read({ day: '2026-12-10', price: '10000' });
    read({ day: '2026-12-11', price: '10100' });
    const tables = () =>
      db
        .prepare<[], { name: string }>(
          "SELECT name FROM sqlite_master WHERE type='table' AND (name LIKE 'portfolio_%' OR name LIKE 'financial_%') AND name <> 'portfolio_activity_coverage' ORDER BY name",
        )
        .all()
        .map(({ name }) => [name, db.prepare(`SELECT * FROM ${name}`).all()]);
    // The database as it was before this migration.
    dropActivityCoverage(db);
    const before = tables();
    addActivityCoverage(db);
    expect(tables()).toEqual(before);
    const history = () =>
      store.portfolioHoldings().history[0].points.map(p => p.added?.minor);
    expect(change()).toEqual([null]);
    expect(history()).toEqual(['0', undefined]);
    read({ day: '2026-12-14', price: '10200' });
    expect(change()[0]?.amount).toEqual(dollars('1000'));
    expect(history()).toEqual(['0', '0', '0']);
  });

  it('ignores an older read, and is deleted with its profile', () => {
    read({ day: '2026-12-11', price: '10000' });
    read({ day: '2026-12-10', price: '10000' });
    const rows = () =>
      db.prepare('SELECT to_date FROM portfolio_activity_coverage').all();
    expect(rows()).toEqual([{ to_date: '2026-12-11' }]);
    db.prepare('DELETE FROM profiles WHERE id=?').run('profile-a');
    expect(rows()).toEqual([]);
  });

  it('can be added again after it is dropped', () => {
    dropActivityCoverage(db);
    dropActivityCoverage(db);
    addActivityCoverage(db);
    addActivityCoverage(db);
    expect(read({ day: '2026-12-11', price: '10000' })).toEqual([]);
  });
});

describe("an account's activity", () => {
  const buy = {
    externalId: 'buy',
    type: 'buy' as const,
    subtype: 'buy',
    securityExternalId: 'fx-index',
    quantity: { units: '2', scale: 0 },
    amount: { ...usd, scale: 4, minor: '-2000050' },
  };
  const deposit = { externalId: 'deposit', amount: dollars('20000') };
  const account = () => {
    const { accounts } = store.portfolioHoldings();
    const one = accounts.find(({ name }) => name === 'one');
    return store.portfolioAccount(one?.accountId ?? '');
  };

  it('lists its own records, the newest first, with the holding and whole cents', () => {
    read({
      broker: 'two',
      day: '2026-12-10',
      price: '10000',
      activity: [{ amount: dollars('999') }],
    });
    read({
      day: '2026-12-11',
      price: '10000',
      activity: [{ ...deposit, date: '2026-12-09' }, buy],
    });
    const { activity, holdings, activityThrough } = account();
    expect(
      activity.map(entry => [entry.date, entry.ticker, entry.amount]),
    ).toEqual([
      ['2026-12-11', FIXTURE_SECURITIES[0].ticker, dollars('-20001')],
      ['2026-12-09', null, dollars('20000')],
    ]);
    expect(activity[0].holdingId).toBe(holdings[0].holdingId);
    expect(activityThrough).toBe('2026-12-11');
  });

  it('leaves out a record the broker no longer reports', () => {
    const both = [{ ...deposit, date: '2026-12-10' }, buy];
    read({ day: '2026-12-11', price: '10000', activity: both });
    expect(account().activity).toHaveLength(2);
    read({
      day: '2026-12-14',
      price: '10000',
      activity: [{ ...buy, date: '2026-12-11' }],
    });
    expect(account().activity.map(({ type }) => type)).toEqual(['buy']);
  });

  it('says it was never read, which is not the same as none', () => {
    read({ day: '2026-12-11', price: '10000', window: null });
    expect(account()).toMatchObject({ activity: [], activityThrough: null });
  });
});

describe('one holding', () => {
  const holding = () => {
    const [{ holdingId }] = store.portfolioHoldings().positions;
    return store.portfolioHolding(holdingId);
  };
  const points = () =>
    holding().history[0].points.map(p => [
      p.date,
      p.value && p.value.minor,
      p.cost && p.cost.minor,
    ]);
  const cost = (minor: string) => ({ costBasis: dollars(minor) });

  it('lists the closes its day change is worked out from, the newest first', () => {
    read({ day: '2026-12-10', price: '10000' });
    read({ day: '2026-12-11', price: '10100' });
    // Dated again on Saturday: still Friday's close, at another broker too.
    read({ day: '2026-12-12', price: '10100' });
    read({ broker: 'two', day: '2026-12-14', price: '10200' });
    // Prices are kept with no trailing zeros.
    expect(holding().closes).toEqual([
      { day: '2026-12-14', price: { code: 'USD', units: '102', scale: 0 } },
      { day: '2026-12-11', price: { code: 'USD', units: '101', scale: 0 } },
      { day: '2026-12-10', price: { code: 'USD', units: '100', scale: 0 } },
    ]);
  });

  it('adds up its accounts by day, each keeping what it held until its next read', () => {
    read({
      broker: 'one',
      day: '2026-12-09',
      price: '10000',
      position: cost('90000'),
    });
    read({
      broker: 'two',
      day: '2026-12-10',
      price: '10000',
      shares: '5',
      position: cost('50000'),
    });
    read({
      broker: 'one',
      day: '2026-12-11',
      price: '11000',
      position: cost('90000'),
    });
    expect(points()).toEqual([
      ['2026-12-09', '100000', '90000'],
      ['2026-12-10', '150000', '140000'],
      ['2026-12-11', '160000', '140000'],
    ]);
    expect(holding().positions).toHaveLength(2);
  });

  it('has no cost on a day one account sent none, and still has its value', () => {
    read({
      broker: 'one',
      day: '2026-12-10',
      price: '10000',
      position: cost('90000'),
    });
    read({ broker: 'two', day: '2026-12-11', price: '10000' });
    expect(points()[1]).toEqual(['2026-12-11', '200000', null]);
  });

  it('says which days each account had its trades read, and leaves out one never read', () => {
    read({ broker: 'one', day: '2026-12-10', price: '10000' });
    read({ broker: 'two', day: '2026-12-11', price: '10000', window: null });
    const detail = holding();
    const one = detail.accounts.find(({ name }) => name === 'one');
    expect(detail.activityCoverage).toEqual([
      {
        accountId: one?.accountId,
        from: '2026-01-01',
        to: '2026-12-10',
        hasRefused: false,
      },
    ]);
  });

  it('ends at zero when it was sold, and keeps its page', () => {
    read({ day: '2026-12-09', price: '10000', position: cost('90000') });
    const { holdingId } = holding();
    read({ day: '2026-12-10', price: '10000', positions: [] });
    const { positions, lots, history } = store.portfolioHolding(holdingId);
    expect([positions, lots]).toEqual([[], []]);
    expect(history[0].points.map(p => p.value?.minor)).toEqual(['100000', '0']);
  });

  it("is still found by a link from before its brokers' entries were joined", () => {
    const unnamed = { ticker: null };
    read({ broker: 'one', day: '2026-12-10', price: '10000' });
    read({
      broker: 'two',
      day: '2026-12-10',
      price: '10000',
      security: unnamed,
    });
    const links = store.portfolioHoldings().positions.map(p => p.holdingId);
    expect(new Set(links).size).toBe(2);
    read({ broker: 'two', day: '2026-12-11', price: '10000' });
    const found = links.map(id => store.portfolioHolding(id));
    expect(found.map(f => f.positions.length)).toEqual([2, 2]);
    expect(new Set(found.map(f => f.holdingId)).size).toBe(1);
  });

  it('values each tax lot at the price now', () => {
    const lot = (units: string, minor: string | null, on: string) => ({
      quantity: { units, scale: 0 },
      costBasis: minor === null ? null : dollars(minor),
      purchasedOn: on,
    });
    read({
      day: '2026-12-10',
      price: '10000',
      position: {
        taxLots: [
          lot('4', '30000', '2024-05-06'),
          lot('6', null, '2025-01-07'),
        ],
      },
    });
    expect(
      holding().lots.map(l => [
        l.purchasedOn,
        l.value?.minor,
        l.unrealizedGain,
      ]),
    ).toEqual([
      ['2024-05-06', '40000', dollars('10000')],
      ['2025-01-07', '60000', null],
    ]);
    expect(holding().lots[0].isReported).toBe(true);
  });

  it.each([
    {
      name: 'a price that splits a cent',
      position: {},
      price: '1001',
      values: ['501', '500'],
    },
    {
      name: "only the broker's value",
      position: { price: null, value: dollars('3001') },
      price: '1001',
      values: ['1501', '1500'],
    },
    {
      name: 'a short',
      position: { side: 'short' as const },
      price: '1001',
      values: ['-501', '-500'],
    },
  ])('has lots that add up to the holding: $name', ({ values, ...rest }) => {
    const half = (on: string) => ({
      quantity: { units: '5', scale: 1 },
      costBasis: null,
      purchasedOn: on,
    });
    read({
      day: '2026-12-10',
      price: rest.price,
      shares: '1',
      position: {
        ...rest.position,
        taxLots: [half('2024-05-06'), half('2025-01-07')],
      },
    });
    const { positions, lots } = holding();
    expect(lots.map(({ value }) => value?.minor)).toEqual(values);
    expect(BigInt(positions[0].value?.minor ?? 0)).toBe(
      values.reduce((sum, value) => sum + BigInt(value), 0n),
    );
  });

  it('gives one undated line for a broker that sends no lots', () => {
    read({ day: '2026-12-10', price: '10000', position: cost('90000') });
    expect(holding().lots).toEqual([
      expect.objectContaining({
        isReported: false,
        purchasedOn: null,
        quantity: { units: '10', scale: 0 },
        unrealizedGain: dollars('10000'),
      }),
    ]);
  });

  it('lists only its own activity, from every account', () => {
    const of = (externalId: string, on: string) => ({
      externalId,
      date: on,
      type: 'buy' as const,
      subtype: 'buy',
      securityExternalId: 'fx-index',
      quantity: { units: '1', scale: 0 },
    });
    read({
      broker: 'one',
      day: '2026-12-11',
      price: '10000',
      activity: [of('a', '2026-12-08'), { externalId: 'b' }],
    });
    read({
      broker: 'two',
      day: '2026-12-11',
      price: '10000',
      activity: [of('a', '2026-12-09')],
    });
    expect(holding().activity.map(({ date }) => date)).toEqual([
      '2026-12-09',
      '2026-12-08',
    ]);
  });
});

// FINANCIAL_DATA.md, Cost from trades.
describe('cost from trades', () => {
  const bought = (on: string, shares: string, cents: string) => ({
    externalId: `buy-${on}`,
    date: on,
    type: 'buy' as const,
    subtype: 'buy',
    securityExternalId: 'fx-index',
    quantity: { units: shares, scale: 0 },
    price: { code: 'USD', units: cents, scale: 2 },
    amount: dollars(String(-Number(shares) * Number(cents))),
  });

  it('fills in a cost the broker leaves out, and says so on every read', () => {
    // 6 at 80.00 and 4 at 90.00: 840.00 for the 10 shares worth 1,000.00.
    read({
      day: '2026-12-10',
      price: '10000',
      activity: [
        bought('2026-02-02', '6', '8000'),
        bought('2026-05-04', '4', '9000'),
      ],
    });
    const { positions, totals } = store.portfolioHoldings();
    expect(positions[0]).toMatchObject({
      costBasis: dollars('84000'),
      unrealizedGain: dollars('16000'),
      basis: { source: 'derived', since: '2026-02-02' },
    });
    expect(totals[0]).toMatchObject({
      unrealizedGain: dollars('16000'),
      knownBasis: 1,
      unknownBasis: 0,
      derivedBasis: 1,
    });
    const { holdingId } = positions[0];
    const detail = store.portfolioHolding(holdingId);
    expect(detail.lots).toEqual([
      expect.objectContaining({
        isReported: false,
        isDerived: true,
        purchasedOn: '2026-02-02',
        quantity: { units: '6', scale: 0 },
        cost: dollars('48000'),
      }),
      expect.objectContaining({
        isDerived: true,
        purchasedOn: '2026-05-04',
        cost: dollars('36000'),
      }),
    ]);
    expect(detail.history[0].points.at(-1)?.cost).toEqual(dollars('84000'));
  });

  it('marks the totals partial when the trades explain some shares only', () => {
    read({
      day: '2026-12-10',
      price: '10000',
      activity: [bought('2026-05-04', '4', '9000')],
    });
    const { positions, totals } = store.portfolioHoldings();
    expect(positions[0]).toMatchObject({
      costBasis: null,
      unrealizedGain: null,
      basis: {
        source: 'partial',
        cost: dollars('36000'),
        quantity: { units: '4', scale: 0 },
        gap: { reason: 'before-history', historyFrom: '2026-01-01' },
      },
    });
    expect(totals[0]).toMatchObject({
      unrealizedGain: null,
      knownBasis: 0,
      unknownBasis: 1,
      partialBasis: 1,
    });
    expect(store.portfolioHolding(positions[0].holdingId).lots).toEqual([
      expect.objectContaining({
        isDerived: true,
        purchasedOn: null,
        cost: null,
      }),
      expect.objectContaining({ isDerived: true, cost: dollars('36000') }),
    ]);
  });

  it("keeps the broker's cost over the trades'", () => {
    read({
      day: '2026-12-10',
      price: '10000',
      position: { costBasis: dollars('70000') },
      activity: [bought('2026-02-02', '10', '8000')],
    });
    expect(store.portfolioHoldings().positions[0]).toMatchObject({
      costBasis: dollars('70000'),
      basis: { source: 'broker' },
    });
  });
});
