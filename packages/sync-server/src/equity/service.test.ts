import { randomBytes } from 'node:crypto';

import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { applyFinancialSchema } from '#financial/schema';
import { createFinancialStore } from '#financial/store';
import { createVault } from '#plaid/vault';
import { addPerson, createOwnerTables } from '#profiles/testing';

import { applyEquitySchema } from './schema';
import { MAX_DOCUMENT_BYTES, parseDocument, parseGrant } from './service';

import { createEquity } from './index';

// An invented company and grants; every name and figure is made up.
const vault = createVault(randomBytes(32));
let db: Database.Database;
let clock: Date;

function open(profileId = 'profile-a') {
  const financial = createFinancialStore(db, vault, profileId);
  return {
    financial,
    equity: createEquity(db, vault, profileId, financial, {
      now: () => clock,
    }),
  };
}
const company = {
  name: 'Fixture Robotics',
  price: '12.50',
  priceAsOf: '2026-06-30',
  priceBasis: 'fmv-409a' as const,
};
// 4,800 options at $2.50, four years from 2024-01-15 with a one-year cliff:
// 3,500 vested by 2026-12-17.
const options = parseGrant({
  kind: 'option',
  label: '2024 hire',
  grantedOn: '2024-01-10',
  shares: 4800,
  strike: '2.50',
  vesting: { start: '2024-01-15', months: 48, cliffMonths: 12, every: 1 },
});
// 1,000 RSUs vesting quarterly over a year from 2026-03-01: 750 vested.
const rsus = parseGrant({
  kind: 'rsu',
  label: 'Refresh',
  grantedOn: '2026-02-20',
  shares: 1000,
  strike: null,
  vesting: { start: '2026-03-01', months: 12, cliffMonths: 0, every: 3 },
});
const pdf = Buffer.concat([
  Buffer.from('%PDF-1.7\n'),
  Buffer.from('Fixture grant notice'),
]);

function portfolioAccount(
  financial: ReturnType<typeof open>['financial'],
  accountId: string | null,
) {
  return financial
    .portfolioOverview({ now: clock })
    .accounts.find(a => a.accountId === accountId);
}

beforeEach(() => {
  db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  createOwnerTables(db);
  addPerson(db, 'user-a', 'profile-a');
  addPerson(db, 'user-b', 'profile-b');
  applyFinancialSchema(db);
  applyEquitySchema(db);
  clock = new Date('2026-12-17T15:00:00Z');
});
afterEach(() => db.close());

describe('equity entered by hand', () => {
  it('counts vested shares at the estimate, options less their strike', () => {
    const { equity, financial } = open();
    const id = equity.saveCompany(null, company);
    equity.saveGrant(id, null, options);
    equity.saveGrant(id, null, rsus);

    const [view] = equity.overview().companies;
    expect(view.grants.map(g => [g.kind, g.vested, g.unvested])).toEqual([
      ['option', 3500, 1300],
      ['rsu', 750, 250],
    ]);
    // 3,500 × $10.00 + 750 × $12.50; unvested 1,300 × $10 + 250 × $12.50.
    expect(view.vestedValue?.minor).toBe('4437500');
    expect(view.unvestedValue?.minor).toBe('1612500');
    expect(view.grants[0].fullyVestedOn).toBe('2028-01-15');

    // The same figure reaches the Portfolio as an investment account, as a
    // broker total that adds up, and an estimate is not an old price.
    expect(financial.accounts()).toEqual([
      expect.objectContaining({
        id: view.accountId,
        name: 'Fixture Robotics',
        type: 'investment',
      }),
    ]);
    const summary = portfolioAccount(financial, view.accountId);
    expect(summary).toMatchObject({
      total: { minor: '4437500' },
      holdings: 2,
      stale: null,
      priceAsOf: '2026-06-30',
      reconciliation: { status: 'reconciled' },
    });
  });

  it('counts an option under water as nothing, and the chart shows future vesting', () => {
    const { equity } = open();
    const id = equity.saveCompany(null, { ...company, price: '2.00' });
    equity.saveGrant(id, null, options);
    const [view] = equity.overview().companies;
    expect(view.vestedValue?.minor).toBe('0');

    equity.saveCompany(id, company);
    const timeline = equity.overview().companies[0].timeline;
    expect(timeline[0]).toEqual({
      date: '2024-01-15',
      value: { code: 'USD', scale: 2, minor: '0' },
    });
    expect(timeline.find(p => p.date === '2025-01-15')?.value.minor).toBe(
      '1200000',
    );
    expect(timeline.at(-1)).toEqual({
      date: '2028-01-15',
      value: { code: 'USD', scale: 2, minor: '4800000' },
    });
  });

  it('leaves the value unknown, never $0, before an estimate', () => {
    const { equity, financial } = open();
    const id = equity.saveCompany(null, {
      name: 'Fixture Robotics',
      price: null,
      priceAsOf: null,
      priceBasis: null,
    });
    equity.saveGrant(id, null, rsus);
    const [view] = equity.overview().companies;
    expect(view.vestedValue).toBeNull();
    expect(view.timeline).toEqual([]);
    expect(portfolioAccount(financial, view.accountId)).toMatchObject({
      total: null,
      unknownValues: 1,
    });
  });

  it('sends a company again only for an edit or a new day of vesting', () => {
    const { equity, financial } = open();
    const id = equity.saveCompany(null, company);
    equity.saveGrant(id, null, options);
    const accountId = equity.overview().companies[0].accountId;
    const read = () =>
      financial.portfolioAccount(accountId ?? '', {}).history.length;
    const before = read();

    expect(equity.refresh()).toEqual({ failed: 0 });
    expect(read()).toBe(before);

    // The next monthly vest, 100 more options.
    clock = new Date('2027-01-15T15:00:00Z');
    equity.refresh();
    expect(portfolioAccount(financial, accountId)?.total?.minor).toBe(
      '3600000',
    );
  });

  it('keeps the account at nothing once the company is removed', () => {
    const { equity, financial } = open();
    const id = equity.saveCompany(null, company);
    const grant = equity.saveGrant(id, null, options);
    equity.addDocument(grant, parseDocument(documentBody()));
    const accountId = equity.overview().companies[0].accountId;

    equity.removeCompany(id);
    expect(equity.overview().companies).toEqual([]);
    expect(portfolioAccount(financial, accountId)?.total?.minor).toBe('0');
    expect(
      db.prepare('SELECT COUNT(*) AS n FROM equity_documents').get(),
    ).toEqual({ n: 0 });
    expect(() => equity.saveGrant(id, null, rsus)).toThrow(
      'equity-company-not-found',
    );
  });
});

