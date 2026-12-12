import type { FinancialTransaction } from '#financial/models';

import { detectTransfers } from './detect';
import type { TransferMatch } from './models';

let next = 0;
function tx(
  accountId: string,
  minor: string,
  date: string,
  patch: Partial<FinancialTransaction> = {},
): FinancialTransaction {
  next++;
  return {
    id: `tx-${next}`,
    externalId: `ext-${next}`,
    accountId,
    sourceAccountId: `src-${accountId}`,
    version: 1,
    observedAt: '2026-11-20T00:00:00.000Z',
    date,
    amount: { code: 'USD', scale: 2, minor },
    description: 'Fixture activity',
    status: 'posted',
    verification: 'verified',
    source: { provider: 'fixture', connectionId: 'conn' },
    settlement: 'posted',
    ...patch,
  };
}
const names = new Map([
  ['checking', 'Fixture Checking'],
  ['savings', 'Fixture Savings'],
  ['card', 'Fixture Card'],
]);
function match(
  out: FinancialTransaction,
  inflow: FinancialTransaction,
  status: TransferMatch['status'],
  patch: Partial<TransferMatch> = {},
): TransferMatch {
  return {
    id: `match-${out.id}-${inflow.id}`,
    outTransactionId: out.id,
    inTransactionId: inflow.id,
    status,
    decidedBy: 'automatic',
    evidence: {
      amount: out.amount,
      dateGapDays: 0,
      signals: [],
      unique: true,
    },
    revision: 1,
    ...patch,
  };
}

