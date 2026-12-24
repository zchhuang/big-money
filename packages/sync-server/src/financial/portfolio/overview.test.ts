import { randomBytes } from 'node:crypto';

import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { applyFinancialSchema } from '#financial/schema';
import { createFinancialStore } from '#financial/store';
import { createVault } from '#plaid/vault';
import { addPerson, createOwnerTables } from '#profiles/testing';

import {
  FIXTURE_IRA,
  FIXTURE_OBSERVED_AT,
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
  it('checks a broker total read with the holdings, however old its as-of time', () => {
    // A Friday close read on Monday: the institution's time is three days
    // before the read, and it is still the total for these holdings.
    const batch = fixtureBrokerageBatch({ observedAt: '2026-12-14T12:00:00Z' });
    const [taxable, ira] = batch.accounts;
    store.ingestBatch({
      ...batch,
      accounts: [
        {
          ...taxable,
          balance: {
            current: FIXTURE_TAXABLE_TOTAL,
            asOf: '2026-12-11T21:00:00Z',
          },
        },
        ira,
      ],
    });
    expect(summary('fx-taxable').reconciliation).toMatchObject({
      status: 'reconciled',
      brokerAsOf: '2026-12-11T21:00:00Z',
    });
  });

  it('does not check the value against a broker total read apart from the holdings', () => {
    store.ingestBatch(fixtureBrokerageBatch());
    // A later read by the same connection sends a new total but leaves the
    // account's holdings out: the holdings are still the first read's.
    const later = fixtureBrokerageBatch({
      version: 2,
      observedAt: '2026-12-11T13:00:00Z',
      holdings: [{ sourceAccountId: 'fx-ira', positions: FIXTURE_IRA }],
    });
    const [taxable, ira] = later.accounts;
    store.ingestBatch({
      ...later,
      accounts: [
        {
          ...taxable,
          balance: { current: dollars('1'), asOf: '2026-12-11T13:00:00Z' },
        },
        ira,
      ],
    });
    expect(summary('fx-taxable')).toMatchObject({
      asOf: FIXTURE_OBSERVED_AT,
      reconciliation: {
        status: 'not-checked',
        reason: 'broker-total-stale',
        brokerAsOf: '2026-12-11T13:00:00Z',
      },
    });
    // Read with its holdings, the IRA is still checked.
    expect(summary('fx-ira').reconciliation).toMatchObject({
      status: 'reconciled',
    });
  });

  it("checks the value against the total from the holdings' own connection", () => {
    store.ingestBatch(fixtureBrokerageBatch());
    // A second connection reports a different total for the account, later,
    // and sends no holdings.
    const sourceB = { provider: 'fixture-broker', connectionId: 'fixture-2' };
    const definition = {
      name: 'Fixture Brokerage Taxable',
      type: 'investment' as const,
      currency: usd,
    };
    store.registerAccount(
      sourceB,
      'fx-taxable-b',
      definition,
      accountId('fx-taxable'),
    );
    store.ingestBatch({
      ...fixtureBrokerageBatch({ observedAt: '2026-12-11T13:00:00Z' }),
      source: sourceB,
      accounts: [
        {
          externalId: 'fx-taxable-b',
          definition,
          balance: { current: dollars('1'), asOf: '2026-12-11T13:00:00Z' },
        },
      ],
      holdings: [],
    });
    expect(summary('fx-taxable').reconciliation).toMatchObject({
      status: 'reconciled',
      brokerTotal: FIXTURE_TAXABLE_TOTAL,
    });
  });

  it('ends the value history on the snapshot the overview shows, across two sources', () => {
    const definition = {
      name: 'Fixture Brokerage Taxable',
      type: 'investment' as const,
      currency: usd,
    };
    // Source A reads the account on day 1 ...
    store.ingestBatch(
      fixtureBrokerageBatch({ observedAt: '2026-12-01T12:00:00Z' }),
    );
    // ... source B, a second connection to it, reads it once on day 5 ...
    const sourceB = { provider: 'fixture-broker', connectionId: 'fixture-2' };
    store.registerAccount(
      sourceB,
      'fx-taxable-b',
      definition,
      accountId('fx-taxable'),
    );
    store.ingestBatch({
      ...fixtureBrokerageBatch({ observedAt: '2026-12-05T12:00:00Z' }),
      source: sourceB,
      accounts: [{ externalId: 'fx-taxable-b', definition }],
      holdings: [
        {
          sourceAccountId: 'fx-taxable-b',
          positions: FIXTURE_TAXABLE.filter(
            p => p.securityExternalId === 'fx-usd',
          ),
        },
      ],
    });
    // ... and A reads the same holdings again through day 10.
    store.ingestBatch(
      fixtureBrokerageBatch({ version: 2, observedAt: '2026-12-10T12:00:00Z' }),
    );

    const detail = store.portfolioAccount(accountId('fx-taxable'), {
      now: friday,
    });
    expect(detail.account.source).toEqual(FIXTURE_SOURCE);
    expect(detail.account.total).toEqual(FIXTURE_TAXABLE_TOTAL);
    expect(detail.history.map(p => [p.date, p.value?.minor])).toEqual([
      ['2026-12-01', '327577'],
      ['2026-12-05', '34012'],
      // A read again after B: A's holdings are current from then on.
      ['2026-12-10', '327577'],
    ]);
  });

  it('counts a gift with a known $0 basis as gain, and a short as unknown gain', () => {
    const [index, , growth, , , cash] = FIXTURE_TAXABLE;
    store.ingestBatch(
      fixtureBrokerageBatch({
        holdings: [
          {
            sourceAccountId: 'fx-taxable',
            positions: [
              // A gift: the basis is known, and it is zero.
              { ...growth, costBasis: dollars('0') },
              // A short sale of 3 FXIDX at 101.25.
              {
                ...index,
                side: 'short',
                quantity: { units: '3', scale: 0 },
                value: dollars('-30375'),
                costBasis: dollars('30000'),
              },
              cash,
            ],
          },
        ],
      }),
    );
    const detail = store.portfolioAccount(accountId('fx-taxable'), {
      now: friday,
    });
    expect(detail.account).toMatchObject({
      // 20.01 − 303.75 + 340.12.
      total: dollars('5638'),
      unrealizedGain: dollars('2001'),
      knownBasis: 1,
      unknownBasis: 1,
    });
    expect(
      detail.holdings.map(h => [
        h.side,
        h.value?.minor,
        h.unrealizedGain?.minor ?? null,
      ]),
    ).toEqual([
      ['long', '34012', null],
      ['long', '2001', '2001'],
      ['short', '-30375', null],
    ]);
  });

  it('gives an unknown gain, not zero, when no holding has a known basis', () => {
    // The taxable account holds only the bond fund (basis unknown) and cash.
    const bondAndCash = FIXTURE_TAXABLE.filter(p =>
      ['fx-bond', 'fx-usd'].includes(p.securityExternalId),
    );
    store.ingestBatch(
      fixtureBrokerageBatch({
        holdings: [{ sourceAccountId: 'fx-taxable', positions: bondAndCash }],
      }),
    );
    expect(summary('fx-taxable')).toMatchObject({
      total: dollars('36513'),
      unrealizedGain: null,
      knownBasis: 0,
      unknownBasis: 1,
    });
    // Only that account is valued: the total's gain is unknown too.
    expect(store.portfolioOverview({ now: friday }).totals).toMatchObject([
      { unrealizedGain: null, knownBasis: 0, unknownBasis: 1 },
    ]);

    // With the IRA (two known) the total is partial: its known part, with
    // both counts.
    store.ingestBatch(
      fixtureBrokerageBatch({
        version: 2,
        holdings: [
          { sourceAccountId: 'fx-taxable', positions: bondAndCash },
          { sourceAccountId: 'fx-ira', positions: FIXTURE_IRA },
        ],
      }),
    );
    expect(summary('fx-ira')).toMatchObject({ knownBasis: 2, unknownBasis: 0 });
    expect(store.portfolioOverview({ now: friday }).totals).toMatchObject([
      { unrealizedGain: dollars('55000'), knownBasis: 2, unknownBasis: 1 },
    ]);
  });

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
      knownBasis: 3,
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
        knownBasis: 5,
        unknownBasis: 1,
        derivedBasis: 0,
        partialBasis: 0,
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
      // The fixture's trades were never read.
      basis: { source: 'unknown', gap: { reason: 'no-history' } },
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

  // The screen's "unknown, never zero" (desktop-client PortfolioPage.test
  // builds its payload from this shape).
  it('gives an unknown value and cash, not zero, when every holding is unpriced', () => {
    const unpriced = FIXTURE_IRA.map(position => ({
      ...position,
      price: null,
      value: null,
      costBasis: null,
    }));
    store.ingestBatch(
      fixtureBrokerageBatch({
        holdings: [{ sourceAccountId: 'fx-ira', positions: unpriced }],
      }),
    );
    expect(summary('fx-ira')).toMatchObject({
      state: 'valued',
      total: null,
      cash: null,
      unrealizedGain: null,
      holdings: FIXTURE_IRA.length,
      unknownValues: FIXTURE_IRA.length,
      reconciliation: { status: 'not-checked', reason: 'values-unknown' },
    });
    // The only valued account: the sum is unknown too.
    expect(store.portfolioOverview({ now: friday }).totals).toEqual([
      expect.objectContaining({
        total: null,
        cash: null,
        unrealizedGain: null,
        accounts: 1,
        unknownValues: FIXTURE_IRA.length,
      }),
    ]);
    const { history } = store.portfolioAccount(accountId('fx-ira'), {
      now: friday,
    });
    expect(history.at(-1)).toMatchObject({
      value: null,
      unknownValues: FIXTURE_IRA.length,
    });
  });

  it('adds up the known accounts, partial, beside one with every holding unpriced', () => {
    store.ingestBatch(
      fixtureBrokerageBatch({
        holdings: [
          { sourceAccountId: 'fx-taxable', positions: FIXTURE_TAXABLE },
          {
            sourceAccountId: 'fx-ira',
            positions: FIXTURE_IRA.map(position => ({
              ...position,
              price: null,
              value: null,
              costBasis: null,
            })),
          },
        ],
      }),
    );
    const taxable = summary('fx-taxable');
    expect(store.portfolioOverview({ now: friday }).totals).toEqual([
      expect.objectContaining({
        total: FIXTURE_TAXABLE_TOTAL,
        cash: taxable.cash,
        accounts: 2,
        unknownValues: FIXTURE_IRA.length,
      }),
    ]);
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

  it("values a holding at a newer close, and checks the broker's own figures against its total", () => {
    // The broker prices FXGRO at 39.90 on 12-10, and its total and value
    // add up at that price; the source's close for 12-10 is 40.01.
    const positions = FIXTURE_TAXABLE.map(position =>
      position.securityExternalId === 'fx-growth'
        ? {
            ...position,
            price: { code: 'USD', units: '3990', scale: 2 },
            value: dollars('1995'),
          }
        : position,
    );
    const [taxable, ira] = fixtureBrokerageBatch().accounts;
    store.ingestBatch(
      fixtureBrokerageBatch({
        accounts: [
          {
            ...taxable,
            balance: { current: dollars('327571'), asOf: FIXTURE_OBSERVED_AT },
          },
          ira,
        ],
        holdings: [{ sourceAccountId: 'fx-taxable', positions }],
      }),
    );
    const detail = store.portfolioAccount(accountId('fx-taxable'), {
      now: friday,
    });
    expect(detail.account.total).toEqual(FIXTURE_TAXABLE_TOTAL);
    expect(detail.account.reconciliation).toMatchObject({
      status: 'reconciled',
      holdingBreaks: 0,
    });
    expect(detail.holdings.find(h => h.ticker === 'FXGRO')).toMatchObject({
      price: { code: 'USD', units: '4001', scale: 2 },
      value: dollars('2001'),
      valueBreak: null,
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
      {
        date: '2026-12-11',
        value: FIXTURE_TAXABLE_TOTAL,
        unknownValues: 0,
        added: null,
        addedSince: null,
      },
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
      {
        date: '2026-12-11',
        value: dollars('327577'),
        unknownValues: 0,
        added: null,
        addedSince: null,
      },
      {
        date: '2026-12-14',
        value: dollars('328828'),
        unknownValues: 0,
        added: null,
        addedSince: null,
      },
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
      dailyValues: {},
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
