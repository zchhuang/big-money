import { randomBytes } from 'node:crypto';

import Database from 'better-sqlite3';
import { expect, it } from 'vitest';

import { applyFinancialSchema } from '#financial/schema';
import { createFinancialStore } from '#financial/store';
import { createVault } from '#plaid/vault';
import { addPerson, createOwnerTables } from '#profiles/testing';

import { demoPortfolioBatches } from './demo';

// The demo is what screenshots and e2e tests see, so it has to hold the
// states the screens show, and nothing the store refuses.
it('loads whole, adds up, and holds every state the screens show', () => {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  createOwnerTables(db);
  addPerson(db, 'user-a', 'profile-a');
  applyFinancialSchema(db);
  const store = createFinancialStore(
    db,
    createVault(randomBytes(32)),
    'profile-a',
  );
  const rejected = demoPortfolioBatches().flatMap(
    batch => store.ingestBatch(batch).rejected,
  );
  expect(rejected).toEqual([]);

  const { accounts, positions, history } = store.portfolioHoldings({
    now: new Date('2026-12-11T12:00:00Z'),
  });
  const named = (name: string) => accounts.find(a => a.name === name);
  expect(named('Brokerage')?.reconciliation.status).toBe('reconciled');
  expect(named('Roth IRA')?.reconciliation.status).toBe('reconciled');
  expect(named('401(k)')?.reconciliation).toMatchObject({
    status: 'unreconciled',
    difference: { minor: '-21240' },
  });

  // One fund at two brokers, and three holdings without a broker's cost:
  // one worked out from its trades, one in part, one not at all.
  const fund = positions.filter(p => p.ticker === 'HTMX');
  expect(fund).toHaveLength(2);
  expect(new Set(fund.map(p => p.holdingId)).size).toBe(1);
  const basis = (ticker: string) =>
    positions.find(p => p.ticker === ticker)?.basis;
  expect(basis('BRKW')).toEqual({ source: 'derived', since: '2025-08-04' });
  expect(positions.find(p => p.ticker === 'BRKW')?.costBasis?.minor).toBe(
    '591750',
  );
  expect(basis('NWIX')).toMatchObject({
    source: 'partial',
    quantity: { units: '60', scale: 0 },
    cost: { minor: '374400' },
    gap: { reason: 'before-history', historyFrom: '2024-12-10' },
  });
  expect(basis('KSTL')).toEqual({
    source: 'unknown',
    gap: { reason: 'before-history', historyFrom: '2024-12-10' },
  });
  expect(basis('ALDR')).toEqual({ source: 'broker' });
  // The 401(k)'s funds are a day behind the rest.
  expect(
    positions
      .filter(p => p.dayChange?.on === '2026-12-09')
      .map(p => p.ticker)
      .sort(),
  ).toEqual(['MSCX', 'MSTV', 'MT50']);

  // Every step of the value is split, and the parts come to the end.
  const [{ points }] = history;
  const sum = (values: Array<string | undefined>) =>
    values.reduce((total, minor) => total + Number(minor), 0);
  expect(points.every(point => point.added !== null)).toBe(true);
  // 9 × 1,000 and 8 × 500 deposited, 2,500 taken out, and the 401(k)'s pay.
  const pay = demoPortfolioBatches()
    .flatMap(batch => batch.activity?.records ?? [])
    .filter(record => record.subtype === 'contribution');
  expect(pay.length).toBeGreaterThan(15);
  expect(sum(points.map(point => point.added?.minor))).toBe(
    900_000 + 400_000 - 250_000 - sum(pay.map(({ amount }) => amount.minor)),
  );
  db.close();
});