function documentBody(content = pdf, type = 'application/pdf') {
  return {
    name: 'fixture-grant.pdf',
    type,
    content: content.toString('base64'),
  };
}

describe('grant documents', () => {
  it('keeps a document sealed, for its own profile only', () => {
    const { equity } = open();
    const id = equity.saveCompany(null, company);
    const grant = equity.saveGrant(id, null, options);
    const info = equity.addDocument(grant, parseDocument(documentBody()));

    expect(equity.overview().companies[0].grants[0].documents).toEqual([info]);
    expect(equity.document(info.id)).toMatchObject({
      name: 'fixture-grant.pdf',
      type: 'application/pdf',
      size: pdf.length,
      content: pdf.toString('base64'),
    });
    // Neither the contents nor the name are stored readable.
    const stored = JSON.stringify(
      db.prepare('SELECT * FROM equity_documents').all(),
    );
    expect(stored).not.toContain('fixture-grant');
    expect(stored).not.toContain(pdf.toString('base64'));
    expect(stored).not.toContain('Fixture grant notice');

    const other = open('profile-b').equity;
    expect(() => other.document(info.id)).toThrow('equity-document-not-found');
    expect(() => other.removeDocument(info.id)).toThrow(
      'equity-document-not-found',
    );
    expect(() =>
      other.addDocument(grant, parseDocument(documentBody())),
    ).toThrow('equity-grant-not-found');
    expect(equity.document(info.id).size).toBe(pdf.length);
  });

  it('refuses a document whose contents are not its type, or too large', () => {
    expect(() =>
      parseDocument(documentBody(Buffer.from('<html>'), 'application/pdf')),
    ).toThrow('invalid-equity-document-type');
    expect(() => parseDocument(documentBody(pdf, 'text/html'))).toThrow(
      'invalid-equity-document-type',
    );
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(parseDocument(documentBody(png, 'image/png')).type).toBe(
      'image/png',
    );
    const large = Buffer.concat([pdf, Buffer.alloc(MAX_DOCUMENT_BYTES)]);
    expect(() => parseDocument(documentBody(large))).toThrow();
  });

  it('refuses a grant that does not add up', () => {
    const base = {
      kind: 'option',
      label: '',
      grantedOn: '2024-01-10',
      shares: 100,
      strike: '1',
      vesting: null,
    };
    expect(() => parseGrant({ ...base, strike: null })).toThrow(
      'invalid-equity-strike',
    );
    expect(() => parseGrant({ ...base, kind: 'rsu' })).toThrow(
      'invalid-equity-strike',
    );
    expect(() => parseGrant({ ...base, shares: 1.5 })).toThrow(
      'invalid-equity-shares',
    );
    expect(() =>
      parseGrant({
        ...base,
        vesting: { start: '2024-01-15', months: 48, cliffMonths: 12, every: 5 },
      }),
    ).toThrow('invalid-equity-vesting');
    expect(() =>
      parseGrant({
        ...base,
        vesting: { start: '2024-01-15', months: 12, cliffMonths: 13, every: 1 },
      }),
    ).toThrow('invalid-equity-vesting');
  });
});
