import { randomBytes } from 'node:crypto';

import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';

import { getAccountDb } from '#account-db';
import { createFinancialStore } from '#financial/store';
import { createVault } from '#plaid/vault';
import { createProfileService } from '#profiles/service';

import { createEquity, createEquityRouter } from './index';

const vault = createVault(randomBytes(32));
// valid-token signs in as genericAdmin, valid-token-user as genericUser; ME
// and THEM are their personal profiles.
const profiles = createProfileService(getAccountDb().db);
const ME = profiles.ensurePersonalProfile('genericAdmin');
const THEM = profiles.ensurePersonalProfile('genericUser');

function app() {
  return express()
    .use(express.json({ limit: '20mb' }))
    .use(
      createEquityRouter(profileId =>
        createEquity(
          getAccountDb().db,
          vault,
          profileId,
          createFinancialStore(getAccountDb().db, vault, profileId),
        ),
      ),
    );
}
function send(path: string, body: object = {}, token = 'valid-token') {
  return request(app()).post(path).set('x-actual-token', token).send(body);
}
const pdf = Buffer.from('%PDF-1.7\nFixture grant notice');

afterEach(() => {
  for (const profileId of [ME, THEM]) {
    for (const table of ['equity_companies', 'financial_accounts']) {
      getAccountDb().mutate(`DELETE FROM ${table} WHERE profile_id = ?`, [
        profileId,
      ]);
    }
  }
});

describe('equity API', () => {
  it('enters a company, a grant and its document, and reads them back', async () => {
    const company = await send('/companies/save', {
      company: {
        name: 'Fixture Robotics',
        price: '8',
        priceAsOf: '2026-06-30',
        priceBasis: 'estimate',
      },
    });
    expect(company.status).toBe(200);
    const companyId = company.body.data.id;
    const grant = await send('/grants/save', {
      companyId,
      grant: {
        kind: 'shares',
        label: 'Exercised',
        grantedOn: '2025-05-01',
        shares: 300,
        strike: null,
        vesting: null,
      },
    });
    const grantId = grant.body.data.id;
    const added = await send('/documents/add', {
      grantId,
      document: {
        name: 'fixture.pdf',
        type: 'application/pdf',
        content: pdf.toString('base64'),
      },
    });
    expect(added.body.data).toMatchObject({
      name: 'fixture.pdf',
      size: pdf.length,
    });

    const overview = await send('/overview');
    expect(overview.body.data.companies).toEqual([
      expect.objectContaining({
        id: companyId,
        vestedValue: { code: 'USD', scale: 2, minor: '240000' },
        grants: [
          expect.objectContaining({
            id: grantId,
            vested: 300,
            documents: [added.body.data],
          }),
        ],
      }),
    ]);
    // Read back on its own path: the account the financial module made.
    expect(
      createFinancialStore(getAccountDb().db, vault, ME)
        .accounts()
        .map(a => [a.name, a.type]),
    ).toEqual([['Fixture Robotics', 'investment']]);

    const document = await send('/documents/get', { id: added.body.data.id });
    expect(Buffer.from(document.body.data.content, 'base64')).toEqual(pdf);
  });

  it("refuses another person's records and a signed-out caller", async () => {
    const company = await send('/companies/save', {
      company: { name: 'Fixture Robotics', price: null },
    });
    const companyId = company.body.data.id;
    // Their own company, so a refusal comes from scoping, not emptiness.
    await send(
      '/companies/save',
      { company: { name: 'Their Fixture Co', price: null } },
      'valid-token-user',
    );

    const theirs = await send(
      '/grants/save',
      {
        companyId,
        grant: {
          kind: 'rsu',
          label: '',
          grantedOn: '2025-05-01',
          shares: 10,
          strike: null,
          vesting: null,
        },
      },
      'valid-token-user',
    );
    expect(theirs.status).toBe(404);
    expect(theirs.body.reason).toBe('equity-company-not-found');
    const removed = await send(
      '/companies/remove',
      { id: companyId },
      'valid-token-user',
    );
    expect(removed.status).toBe(404);
    const mine = await send('/overview');
    expect(mine.body.data.companies.map((c: { id: string }) => c.id)).toEqual([
      companyId,
    ]);

    const signedOut = await send('/overview', {}, 'invalid-token');
    expect(signedOut.status).toBe(401);
  });

  it('refuses a malformed grant and writes nothing', async () => {
    const company = await send('/companies/save', {
      company: { name: 'Fixture Robotics', price: null },
    });
    const refused = await send('/grants/save', {
      companyId: company.body.data.id,
      grant: { kind: 'option', grantedOn: '2025-05-01', shares: 10 },
    });
    expect(refused.status).toBe(400);
    expect(refused.body.reason).toBe('invalid-equity-strike');
    const overview = await send('/overview');
    expect(overview.body.data.companies[0].grants).toEqual([]);
  });
});