describe('detectTransfers', () => {
  it('links a unique pair the description calls a transfer', () => {
    const out = tx('checking', '-50000', '2026-11-10', {
      description: 'Online transfer to savings',
    });
    const inflow = tx('savings', '50000', '2026-11-12');
    expect(detectTransfers([out, inflow], names, [])).toEqual({
      create: [
        {
          outTransactionId: out.id,
          inTransactionId: inflow.id,
          status: 'linked',
          evidence: {
            amount: out.amount,
            dateGapDays: 2,
            signals: ['description'],
            unique: true,
          },
        },
      ],
      change: [],
    });
  });

  it.each([
    ['the source category', { transferHint: true }, {}, ['source-category']],
    [
      "the other account's name",
      { description: 'To FIXTURE SAVINGS' },
      {},
      ['account-name'],
    ],
  ] as const)(
    'links a unique pair on %s',
    (_signal, outPatch, inPatch, signals) => {
      const out = tx('checking', '-1000', '2026-11-10', outPatch);
      const inflow = tx('savings', '1000', '2026-11-10', inPatch);
      expect(detectTransfers([out, inflow], names, []).create).toEqual([
        expect.objectContaining({
          status: 'linked',
          evidence: expect.objectContaining({ signals }),
        }),
      ]);
    },
  );

  it('only proposes a unique pair with nothing but the amount in common', () => {
    const out = tx('checking', '-1000', '2026-11-10');
    const inflow = tx('savings', '1000', '2026-11-11');
    expect(detectTransfers([out, inflow], names, []).create).toEqual([
      expect.objectContaining({
        status: 'proposed',
        evidence: expect.objectContaining({ signals: [], unique: true }),
      }),
    ]);
  });

  it('proposes the nearest pair, never links, when a side has two candidates', () => {
    const out = tx('checking', '-1000', '2026-11-10', {
      description: 'Transfer',
    });
    const near = tx('savings', '1000', '2026-11-11');
    const far = tx('card', '1000', '2026-11-13');
    expect(detectTransfers([out, far, near], names, []).create).toEqual([
      {
        outTransactionId: out.id,
        inTransactionId: near.id,
        status: 'proposed',
        evidence: expect.objectContaining({ unique: false, dateGapDays: 1 }),
      },
    ]);
  });

  it.each([
    ['two equal charges', ['-1000', '-1000'], ['checking', 'savings'], {}],
    [
      'two sides in one account',
      ['-1000', '1000'],
      ['checking', 'checking'],
      {},
    ],
    ['amounts a cent apart', ['-1000', '999'], ['checking', 'savings'], {}],
    [
      'another currency',
      ['-1000', '1000'],
      ['checking', 'savings'],
      { amount: { code: 'EUR', scale: 2, minor: '1000' } },
    ],
    [
      'a pending side',
      ['-1000', '1000'],
      ['checking', 'savings'],
      { status: 'pending' as const, settlement: 'pending' as const },
    ],
    [
      'an unverified side',
      ['-1000', '1000'],
      ['checking', 'savings'],
      { verification: 'unverified' as const },
    ],
    [
      'a removed side',
      ['-1000', '1000'],
      ['checking', 'savings'],
      { status: 'removed' as const },
    ],
  ])('never pairs %s', (_case, [a, b], [accountA, accountB], patch) => {
    const first = tx(accountA, a, '2026-11-10', { description: 'Transfer' });
    const second = tx(accountB, b, '2026-11-10', {
      description: 'Transfer',
      ...patch,
    });
    expect(detectTransfers([first, second], names, [])).toEqual({
      create: [],
      change: [],
    });
  });

  it('pairs dates 5 days apart but not 6', () => {
    const out = tx('checking', '-1000', '2026-11-10', {
      description: 'Transfer',
    });
    const fiveDays = tx('savings', '1000', '2026-11-15');
    const sixDays = tx('card', '1000', '2026-11-16');
    expect(
      detectTransfers([out, fiveDays], names, []).create.map(
        m => m.inTransactionId,
      ),
    ).toEqual([fiveDays.id]);
    expect(detectTransfers([out, sixDays], names, []).create).toEqual([]);
  });

  it('never matches a rejected pair again, and leaves its sides free for others', () => {
    const out = tx('checking', '-1000', '2026-11-10', {
      description: 'Transfer',
    });
    const rejectedIn = tx('savings', '1000', '2026-11-10');
    const other = tx('card', '1000', '2026-11-12');
    const result = detectTransfers([out, rejectedIn, other], names, [
      match(out, rejectedIn, 'rejected', { decidedBy: 'user' }),
    ]);
    expect(result.create).toEqual([
      expect.objectContaining({
        inTransactionId: other.id,
        status: 'linked',
      }),
    ]);
    expect(result.change).toEqual([]);
  });

  it('keeps a linked match while its sides still pair, even when a new candidate arrives', () => {
    const out = tx('checking', '-1000', '2026-11-10');
    const inflow = tx('savings', '1000', '2026-11-10');
    const rival = tx('card', '1000', '2026-11-10');
    expect(
      detectTransfers([out, inflow, rival], names, [
        match(out, inflow, 'linked'),
      ]),
    ).toEqual({ create: [], change: [] });
  });

  it.each([
    ['removed', { status: 'removed' as const }],
    ['changed amount', { amount: { code: 'USD', scale: 2, minor: '900' } }],
    ['moved date', { date: '2026-11-30' }],
  ])('dissolves a linked match when a side is %s', (_case, patch) => {
    const out = tx('checking', '-1000', '2026-11-10');
    const inflow = tx('savings', '1000', '2026-11-10', patch);
    const linked = match(out, inflow, 'linked');
    expect(detectTransfers([out, inflow], names, [linked])).toEqual({
      create: [],
      change: [
        {
          id: linked.id,
          status: 'dissolved',
          decidedBy: 'source-changed',
          evidence: linked.evidence,
        },
      ],
    });
  });

  it('links a proposal once it becomes unique, and dissolves one no longer found', () => {
    const out = tx('checking', '-1000', '2026-11-10', {
      description: 'Transfer',
    });
    const inflow = tx('savings', '1000', '2026-11-10');
    const gone = tx('card', '-700', '2026-11-10');
    const goneIn = tx('savings', '700', '2026-11-10', { status: 'removed' });
    const proposal = match(out, inflow, 'proposed');
    const stale = match(gone, goneIn, 'proposed');
    const result = detectTransfers([out, inflow, gone, goneIn], names, [
      proposal,
      stale,
    ]);
    expect(result.create).toEqual([]);
    expect(result.change).toEqual([
      expect.objectContaining({ id: proposal.id, status: 'linked' }),
      expect.objectContaining({ id: stale.id, status: 'dissolved' }),
    ]);
  });

  it('matches a dissolved pair again when its sides pair once more', () => {
    const out = tx('checking', '-1000', '2026-11-10', {
      description: 'Transfer',
    });
    const inflow = tx('savings', '1000', '2026-11-10');
    const dissolved = match(out, inflow, 'dissolved');
    expect(detectTransfers([out, inflow], names, [dissolved]).change).toEqual([
      expect.objectContaining({ id: dissolved.id, status: 'linked' }),
    ]);
  });
});
