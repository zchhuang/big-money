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
  it('leaves rows a linked refund holds', () => {
    const out = tx('checking', '-50000', '2026-11-10', {
      description: 'Online transfer to savings',
    });
    const inflow = tx('savings', '50000', '2026-11-12', {
      description: 'Transfer from checking',
    });
    expect(
      detectTransfers(
        [out, inflow],
        names,
        [],
        undefined,
        new Set([inflow.id]),
      ),
    ).toEqual({ create: [], change: [] });
  });

  it('links a unique pair the description calls a transfer', () => {
    const out = tx('checking', '-50000', '2026-11-10', {
      description: 'Online transfer to savings',
    });
    const inflow = tx('savings', '50000', '2026-11-12', {
      description: 'Transfer from checking',
    });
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
    [
      'the source category on both sides',
      { transferHint: true },
      { transferHint: true },
      ['source-category'],
    ],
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
    const other = tx('card', '1000', '2026-11-12', { description: 'Payment' });
    const result = detectTransfers([out, rejectedIn, other], names, [
      match(out, rejectedIn, 'rejected', { decidedBy: 'source-changed' }),
    ]);
    expect(result.create).toEqual([
      expect.objectContaining({
        inTransactionId: other.id,
        status: 'linked',
      }),
    ]);
    expect(result.change).toEqual([]);
  });

  it('keeps a link the user confirmed while its sides still pair, even when a new candidate arrives', () => {
    const out = tx('checking', '-1000', '2026-11-10');
    const inflow = tx('savings', '1000', '2026-11-10');
    const rival = tx('card', '1000', '2026-11-10');
    expect(
      detectTransfers([out, inflow, rival], names, [
        match(out, inflow, 'linked', { decidedBy: 'user' }),
      ]),
    ).toEqual({ create: [], change: [] });
  });

  it('turns an automatic link back into a proposal when another row also fits', () => {
    const out = tx('checking', '-1000', '2026-11-10', {
      description: 'Transfer',
    });
    const inflow = tx('savings', '1000', '2026-11-12', {
      description: 'Transfer',
    });
    // Posts later and nearer in date: it must not take the link's place.
    const rival = tx('card', '1000', '2026-11-10', { description: 'Payment' });
    const linked = match(out, inflow, 'linked');
    expect(detectTransfers([out, inflow, rival], names, [linked])).toEqual({
      create: [],
      change: [
        {
          id: linked.id,
          status: 'proposed',
          decidedBy: 'automatic',
          evidence: {
            amount: out.amount,
            dateGapDays: 2,
            signals: ['description'],
            unique: false,
          },
        },
      ],
    });
  });

  it('moves a proposal to a nearer partner that posts later', () => {
    const out = tx('checking', '-1000', '2026-11-10');
    const far = tx('savings', '1000', '2026-11-14');
    const near = tx('card', '1000', '2026-11-10');
    const stale = match(out, far, 'proposed');
    const result = detectTransfers([out, far, near], names, [stale]);
    expect(result.create).toEqual([
      expect.objectContaining({
        outTransactionId: out.id,
        inTransactionId: near.id,
        status: 'proposed',
      }),
    ]);
    expect(result.change).toEqual([
      expect.objectContaining({ id: stale.id, status: 'dissolved' }),
    ]);
  });

  it("only proposes a friend's repayment marked as a transfer and a card charge of the same amount", () => {
    // Plaid: TRANSFER_IN on the repayment, a dining category on the charge.
    const charge = tx('card', '-4500', '2026-11-12', {
      description: 'Fixture Bistro',
      transferHint: false,
    } as Partial<FinancialTransaction>);
    const repayment = tx('checking', '4500', '2026-11-10', {
      description: 'Zelle payment from a friend',
      transferHint: true,
    } as Partial<FinancialTransaction>);
    expect(detectTransfers([charge, repayment], names, []).create).toEqual([
      expect.objectContaining({ status: 'proposed' }),
    ]);
  });

  it.each([
    ['one side says transfer', { description: 'Payment' }, {}],
    [
      'a source says a side is no transfer',
      { transferHint: true },
      { description: 'Transfer', transferHint: false },
    ],
  ])('only proposes a unique pair when %s', (_case, outPatch, inPatch) => {
    const out = tx(
      'checking',
      '-1000',
      '2026-11-10',
      outPatch as Partial<FinancialTransaction>,
    );
    const inflow = tx(
      'savings',
      '1000',
      '2026-11-10',
      inPatch as Partial<FinancialTransaction>,
    );
    expect(detectTransfers([out, inflow], names, []).create).toEqual([
      expect.objectContaining({ status: 'proposed' }),
    ]);
  });

  it('only proposes a row the user unlinked, when it pairs with another', () => {
    const out = tx('checking', '-1000', '2026-11-10', {
      description: 'Transfer',
    });
    const undone = tx('savings', '1000', '2026-11-10', {
      description: 'Transfer',
    });
    const other = tx('card', '1000', '2026-11-11', { description: 'Payment' });
    expect(
      detectTransfers([out, undone, other], names, [
        match(out, undone, 'rejected', { decidedBy: 'user' }),
      ]).create,
    ).toEqual([
      expect.objectContaining({
        inTransactionId: other.id,
        status: 'proposed',
      }),
    ]);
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
    const inflow = tx('savings', '1000', '2026-11-10', {
      description: 'Transfer',
    });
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
    const inflow = tx('savings', '1000', '2026-11-10', {
      description: 'Transfer',
    });
    const dissolved = match(out, inflow, 'dissolved');
    expect(detectTransfers([out, inflow], names, [dissolved]).change).toEqual([
      expect.objectContaining({ id: dissolved.id, status: 'linked' }),
    ]);
  });

  describe('6 and 7 days apart, for a wallet', () => {
    const wallets = new Set(['venmo']);
    const walletNames = new Map([...names, ['venmo', 'Venmo']]);
    // A bank's Venmo debit, and the funding leg of a bank-funded payment.
    const debit = (date: string) =>
      tx('checking', '-4000', date, { description: 'VENMO PAYMENT' });
    const leg = (date: string) =>
      Object.assign(tx('venmo', '4000', date), { transferHint: true });
    const detect = (
      rows: FinancialTransaction[],
      matches: TransferMatch[] = [],
    ) => detectTransfers(rows, walletNames, matches, 5, new Set(), wallets);

    it('leaves a wide pair alone when a side has another wide pair, even one with a nearer candidate', () => {
      // d-p1 (7 days) is the only wide pair with no nearer candidate, but d
      // also pairs with p2 (6 days), and p1 with d2 (6 days).
      const p1 = leg('2026-11-02');
      const p2 = leg('2026-11-03');
      const d2 = debit('2026-11-08');
      const d = debit('2026-11-09');
      const { create } = detect([p1, p2, d2, d]);
      expect(
        create.map(c => [c.outTransactionId, c.inTransactionId, c.status]),
      ).toEqual([[d2.id, p2.id, 'linked']]);
    });

    it('turns a 6 or 7 day automatic link into a proposal when a nearer row arrives, and keeps the pair in review', () => {
      const p = leg('2026-11-02');
      const d = debit('2026-11-09');
      const first = detect([p, d]);
      expect(
        first.create.map(c => [
          c.outTransactionId,
          c.inTransactionId,
          c.status,
        ]),
      ).toEqual([[d.id, p.id, 'linked']]);
      const linked: TransferMatch = {
        id: 'match-wide',
        ...first.create[0],
        decidedBy: 'automatic',
        revision: 1,
      };
      // A nearer debit of the same amount arrives with the next sync.
      const nearer = debit('2026-11-04');
      const second = detect([p, d, nearer], [linked]);
      expect(second.create).toEqual([]);
      expect(second.change).toEqual([
        {
          id: linked.id,
          status: 'proposed',
          decidedBy: 'automatic',
          evidence: expect.objectContaining({ dateGapDays: 7, unique: false }),
        },
      ]);
      // The sync after that moves the proposal to the nearer debit, still
      // for the user to decide: nothing links on its own.
      const proposed = { ...linked, status: 'proposed' as const };
      const third = detect([p, d, nearer], [proposed]);
      expect(
        third.create.map(c => [
          c.outTransactionId,
          c.inTransactionId,
          c.status,
        ]),
      ).toEqual([[nearer.id, p.id, 'proposed']]);
      expect(third.change).toEqual([
        expect.objectContaining({ id: linked.id, status: 'dissolved' }),
      ]);
    });
  });
});
