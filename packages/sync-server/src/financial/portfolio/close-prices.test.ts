import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { defaultLayout } from '#backups/models';
import { snapshotServer } from '#backups/snapshot';
import { applyFinancialSchema } from '#financial/schema';
import { createFinancialStore } from '#financial/store';
import { createVault } from '#plaid/vault';
import { addPerson, createOwnerTables } from '#profiles/testing';

import type { SourceSecurity } from './models';
import { addClosePrices, dropClosePrices } from './schema';
import { FIXTURE_SECURITIES, fixtureBrokerageBatch } from './testing';

// docs/big-money/FINANCIAL_DATA.md, Daily closing prices.
const vault = createVault(randomBytes(32));
let db: Database.Database;
let store: ReturnType<typeof createFinancialStore>;

// One read of the index fund, closing at `cents` on `day`.
function read(
  version: number,
  day: string | null,
  cents: string | null,
  into = store,
  patch: Partial<SourceSecurity> = {},
) {
  return into.ingestBatch(
    fixtureBrokerageBatch({
      version,
      // Always read on the 20th: only the price's own date may decide the day.
      observedAt: '2026-12-20T12:00:00Z',
      holdings: [],
      securities: [
        {
          ...FIXTURE_SECURITIES[0],
          closePrice:
            cents === null ? null : { code: 'USD', units: cents, scale: 2 },
          closePriceAsOf: day,
          ...patch,
        },
      ],
    }),
  );
}
function closes(from = store) {
  return from.portfolio
    .closePrices()
    .map(({ day, price }) => [day, price.units, price.scale]);
}
function rows() {
  return db.prepare('SELECT * FROM portfolio_close_prices').all();
}

beforeEach(() => {
  db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  createOwnerTables(db);
  // The snapshot also copies each budget's group file.
  db.exec('ALTER TABLE files ADD COLUMN group_id TEXT');
  addPerson(db, 'user-a', 'profile-a', ['budget-a']);
  addPerson(db, 'user-b', 'profile-b', ['budget-b']);
  applyFinancialSchema(db);
  store = createFinancialStore(db, vault, 'profile-a');
});
afterEach(() => db.close());

describe('daily closing prices', () => {
  it("keeps one close per price date, and the latest read of a date's close", () => {
    read(1, '2026-12-10', '10125');
    read(2, '2026-12-11', '10251');
    read(3, '2026-12-11', '10263');
    read(4, '2026-12-14', '10099');

    // The weekend has no row: no close was dated then.
    expect(closes()).toEqual([
      ['2026-12-10', '10125', 2],
      ['2026-12-11', '10263', 2],
      ['2026-12-14', '10099', 2],
    ]);
    const [security] = store.portfolio.securities();
    expect(store.portfolio.closePrices()[0].securityId).toBe(security.id);
    expect(security.closePriceAsOf).toBe('2026-12-14');
  });

  it('keeps the close of each security that has a dated price', () => {
    store.ingestBatch(fixtureBrokerageBatch());
    const names = new Map(
      store.portfolio.securities().map(({ id, ticker }) => [id, ticker]),
    );
    // FXMMF is dated; plain dollars have no price date and the private
    // placement has no price.
    const byTicker = new Map(
      store.portfolio
        .closePrices()
        .map(({ securityId, price }) => [names.get(securityId), price.units]),
    );
    expect(byTicker).toEqual(
      new Map([
        ['FXBND', '10002'],
        ['FXGRO', '4001'],
        ['FXGRO270115C00045000', '125'],
        ['FXIDX', '10125'],
        ['FXMMF', '1'],
      ]),
    );
  });

  it('records the close of a security that has not changed since its last read', () => {
    read(1, '2026-12-10', '10125');
    db.prepare('DELETE FROM portfolio_close_prices').run();
    const { portfolio } = read(2, '2026-12-10', '10125');

    expect(portfolio?.securities).toMatchObject({ unchanged: 1 });
    expect(closes()).toEqual([['2026-12-10', '10125', 2]]);
  });

  it('never lets an older read replace a date, but records a date only it knows', () => {
    read(3, '2026-12-11', '10251');
    read(5, '2026-12-11', '10251');
    // Older than the read that repeated the close, newer than its first.
    expect(read(4, '2026-12-11', '1').portfolio?.securities).toMatchObject({
      stale: 1,
    });
    read(2, '2026-12-10', '10125');

    expect(closes()).toEqual([
      ['2026-12-10', '10125', 2],
      ['2026-12-11', '10251', 2],
    ]);
  });

  it('keeps the past when a later read has no price, no date, or is refused', () => {
    read(1, '2026-12-10', '10125');
    read(2, null, null);
    read(3, null, '10300');
    const refused = read(4, '2026-12-99', '10300');
    const conflict = read(3, '2026-12-10', '10400');

    expect(refused.rejected).toMatchObject([{ kind: 'security' }]);
    expect(conflict.rejected).toMatchObject([
      { kind: 'security', reason: 'financial-source-version-conflict' },
    ]);
    expect(closes()).toEqual([['2026-12-10', '10125', 2]]);
  });

  it("is sealed, and never shows another profile's closes", () => {
    const theirs = createFinancialStore(db, vault, 'profile-b');
    read(1, '2026-12-10', '777125');
    read(1, '2026-12-10', '888125', theirs);

    expect(closes()).toEqual([['2026-12-10', '777125', 2]]);
    expect(closes(theirs)).toEqual([['2026-12-10', '888125', 2]]);
    expect(JSON.stringify(rows())).not.toMatch(/777125|888125/);
  });

  it('is deleted with its profile, and only its profile', () => {
    const theirs = createFinancialStore(db, vault, 'profile-b');
    read(1, '2026-12-10', '10125');
    read(1, '2026-12-10', '20250', theirs);
    db.prepare("DELETE FROM profiles WHERE id='profile-a'").run();

    expect(rows()).toMatchObject([{ profile_id: 'profile-b' }]);
  });

  it('is in a server backup', async () => {
    read(1, '2026-12-10', '10125');
    const dir = await mkdtemp(join(tmpdir(), 'big-money-closes-'));
    try {
      const [accountDb] = await snapshotServer(
        db,
        defaultLayout(dir),
        join(dir, 'content'),
      );
      const copy = new Database(join(dir, 'content', accountDb));
      try {
        expect(closes(createFinancialStore(copy, vault, 'profile-a'))).toEqual([
          ['2026-12-10', '10125', 2],
        ]);
      } finally {
        copy.close();
      }
    } finally {
      await rm(dir, { recursive: true });
    }
  });

  it('migrates up, down and up again, twice each', () => {
    dropClosePrices(db);
    dropClosePrices(db);
    addClosePrices(db);
    read(1, '2026-12-10', '10125');
    addClosePrices(db);
    expect(closes()).toEqual([['2026-12-10', '10125', 2]]);
  });
});
