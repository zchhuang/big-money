import { randomBytes } from 'node:crypto';

import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { applyFinancialSchema } from '#financial/schema';
import { createFinancialStore } from '#financial/store';
import { createVault } from '#plaid/vault';
import { addPerson, createOwnerTables } from '#profiles/testing';

import {
  FIXTURE_IRA,
  FIXTURE_SOURCE,
  FIXTURE_TAXABLE,
  FIXTURE_TAXABLE_TOTAL,
  fixtureBrokerageBatch,
} from './testing';

const usd = { code: 'USD', scale: 2 };
const dollars = (minor: string) => ({ ...usd, minor });
const vault = createVault(randomBytes(32));
// The fixture's prices are as of Thursday 2026-12-10; Friday is the next
// trading day, so they are fresh on Friday.
const friday = new Date('2026-12-11T18:00:00Z');
let db: Database.Database;
let store: ReturnType<typeof createFinancialStore>;

function accountId(externalId: string, target = store) {
  return target.resolveAccount(FIXTURE_SOURCE, externalId).id;
}
function summary(externalId: string, now = friday) {
  const found = store
    .portfolioOverview({ now })
    .accounts.find(a => a.accountId === accountId(externalId));
  if (!found) throw new Error('account missing from the overview');
  return found;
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

describe('portfolio overview', () => {
  it('values the fixture brokerage and reconciles it to the broker within a cent per holding', () => {
    store.ingestBatch(fixtureBrokerageBatch());
    const overview = store.portfolioOverview({ now: friday });

    expect(summary('fx-taxable')).toMatchObject({
      name: 'Fixture Brokerage Taxable',
      state: 'valued',
      source: FIXTURE_SOURCE,
      priceAsOf: '2026-12-10',
      // Rounded holding by holding: 3,275.77. Rounding the exact sum
      // (3,275.755) once would give 3,275.76.
      total: FIXTURE_TAXABLE_TOTAL,
      // Sweep 1,500.00 and settled cash 340.12.
      cash: dollars('184012'),
      // 265.63 + 5.01 + 35.00; the bond fund's basis is unknown.
      unrealizedGain: dollars('30564'),
      holdings: 6,
      unknownValues: 0,
      unknownBasis: 1,
      stale: null,
      reconciliation: {
        status: 'reconciled',
        brokerTotal: FIXTURE_TAXABLE_TOTAL,
        difference: dollars('0'),
        tolerance: dollars('6'),
        holdingBreaks: 0,
      },
    });
    expect(summary('fx-ira')).toMatchObject({
      total: dollars('456234'),
      cash: dollars('1234'),
      unrealizedGain: dollars('55000'),
      unknownBasis: 0,
      reconciliation: { status: 'reconciled', difference: dollars('0') },
    });
    expect(overview.totals).toEqual([
      {
        currency: usd,
        total: dollars('783811'),
        cash: dollars('185246'),
        unrealizedGain: dollars('85564'),
        accounts: 2,
        unknownValues: 0,
        unknownBasis: 1,
        unreconciled: 0,
        stale: 0,
      },
    ]);
  });

  it('shows a missing basis as unknown, never as zero', () => {
    store.ingestBatch(fixtureBrokerageBatch());
    const { holdings } = store.portfolioAccount(accountId('fx-taxable'), {
      now: friday,
    });
    const bond = holdings.find(h => h.ticker === 'FXBND');
    expect(bond).toMatchObject({
      value: dollars('2501'),
      valueFrom: 'price',
      costBasis: null,
      unrealizedGain: null,
    });
    const index = holdings.find(h => h.ticker === 'FXIDX');
    // 1,265.63 of 3,275.77.
    expect(index).toMatchObject({
      costBasis: dollars('100000'),
      unrealizedGain: dollars('26563'),
      weight: 38.64,
      valueBreak: null,
    });
    // Cash has no gain, and is not counted as unknown.
    const sweep = holdings.find(h => h.ticker === 'FXMMF');
    expect(sweep).toMatchObject({ isCash: true, unrealizedGain: null });
  });

  it("values a position without a price at the broker's own value", () => {
    store.ingestBatch(fixtureBrokerageBatch());
    const { holdings } = store.portfolioAccount(accountId('fx-ira'), {
      now: friday,
    });
    expect(
      holdings.find(h => h.name === 'Fixture Private Placement'),
    ).toMatchObject({
      price: null,
      value: dollars('50000'),
      valueFrom: 'broker',
      unrealizedGain: dollars('10000'),
    });
  });

  it('marks the total partial and skips the check when a value is unknown', () => {
    const [index, , cash] = FIXTURE_IRA;
    store.ingestBatch(
      fixtureBrokerageBatch({
        holdings: [
          {
            sourceAccountId: 'fx-ira',
            positions: [
              index,
              {
                ...FIXTURE_IRA[1],
                price: null,
                value: null,
                costBasis: null,
              },
              cash,
            ],
          },
        ],
      }),
    );
    expect(summary('fx-ira')).toMatchObject({
      total: dollars('406234'),
      unknownValues: 1,
      unknownBasis: 1,
      reconciliation: { status: 'not-checked', reason: 'values-unknown' },
    });
  });

  it('is unreconciled when the broker total is off by more than a cent per holding', () => {
    store.ingestBatch(fixtureBrokerageBatch());
    store.ingestBatch(
      fixtureBrokerageBatch({
        version: 2,
        observedAt: '2026-12-11T13:00:00Z',
        accounts: fixtureBrokerageBatch().accounts.map(account =>
          account.externalId === 'fx-taxable'
            ? {
                ...account,
                balance: {
                  current: dollars('327584'),
                  asOf: '2026-12-11T13:00:00Z',
                },
              }
            : account,
        ),
      }),
    );
    expect(summary('fx-taxable').reconciliation).toEqual({
      status: 'unreconciled',
      brokerTotal: dollars('327584'),
      brokerAsOf: '2026-12-11T13:00:00Z',
      difference: dollars('-7'),
      tolerance: dollars('6'),
      holdingBreaks: 0,
    });
    expect(
      store.portfolioOverview({ now: friday }).totals[0].unreconciled,
    ).toBe(1);
  });

  it("counts a holding off the broker's own value as a break", () => {
    const positions = FIXTURE_TAXABLE.map(position =>
      position.securityExternalId === 'fx-growth'
        ? { ...position, value: dollars('2003') }
        : position,
    );
    store.ingestBatch(
      fixtureBrokerageBatch({
        holdings: [{ sourceAccountId: 'fx-taxable', positions }],
      }),
    );
    const detail = store.portfolioAccount(accountId('fx-taxable'), {
      now: friday,
    });
    expect(detail.account.reconciliation).toMatchObject({
      status: 'unreconciled',
      holdingBreaks: 1,
    });
    expect(detail.holdings.find(h => h.ticker === 'FXGRO')).toMatchObject({
      value: dollars('2001'),
      valueBreak: dollars('-2'),
    });
  });

  it('is stale when prices are older than the last weekday, or the refresh left the account out', () => {
    store.ingestBatch(fixtureBrokerageBatch());
    // Tuesday: the last close is Monday's, and the prices are Thursday's.
    expect(
      summary('fx-taxable', new Date('2026-12-15T12:00:00Z')).stale,
    ).toEqual({ reason: 'price-old', lastSeenAt: '2026-12-11T12:00:00Z' });
    // Over the weekend, Thursday's prices are still the last close but one;
    // Monday they are stale.
    expect(
      summary('fx-taxable', new Date('2026-12-14T12:00:00Z')).stale,
    ).toMatchObject({ reason: 'price-old' });
    // The connection's next refresh no longer returns the IRA.
    const later = fixtureBrokerageBatch({
      version: 2,
      observedAt: '2026-12-11T14:00:00Z',
    });
    store.ingestBatch({
      ...later,
      accounts: later.accounts.filter(a => a.externalId === 'fx-taxable'),
      holdings: later.holdings?.filter(h => h.sourceAccountId === 'fx-taxable'),
    });
    expect(summary('fx-ira').stale).toEqual({
      reason: 'not-in-last-refresh',
      lastSeenAt: '2026-12-11T12:00:00Z',
    });
    expect(summary('fx-taxable').stale).toBeNull();
  });

  it('lists an investment account with no holdings yet, and leaves other accounts out', () => {
    store.ingestBatch(
      fixtureBrokerageBatch({
        holdings: [
          { sourceAccountId: 'fx-taxable', positions: FIXTURE_TAXABLE },
        ],
        accounts: [
          ...fixtureBrokerageBatch().accounts,
          {
            externalId: 'fx-checking',
            definition: {
              name: 'Fixture checking',
              type: 'bank',
              currency: usd,
            },
          },
        ],
      }),
    );
    const { accounts, totals } = store.portfolioOverview({ now: friday });
    expect(accounts.map(a => a.name).sort()).toEqual([
      'Fixture Brokerage IRA',
      'Fixture Brokerage Taxable',
    ]);
    expect(summary('fx-ira')).toMatchObject({
      state: 'no-holdings',
      total: null,
      reconciliation: { status: 'not-checked', reason: 'no-holdings' },
    });
    expect(totals[0]).toMatchObject({
      accounts: 1,
      total: FIXTURE_TAXABLE_TOTAL,
    });
  });
});

describe('portfolio value history', () => {
  it('writes nothing when the same snapshot is read again, and one point for a changed price', () => {
    store.ingestBatch(fixtureBrokerageBatch());
    const reread = store.ingestBatch(
      fixtureBrokerageBatch({ version: 2, observedAt: '2026-12-12T12:00:00Z' }),
    );
    expect(reread.portfolio?.snapshots).toEqual({
      written: 0,
      unchanged: 2,
      stale: 0,
    });
    const taxable = accountId('fx-taxable');
    expect(store.portfolioAccount(taxable, { now: friday }).history).toEqual([
      { date: '2026-12-11', value: FIXTURE_TAXABLE_TOTAL, unknownValues: 0 },
    ]);

    // The index fund rises to 102.25 on Monday: 12.5 more dollars.
    const repriced = FIXTURE_TAXABLE.map(position =>
      position.securityExternalId === 'fx-index'
        ? {
            ...position,
            price: { code: 'USD', units: '10225', scale: 2 },
            priceAsOf: '2026-12-14',
            value: dollars('127813'),
          }
        : position,
    );
    store.ingestBatch(
      fixtureBrokerageBatch({
        version: 3,
        observedAt: '2026-12-14T12:00:00Z',
        holdings: [{ sourceAccountId: 'fx-taxable', positions: repriced }],
      }),
    );
    // Two reads the same day keep the later.
    store.ingestBatch(
      fixtureBrokerageBatch({
        version: 4,
        observedAt: '2026-12-14T20:00:00Z',
        holdings: [
          {
            sourceAccountId: 'fx-taxable',
            positions: repriced.map(position =>
              position.securityExternalId === 'fx-usd'
                ? {
                    ...position,
                    quantity: { units: '34013', scale: 2 },
                    value: dollars('34013'),
                  }
                : position,
            ),
          },
        ],
      }),
    );
    expect(store.portfolioAccount(taxable, { now: friday }).history).toEqual([
      { date: '2026-12-11', value: dollars('327577'), unknownValues: 0 },
      { date: '2026-12-14', value: dollars('328828'), unknownValues: 0 },
    ]);
  });
});

describe('portfolio reads and owners', () => {
  it("reads another profile's account as not found", () => {
    store.ingestBatch(fixtureBrokerageBatch());
    const other = createFinancialStore(db, vault, 'profile-b');
    const taxable = accountId('fx-taxable');
    expect(() => other.portfolioAccount(taxable, { now: friday })).toThrow(
      'financial-account-not-found',
    );
    expect(other.portfolioOverview({ now: friday })).toEqual({
      accounts: [],
      totals: [],
    });
  });

  it('refuses an account that is not an investment account', () => {
    store.ingestBatch(
      fixtureBrokerageBatch({
        accounts: [
          ...fixtureBrokerageBatch().accounts,
          {
            externalId: 'fx-checking',
            definition: {
              name: 'Fixture checking',
              type: 'bank',
              currency: usd,
            },
          },
        ],
      }),
    );
    expect(() =>
      store.portfolioAccount(accountId('fx-checking'), { now: friday }),
    ).toThrow('financial-portfolio-account-not-investment');
  });
});
