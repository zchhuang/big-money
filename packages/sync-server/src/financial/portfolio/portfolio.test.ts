import { randomBytes } from 'node:crypto';

import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { SourceBatch } from '#financial/models';
import { applyFinancialSchema } from '#financial/schema';
import { createFinancialStore } from '#financial/store';
import { createVault } from '#plaid/vault';
import { addPerson, createOwnerTables } from '#profiles/testing';

import type { SourceActivity, SourcePosition, SourceSecurity } from './models';

// An invented brokerage: one investment account, one checking account.
const usd = { code: 'USD', scale: 2 };
const source = { provider: 'fixture-broker', connectionId: 'broker-1' };
const vault = createVault(randomBytes(32));
let db: Database.Database;
let store: ReturnType<typeof createFinancialStore>;

function security(patch: Partial<SourceSecurity> = {}): SourceSecurity {
  return {
    externalId: 'sec-fund',
    name: 'Fixture Index Fund',
    ticker: 'FIXT',
    figi: null,
    type: 'mutual fund',
    subtype: null,
    isCashEquivalent: false,
    closePrice: { code: 'USD', units: '10125', scale: 2 },
    closePriceAsOf: '2026-12-10',
    ...patch,
  };
}
function position(patch: Partial<SourcePosition> = {}): SourcePosition {
  return {
    securityExternalId: 'sec-fund',
    side: 'long',
    quantity: { units: '125', scale: 1 },
    price: { code: 'USD', units: '10125', scale: 2 },
    priceAsOf: '2026-12-10',
    value: { ...usd, minor: '126563' },
    costBasis: null,
    taxLots: [],
    ...patch,
  };
}
function activity(patch: Partial<SourceActivity> = {}): SourceActivity {
  return {
    externalId: 'act-buy',
    sourceAccountId: 'brokerage',
    securityExternalId: 'sec-fund',
    date: '2026-12-01',
    type: 'buy',
    subtype: 'buy',
    quantity: { units: '25', scale: 1 },
    price: { code: 'USD', units: '10000', scale: 2 },
    amount: { ...usd, minor: '-25000' },
    fees: null,
    description: 'Bought Fixture Index Fund',
    ...patch,
  };
}
function batch(patch: Partial<SourceBatch> = {}): SourceBatch {
  return {
    source,
    version: 1,
    observedAt: '2026-12-11T12:00:00Z',
    accounts: [
      {
        externalId: 'brokerage',
        definition: {
          name: 'Fixture brokerage',
          type: 'investment',
          currency: usd,
        },
      },
      {
        externalId: 'checking',
        definition: { name: 'Fixture checking', type: 'bank', currency: usd },
      },
    ],
    transactions: [],
    coverage: { kind: 'partial', removed: [] },
    rejected: [],
    securities: [security()],
    holdings: [{ sourceAccountId: 'brokerage', positions: [position()] }],
    activity: {
      window: { from: '2026-11-01', to: '2026-12-11' },
      readAt: '2026-12-11T12:00:00Z',
      records: [activity()],
    },
    ...patch,
  };
}
function brokerage(target = store) {
  return target.resolveAccount(source, 'brokerage').id;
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

describe('portfolio ingestion', () => {
  it('stores securities, a holdings snapshot and activity from one batch', () => {
    const summary = store.ingestBatch(batch());
    expect(summary.rejected).toEqual([]);
    expect(summary.portfolio).toEqual({
      securities: { created: 1, updated: 0, unchanged: 0, stale: 0 },
      snapshots: { written: 1, unchanged: 0, stale: 0 },
      activity: { created: 1, updated: 0, unchanged: 0, stale: 0, missing: 0 },
    });
    const [fund] = store.portfolio.securities();
    expect(fund).toEqual({
      id: expect.any(String),
      name: 'Fixture Index Fund',
      ticker: 'FIXT',
      figi: null,
      type: 'mutual fund',
      subtype: null,
      isCashEquivalent: false,
      closePrice: { code: 'USD', units: '10125', scale: 2 },
      closePriceAsOf: '2026-12-10',
    });
    const snapshot = store.portfolio.latestHoldings(brokerage());
    expect(snapshot).toMatchObject({
      accountId: brokerage(),
      source,
      version: 1,
      observedAt: '2026-12-11T12:00:00Z',
      positions: [
        {
          securityId: fund.id,
          side: 'long',
          quantity: { units: '125', scale: 1 },
          // Unknown basis stays unknown.
          costBasis: null,
        },
      ],
    });
    expect(store.portfolio.activity(brokerage())).toEqual([
      expect.objectContaining({
        accountId: brokerage(),
        securityId: fund.id,
        type: 'buy',
        amount: { ...usd, minor: '-25000' },
        version: 1,
        source,
      }),
    ]);
  });

  it('writes nothing when the same batch, or the same content later, is read again', () => {
    store.ingestBatch(batch());
    const replay = store.ingestBatch(batch());
    const later = store.ingestBatch(
      batch({ version: 2, observedAt: '2026-12-12T12:00:00Z' }),
    );
    for (const summary of [replay, later]) {
      expect(summary.portfolio).toEqual({
        securities: { created: 0, updated: 0, unchanged: 1, stale: 0 },
        snapshots: { written: 0, unchanged: 1, stale: 0 },
        activity: {
          created: 0,
          updated: 0,
          unchanged: 1,
          stale: 0,
          missing: 0,
        },
      });
    }
    expect(store.portfolio.holdingHistory(brokerage())).toHaveLength(1);
    expect(store.portfolio.securities()).toHaveLength(1);
  });

  it('writes one new snapshot when a price changes, and keeps the earlier one', () => {
    store.ingestBatch(batch());
    const repriced = position({
      price: { code: 'USD', units: '10250', scale: 2 },
      value: { ...usd, minor: '128125' },
    });
    const summary = store.ingestBatch(
      batch({
        version: 2,
        observedAt: '2026-12-12T12:00:00Z',
        holdings: [{ sourceAccountId: 'brokerage', positions: [repriced] }],
      }),
    );
    expect(summary.portfolio?.snapshots).toEqual({
      written: 1,
      unchanged: 0,
      stale: 0,
    });
    const history = store.portfolio.holdingHistory(brokerage());
    expect(history.map(entry => entry.version)).toEqual([1, 2]);
    expect(
      store.portfolio.latestHoldings(brokerage())?.positions[0].price,
      // Stored at its smallest scale.
    ).toEqual({ code: 'USD', units: '1025', scale: 1 });
  });

  it('ignores an older read that arrives after a newer one', () => {
    const sold = batch({
      version: 2,
      holdings: [{ sourceAccountId: 'brokerage', positions: [] }],
      activity: {
        window: { from: '2026-11-01', to: '2026-12-11' },
        readAt: '2026-12-11T12:00:00Z',
        records: [activity({ description: 'Corrected description' })],
      },
    });
    store.ingestBatch(sold);
    const summary = store.ingestBatch(batch());
    expect(summary.portfolio?.snapshots.stale).toBe(1);
    expect(summary.portfolio?.activity.stale).toBe(1);
    expect(store.portfolio.latestHoldings(brokerage())?.positions).toEqual([]);
    expect(store.portfolio.activity(brokerage())[0].description).toBe(
      'Corrected description',
    );
  });

  it('writes nothing when the source lists the same positions in another order', () => {
    const short = position({
      side: 'short',
      quantity: { units: '3', scale: 0 },
    });
    store.ingestBatch(
      batch({
        holdings: [
          { sourceAccountId: 'brokerage', positions: [position(), short] },
        ],
      }),
    );
    const summary = store.ingestBatch(
      batch({
        version: 2,
        holdings: [
          { sourceAccountId: 'brokerage', positions: [short, position()] },
        ],
      }),
    );
    expect(summary.portfolio?.snapshots.unchanged).toBe(1);
    expect(store.portfolio.holdingHistory(brokerage())).toHaveLength(1);
  });

  it('treats a read older than one that repeated the latest state as stale', () => {
    // Version 3 repeats version 1; version 2 arrives last and is older.
    store.ingestBatch(batch());
    store.ingestBatch(batch({ version: 3 }));
    const summary = store.ingestBatch(
      batch({
        version: 2,
        holdings: [{ sourceAccountId: 'brokerage', positions: [] }],
        activity: {
          window: { from: '2026-11-01', to: '2026-12-11' },
          readAt: '2026-12-11T12:00:00Z',
          records: [activity({ description: 'Older text' })],
        },
      }),
    );
    expect(summary.portfolio?.snapshots.stale).toBe(1);
    expect(summary.portfolio?.activity.stale).toBe(1);
    expect(store.portfolio.holdingHistory(brokerage())).toHaveLength(1);
  });

  it('takes the latest snapshot by version, not by receipt time', () => {
    store.ingestBatch(batch({ observedAt: '2026-12-11T12:00:05Z' }));
    store.ingestBatch(
      batch({
        version: 2,
        observedAt: '2026-12-11T12:00:01Z',
        holdings: [{ sourceAccountId: 'brokerage', positions: [] }],
      }),
    );
    expect(store.portfolio.latestHoldings(brokerage())?.version).toBe(2);
    expect(
      store.portfolio.holdingHistory(brokerage()).map(entry => entry.version),
    ).toEqual([1, 2]);
  });

  it('says when a snapshot was last read again', () => {
    store.ingestBatch(batch());
    store.ingestBatch(
      batch({ version: 4, observedAt: '2026-12-20T08:00:00Z' }),
    );
    expect(store.portfolio.latestHoldings(brokerage())).toMatchObject({
      version: 1,
      observedAt: '2026-12-11T12:00:00Z',
      confirmedVersion: 4,
      confirmedAt: '2026-12-20T08:00:00Z',
    });
    // An older read does not move it back.
    store.ingestBatch(
      batch({ version: 3, observedAt: '2026-12-21T08:00:00Z' }),
    );
    expect(store.portfolio.latestHoldings(brokerage())).toMatchObject({
      confirmedVersion: 4,
      confirmedAt: '2026-12-20T08:00:00Z',
    });
  });

  it('rejects every position set when a batch lists one account twice', () => {
    const summary = store.ingestBatch(
      batch({
        holdings: [
          { sourceAccountId: 'brokerage', positions: [position()] },
          { sourceAccountId: 'brokerage', positions: [] },
        ],
      }),
    );
    expect(summary.rejected).toEqual([
      {
        kind: 'holding',
        externalId: 'brokerage',
        reason: 'financial-duplicate-holdings',
      },
      {
        kind: 'holding',
        externalId: 'brokerage',
        reason: 'financial-duplicate-holdings',
      },
    ]);
    expect(store.portfolio.latestHoldings(brokerage())).toBeNull();
  });

  it('writes nothing when only the order of tax lots changed', () => {
    const lots = [
      {
        quantity: { units: '5', scale: 0 },
        costBasis: { ...usd, minor: '50000' },
        purchasedOn: '2025-01-02',
      },
      {
        quantity: { units: '75', scale: 1 },
        costBasis: null,
        purchasedOn: '2025-06-30',
      },
    ];
    store.ingestBatch(
      batch({
        holdings: [
          {
            sourceAccountId: 'brokerage',
            positions: [position({ taxLots: lots })],
          },
        ],
      }),
    );
    const summary = store.ingestBatch(
      batch({
        version: 2,
        holdings: [
          {
            sourceAccountId: 'brokerage',
            positions: [position({ taxLots: [...lots].reverse() })],
          },
        ],
      }),
    );
    expect(summary.portfolio?.snapshots.unchanged).toBe(1);
  });

  it('counts an older read of a security as stale', () => {
    store.ingestBatch(
      batch({ version: 2, securities: [security({ ticker: 'NEW' })] }),
    );
    const summary = store.ingestBatch(batch());
    expect(summary.portfolio?.securities).toEqual({
      created: 0,
      updated: 0,
      unchanged: 0,
      stale: 1,
    });
    expect(store.portfolio.securities()[0].ticker).toBe('NEW');
  });

  it('reports the latest version that read an activity record', () => {
    store.ingestBatch(batch());
    store.ingestBatch(batch({ version: 5 }));
    expect(store.portfolio.activity(brokerage())[0].version).toBe(5);
  });

  it('takes the latest snapshot across sources by when it was last read', () => {
    // A second connection feeds the same account (a relink, say) and its
    // version counter starts lower than the first one's.
    const relink = { provider: 'fixture-broker', connectionId: 'broker-2' };
    store.ingestBatch(batch({ version: 5 }));
    store.registerAccount(
      relink,
      'brokerage-again',
      { name: 'Fixture brokerage', type: 'investment', currency: usd },
      brokerage(),
    );
    store.ingestBatch(
      batch({
        source: relink,
        version: 1,
        observedAt: '2026-12-12T12:00:00Z',
        accounts: [
          {
            externalId: 'brokerage-again',
            definition: {
              name: 'Fixture brokerage',
              type: 'investment',
              currency: usd,
            },
          },
        ],
        holdings: [{ sourceAccountId: 'brokerage-again', positions: [] }],
        activity: undefined,
      }),
    );
    expect(store.portfolio.latestHoldings(brokerage())).toMatchObject({
      source: relink,
      positions: [],
    });
    // History keeps each source's series apart, each oldest first.
    expect(
      store.portfolio
        .holdingHistory(brokerage())
        .map(entry => [entry.source.connectionId, entry.version]),
    ).toEqual([
      ['broker-1', 5],
      ['broker-2', 1],
    ]);
    // The first connection reading its old state again does not make it
    // current: it was confirmed, but earlier than the relink's read.
    store.ingestBatch(
      batch({ version: 6, observedAt: '2026-12-11T13:00:00Z' }),
    );
    expect(store.portfolio.latestHoldings(brokerage())?.source).toEqual(relink);
  });

  it('moves activity the source reassigned to another account', () => {
    const ira = {
      externalId: 'ira',
      definition: {
        name: 'Fixture IRA',
        type: 'investment' as const,
        currency: usd,
      },
    };
    const accounts = [...batch().accounts, ira];
    store.ingestBatch(batch({ accounts }));
    store.ingestBatch(
      batch({
        version: 2,
        accounts,
        activity: {
          window: { from: '2026-11-01', to: '2026-12-11' },
          readAt: '2026-12-11T12:00:00Z',
          records: [activity({ sourceAccountId: 'ira' })],
        },
      }),
    );
    const iraId = store.resolveAccount(source, 'ira').id;
    expect(store.portfolio.activity(brokerage())).toEqual([]);
    expect(store.portfolio.activity(iraId)).toEqual([
      expect.objectContaining({ accountId: iraId }),
    ]);
  });

  it('rejects malformed records instead of failing the batch', () => {
    const malformed = JSON.parse('null');
    const summary = store.ingestBatch(
      batch({
        securities: [security(), malformed],
        holdings: [
          { sourceAccountId: 'brokerage', positions: [position(), malformed] },
          malformed,
        ],
        activity: {
          window: { from: '2026-11-01', to: '2026-12-11' },
          readAt: '2026-12-11T12:00:00Z',
          records: [activity(), malformed],
        },
      }),
    );
    expect(summary.rejected).toEqual([
      {
        kind: 'security',
        externalId: '(malformed)',
        reason: 'invalid-financial-security',
      },
      {
        kind: 'holding',
        externalId: 'brokerage',
        reason: 'invalid-financial-position',
      },
      {
        kind: 'holding',
        externalId: '(malformed)',
        reason: 'invalid-financial-holdings',
      },
      {
        kind: 'activity',
        externalId: '(malformed)',
        reason: 'invalid-financial-activity',
      },
    ]);
    expect(summary.portfolio?.activity.created).toBe(1);
  });

  it('rejects a position whose tax lot is malformed', () => {
    const summary = store.ingestBatch(
      batch({
        holdings: [
          {
            sourceAccountId: 'brokerage',
            positions: [position({ taxLots: [JSON.parse('null')] })],
          },
        ],
      }),
    );
    expect(summary.rejected).toEqual([
      {
        kind: 'holding',
        externalId: 'brokerage',
        reason: 'invalid-financial-position',
      },
    ]);
  });

  it('fails the batch with a reason when the activity window is missing', () => {
    expect(() =>
      store.ingestBatch(batch({ activity: JSON.parse('{"records":[]}') })),
    ).toThrow('invalid-financial-batch');
  });

  it('treats the same number at another scale as the same', () => {
    store.ingestBatch(batch());
    const summary = store.ingestBatch(
      batch({
        version: 2,
        securities: [
          security({ closePrice: { code: 'USD', units: '1012500', scale: 4 } }),
        ],
        holdings: [
          {
            sourceAccountId: 'brokerage',
            positions: [
              position({
                quantity: { units: '12500', scale: 3 },
                price: { code: 'USD', units: '101250', scale: 3 },
              }),
            ],
          },
        ],
        activity: {
          window: { from: '2026-11-01', to: '2026-12-11' },
          readAt: '2026-12-11T12:00:00Z',
          records: [activity({ quantity: { units: '250', scale: 2 } })],
        },
      }),
    );
    expect(summary.portfolio).toMatchObject({
      securities: { unchanged: 1 },
      snapshots: { unchanged: 1 },
      activity: { unchanged: 1 },
    });
  });

  it('stores an empty snapshot when everything was sold', () => {
    store.ingestBatch(batch());
    store.ingestBatch(
      batch({
        version: 2,
        holdings: [{ sourceAccountId: 'brokerage', positions: [] }],
      }),
    );
    expect(store.portfolio.holdingHistory(brokerage())).toHaveLength(2);
    expect(store.portfolio.latestHoldings(brokerage())?.positions).toEqual([]);
  });

  it('keeps an account untouched when the batch has no holdings for it', () => {
    store.ingestBatch(batch());
    const summary = store.ingestBatch(batch({ version: 2, holdings: [] }));
    expect(summary.portfolio?.snapshots).toEqual({
      written: 0,
      unchanged: 0,
      stale: 0,
    });
    expect(store.portfolio.latestHoldings(brokerage())?.version).toBe(1);
  });

  it('stores a crypto-sized position with eighteen decimals', () => {
    const summary = store.ingestBatch(
      batch({
        holdings: [
          {
            sourceAccountId: 'brokerage',
            positions: [
              position({
                quantity: { units: '1234567890123456789', scale: 18 },
                price: { code: 'USD', units: '12345678901234', scale: 18 },
              }),
            ],
          },
        ],
      }),
    );
    expect(summary.rejected).toEqual([]);
    expect(
      store.portfolio.latestHoldings(brokerage())?.positions[0].quantity,
    ).toEqual({ units: '1234567890123456789', scale: 18 });
  });

  it('keeps a long and a short position in the same security apart', () => {
    store.ingestBatch(
      batch({
        holdings: [
          {
            sourceAccountId: 'brokerage',
            positions: [
              position(),
              position({
                side: 'short',
                quantity: { units: '3', scale: 0 },
                value: { ...usd, minor: '-30375' },
              }),
            ],
          },
        ],
      }),
    );
    expect(
      store.portfolio
        .latestHoldings(brokerage())
        ?.positions.map(entry => [entry.side, entry.quantity]),
    ).toEqual([
      ['long', { units: '125', scale: 1 }],
      ['short', { units: '3', scale: 0 }],
    ]);
  });

  it.each([
    [
      'a second long position in one security',
      [position(), position({ quantity: { units: '1', scale: 0 } })],
      'financial-duplicate-position',
    ],
    [
      'an unknown security',
      [position(), position({ securityExternalId: 'sec-unknown' })],
      'financial-security-unknown',
    ],
    [
      'a negative quantity',
      [position({ quantity: { units: '-1', scale: 0 } })],
      'invalid-financial-quantity',
    ],
    [
      'a negative price',
      [position({ price: { code: 'USD', units: '-10125', scale: 2 } })],
      'invalid-financial-price',
    ],
    [
      'a quantity with nineteen decimals',
      [position({ quantity: { units: '1', scale: 19 } })],
      'invalid-financial-quantity',
    ],
    [
      'a negative tax lot',
      [
        position({
          taxLots: [
            {
              quantity: { units: '-1', scale: 0 },
              costBasis: null,
              purchasedOn: null,
            },
          ],
        }),
      ],
      'invalid-financial-quantity',
    ],
    [
      'a position without a quantity',
      // A source that broke the contract: rejected, not a server error.
      [JSON.parse(JSON.stringify({ ...position(), quantity: undefined }))],
      'invalid-financial-quantity',
    ],
  ])(
    'rejects the whole account snapshot for %s, never storing part of it',
    (_case, positions, reason) => {
      store.ingestBatch(batch());
      const summary = store.ingestBatch(
        batch({
          version: 2,
          holdings: [{ sourceAccountId: 'brokerage', positions }],
        }),
      );
      expect(summary.rejected).toEqual([
        { kind: 'holding', externalId: 'brokerage', reason },
      ]);
      expect(store.portfolio.latestHoldings(brokerage())?.version).toBe(1);
      expect(store.portfolio.holdingHistory(brokerage())).toHaveLength(1);
    },
  );

  it('resolves a security an earlier batch introduced', () => {
    store.ingestBatch(batch());
    const summary = store.ingestBatch(
      batch({
        version: 2,
        securities: [],
        holdings: [
          {
            sourceAccountId: 'brokerage',
            positions: [position({ quantity: { units: '13', scale: 0 } })],
          },
        ],
      }),
    );
    expect(summary.rejected).toEqual([]);
    expect(summary.portfolio?.snapshots.written).toBe(1);
  });

  it('updates a security whose reference data changed', () => {
    store.ingestBatch(batch());
    const summary = store.ingestBatch(
      batch({ version: 2, securities: [security({ ticker: 'FIXX' })] }),
    );
    expect(summary.portfolio?.securities).toEqual({
      created: 0,
      updated: 1,
      unchanged: 0,
      stale: 0,
    });
    expect(store.portfolio.securities()).toEqual([
      expect.objectContaining({ ticker: 'FIXX' }),
    ]);
  });

  it('refuses holdings and activity for an account that is not an investment account', () => {
    const summary = store.ingestBatch(
      batch({
        holdings: [{ sourceAccountId: 'checking', positions: [position()] }],
        activity: {
          window: { from: '2026-11-01', to: '2026-12-11' },
          readAt: '2026-12-11T12:00:00Z',
          records: [activity({ sourceAccountId: 'checking' })],
        },
      }),
    );
    expect(summary.rejected).toEqual([
      {
        kind: 'holding',
        externalId: 'checking',
        reason: 'financial-portfolio-account-not-investment',
      },
      {
        kind: 'activity',
        externalId: 'act-buy',
        reason: 'financial-portfolio-account-not-investment',
      },
    ]);
  });

  it('refuses holdings for an account the batch did not register', () => {
    const summary = store.ingestBatch(
      batch({
        holdings: [{ sourceAccountId: 'elsewhere', positions: [position()] }],
        activity: undefined,
      }),
    );
    expect(summary.rejected).toEqual([
      {
        kind: 'holding',
        externalId: 'elsewhere',
        reason: 'financial-source-account-unavailable',
      },
    ]);
  });

  it('updates activity the source corrected, and keeps cash activity without a security', () => {
    store.ingestBatch(batch());
    const summary = store.ingestBatch(
      batch({
        version: 2,
        activity: {
          window: { from: '2026-11-01', to: '2026-12-11' },
          readAt: '2026-12-11T12:00:00Z',
          records: [
            activity({ fees: { ...usd, minor: '-100' } }),
            activity({
              externalId: 'act-dividend',
              securityExternalId: null,
              type: 'cash',
              subtype: 'dividend',
              quantity: { units: '0', scale: 0 },
              price: null,
              amount: { ...usd, minor: '1250' },
              description: 'Dividend',
            }),
          ],
        },
      }),
    );
    expect(summary.portfolio?.activity).toEqual({
      created: 1,
      updated: 1,
      unchanged: 0,
      stale: 0,
      missing: 0,
    });
    const records = store.portfolio.activity(brokerage());
    expect(records.map(record => [record.type, record.securityId])).toEqual([
      ['buy', expect.any(String)],
      ['cash', null],
    ]);
    expect(records[0].fees).toEqual({ ...usd, minor: '-100' });
  });

  it('rejects activity dated outside its window and activity with an inexact amount', () => {
    const summary = store.ingestBatch(
      batch({
        holdings: [],
        activity: {
          window: { from: '2026-11-01', to: '2026-12-11' },
          readAt: '2026-12-11T12:00:00Z',
          records: [
            activity({ externalId: 'act-late', date: '2026-12-12' }),
            activity({
              externalId: 'act-bad',
              amount: { ...usd, minor: '1.5' },
            }),
          ],
        },
      }),
    );
    expect(summary.rejected).toEqual([
      {
        kind: 'activity',
        externalId: 'act-late',
        reason: 'financial-activity-outside-window',
      },
      {
        kind: 'activity',
        externalId: 'act-bad',
        reason: 'invalid-financial-amount',
      },
    ]);
    expect(store.portfolio.activity(brokerage())).toEqual([]);
  });

  it('rejects a changed record under a version the store already holds', () => {
    store.ingestBatch(batch());
    const summary = store.ingestBatch(
      batch({
        holdings: [
          {
            sourceAccountId: 'brokerage',
            positions: [position({ quantity: { units: '1', scale: 0 } })],
          },
        ],
        activity: {
          window: { from: '2026-11-01', to: '2026-12-11' },
          readAt: '2026-12-11T12:00:00Z',
          records: [activity({ description: 'Different' })],
        },
      }),
    );
    expect(summary.rejected).toEqual([
      {
        kind: 'holding',
        externalId: 'brokerage',
        reason: 'financial-source-version-conflict',
      },
      {
        kind: 'activity',
        externalId: 'act-buy',
        reason: 'financial-source-version-conflict',
      },
    ]);
  });

  it('fails the whole batch, writing nothing, when the activity window is malformed', () => {
    expect(() =>
      store.ingestBatch(
        batch({
          activity: {
            window: { from: '2026-12-11', to: '2026-11-01' },
            readAt: '2026-12-11T12:00:00Z',
            records: [],
          },
        }),
      ),
    ).toThrow('invalid-financial-date');
    expect(store.accounts()).toEqual([]);
    expect(store.portfolio.securities()).toEqual([]);
  });

  it('leaves a batch without investment data as it was', () => {
    const summary = store.ingestBatch(
      batch({
        securities: undefined,
        holdings: undefined,
        activity: undefined,
      }),
    );
    expect(summary).not.toHaveProperty('portfolio');
  });

  it("keeps each profile's portfolio to itself", () => {
    const other = createFinancialStore(db, vault, 'profile-b');
    store.ingestBatch(batch());
    other.ingestBatch(
      batch({
        holdings: [
          {
            sourceAccountId: 'brokerage',
            positions: [position({ quantity: { units: '7', scale: 0 } })],
          },
        ],
      }),
    );
    expect(brokerage(other)).not.toBe(brokerage());
    expect(
      store.portfolio.latestHoldings(brokerage())?.positions[0].quantity,
    ).toEqual({ units: '125', scale: 1 });
    expect(
      other.portfolio.latestHoldings(brokerage(other))?.positions[0].quantity,
    ).toEqual({ units: '7', scale: 0 });
    // Another profile's account IDs read as unknown, not as empty.
    expect(() => store.portfolio.latestHoldings(brokerage(other))).toThrow(
      'financial-account-not-found',
    );
    expect(store.portfolio.securities()[0].id).not.toBe(
      other.portfolio.securities()[0].id,
    );
  });

  it("deletes a profile's portfolio with the profile", () => {
    store.ingestBatch(batch());
    db.prepare("DELETE FROM profiles WHERE id = 'profile-a'").run();
    for (const table of [
      'portfolio_securities',
      'portfolio_security_sources',
      'portfolio_holding_snapshots',
      'portfolio_activity',
      'portfolio_activity_sources',
    ]) {
      expect(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()).toEqual({
        n: 0,
      });
    }
  });

  it('seals what it stores', () => {
    store.ingestBatch(batch());
    const stored = JSON.stringify(
      [
        'portfolio_securities',
        'portfolio_holding_snapshots',
        'portfolio_activity',
      ].map(table => db.prepare(`SELECT payload FROM ${table}`).all()),
    );
    expect(stored).not.toContain('Fixture Index Fund');
    expect(stored).not.toContain('FIXT');
    expect(stored).not.toContain('Bought');
  });
});

describe('activity missing from a re-read window', () => {
  const sell = activity({
    externalId: 'act-sell',
    date: '2026-12-03',
    type: 'sell',
    subtype: 'sell',
    quantity: { units: '-1', scale: 0 },
    amount: { ...usd, minor: '10000' },
  });
  function read(
    version: number,
    records: SourceActivity[],
    patch: Partial<SourceBatch> = {},
  ) {
    return store.ingestBatch(
      batch({
        version,
        observedAt: `2026-12-1${version}T12:00:00Z`,
        holdings: [],
        activity: {
          window: { from: '2026-11-01', to: '2026-12-11' },
          readAt: '2026-12-11T12:00:00Z',
          records,
        },
        ...patch,
      }),
    );
  }
  function missing() {
    return Object.fromEntries(
      store.portfolio
        .activity(brokerage())
        .map(record => [record.description, record.missing]),
    );
  }

  it('flags a record a later read of its window leaves out, and keeps it', () => {
    read(1, [activity(), sell]);
    const summary = read(2, [activity()]);
    expect(summary.portfolio?.activity).toMatchObject({ missing: 1 });
    expect(store.portfolio.activity(brokerage())).toHaveLength(2);
    expect(missing()).toEqual({
      'Bought Fixture Index Fund': null,
      [sell.description]: { version: 2, observedAt: '2026-12-12T12:00:00Z' },
    });

    // Read again without it: still missing since the first read that left
    // it out, not counted again.
    expect(read(3, [activity()]).portfolio?.activity).toMatchObject({
      missing: 0,
    });
    expect(missing()[sell.description]).toEqual({
      version: 2,
      observedAt: '2026-12-12T12:00:00Z',
    });
  });

  it.each([
    ['unchanged', sell],
    ['corrected', { ...sell, amount: { ...usd, minor: '10050' } }],
  ])('clears the flag when the record comes back %s', (_, back) => {
    read(1, [activity(), sell]);
    read(2, [activity()]);
    read(3, [activity(), back]);
    expect(missing()[sell.description]).toBeNull();
  });

  it('does not flag a record a newer read already saw', () => {
    read(1, [activity(), sell]);
    read(3, [activity(), sell]);
    expect(read(2, [activity()]).portfolio?.activity).toMatchObject({
      missing: 0,
    });
    expect(missing()[sell.description]).toBeNull();
  });

  it('keeps the flag when an older read arrives late', () => {
    read(1, [activity(), sell]);
    read(3, [activity()]);
    read(2, [activity(), sell]);
    expect(missing()[sell.description]).toMatchObject({ version: 3 });
  });

  it('does not flag a record dated outside the window that was read', () => {
    read(1, [activity(), sell]);
    store.ingestBatch(
      batch({
        version: 2,
        holdings: [],
        activity: {
          window: { from: '2026-12-05', to: '2026-12-11' },
          readAt: '2026-12-11T12:00:00Z',
          records: [],
        },
      }),
    );
    expect(missing()).toEqual({
      'Bought Fixture Index Fund': null,
      [sell.description]: null,
    });
  });

  it.each([
    [
      'the source rejected it',
      [activity()],
      {
        rejected: [
          {
            kind: 'activity' as const,
            externalId: 'act-sell',
            reason: 'malformed-record',
          },
        ],
      },
    ],
    [
      'ingestion rejected it',
      [activity(), { ...sell, amount: { ...usd, minor: '1.5' } }],
      {},
    ],
  ])('does not flag a record in the window when %s', (_, records, patch) => {
    read(1, [activity(), sell]);
    const summary = read(2, records, patch);
    expect(summary.portfolio?.activity).toMatchObject({ missing: 0 });
    expect(missing()[sell.description]).toBeNull();
  });

  it("does not flag another connection's records", () => {
    read(1, [activity(), sell]);
    store.ingestBatch(
      batch({
        source: { provider: 'fixture-broker', connectionId: 'broker-2' },
        version: 2,
        holdings: [],
        activity: {
          window: { from: '2026-11-01', to: '2026-12-11' },
          readAt: '2026-12-11T12:00:00Z',
          records: [],
        },
      }),
    );
    expect(missing()[sell.description]).toBeNull();
  });
});

describe('whether an account brings its holdings', () => {
  const ira = {
    externalId: 'ira',
    definition: {
      name: 'Fixture IRA',
      type: 'investment' as const,
      currency: usd,
    },
  };
  function holdingsOf() {
    return Object.fromEntries(
      store.accountList().map(account => [account.name, account.holdings]),
    );
  }

  it('says which investment accounts have holdings, and leaves other accounts out', () => {
    store.ingestBatch(batch({ accounts: [...batch().accounts, ira] }));
    expect(holdingsOf()).toEqual({
      'Fixture brokerage': 'tracked',
      'Fixture IRA': 'missing',
      'Fixture checking': null,
    });
  });

  it('counts an account that holds nothing now as tracked', () => {
    store.ingestBatch(
      batch({ holdings: [{ sourceAccountId: 'brokerage', positions: [] }] }),
    );
    expect(holdingsOf()['Fixture brokerage']).toBe('tracked');
  });

  it("does not count another profile's holdings, even for the same account id", () => {
    store.ingestBatch(batch({ accounts: [...batch().accounts, ira] }));
    createFinancialStore(db, vault, 'profile-b').ingestBatch(batch());
    const iraId = store
      .accountList()
      .find(account => account.name === 'Fixture IRA')?.id;
    // Profile B's snapshot claims profile A's account id, which the schema
    // would refuse: only the query's own scoping is left to exclude it.
    db.pragma('foreign_keys = OFF');
    db.prepare(
      "UPDATE portfolio_holding_snapshots SET account_id=? WHERE profile_id='profile-b'",
    ).run(iraId);
    db.pragma('foreign_keys = ON');
    expect(holdingsOf()['Fixture IRA']).toBe('missing');
  });

  it('answers without opening a sealed snapshot', () => {
    store.ingestBatch(batch());
    db.prepare(
      "UPDATE portfolio_holding_snapshots SET payload='unreadable'",
    ).run();
    expect(holdingsOf()['Fixture brokerage']).toBe('tracked');
  });
});
