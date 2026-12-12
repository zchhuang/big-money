import type { Counterparty, FinancialTransaction } from '#financial/models';

import { detectRefunds, shareOf } from './detect';
import type { RefundMatch } from './models';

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
const shop: Counterparty = {
  name: 'Fixture Shop',
  kind: 'merchant',
  entityId: 'entity-shop',
};
const cafe: Counterparty = { name: 'Fixture Cafe', kind: 'merchant' };
const friend: Counterparty = { name: 'Test Person', kind: 'person' };
function purchase(minor: string, date: string, patch = {}) {
  return tx('card', `-${minor}`, date, { counterparty: shop, ...patch });
}
function refund(minor: string, date: string, patch = {}) {
  return tx('card', minor, date, {
    counterparty: shop,
    refundHint: true,
    ...patch,
  });
}
function match(
  bought: FinancialTransaction,
  inflow: FinancialTransaction,
  status: RefundMatch['status'],
  patch: Partial<RefundMatch> = {},
): RefundMatch {
  return {
    id: `match-${bought.id}-${inflow.id}`,
    kind: 'refund',
    purchaseTransactionId: bought.id,
    inflowTransactionId: inflow.id,
    status,
    decidedBy: 'automatic',
    evidence: {
      amount: inflow.amount,
      purchaseAmount: bought.amount,
      share: 1,
      dateGapDays: 0,
      signals: [],
      unique: true,
    },
    revision: 1,
    ...patch,
  };
}
// Orders rows by their first column, a match ID.
function byFirst(a: readonly unknown[], b: readonly unknown[]) {
  return String(a[0]).localeCompare(String(b[0]));
}
function found(result: ReturnType<typeof detectRefunds>) {
  return result.create.map(c => [
    c.kind,
    c.purchaseTransactionId,
    c.inflowTransactionId,
    c.status,
  ]);
}

describe('shareOf', () => {
  it.each([
    ['all of it', 8000n, -8000n, 1],
    ['half', 4000n, -8000n, 2],
    ['a third, rounded down', 3333n, -10000n, 3],
    ['a third, rounded up', 3334n, -10000n, 3],
    ['a sixth', 1000n, -6000n, 6],
    ['a seventh is just a part', 1000n, -7000n, 0],
    ['another part', 2500n, -8000n, 0],
  ])('reads %s', (_name, inflow, bought, share) => {
    expect(shareOf(inflow, bought)).toBe(share);
  });
  it('refuses more than the purchase', () => {
    expect(shareOf(8001n, -8000n)).toBeNull();
  });
});

describe('detectRefunds', () => {
  it('links a whole refund at the same merchant, in the same account, that calls itself one', () => {
    const bought = purchase('8000', '2026-11-01');
    const back = refund('8000', '2026-11-20');
    const result = detectRefunds([bought, back], []);
    expect(found(result)).toEqual([['refund', bought.id, back.id, 'linked']]);
    expect(result.create[0].evidence).toMatchObject({
      share: 1,
      dateGapDays: 19,
      signals: ['same-counterparty', 'refund-word', 'same-account'],
      unique: true,
    });
  });

  it('matches the merchant by its ID before its name', () => {
    const bought = purchase('8000', '2026-11-01', {
      counterparty: { ...shop, name: 'FIXTURE SHOP #12' },
    });
    const back = refund('8000', '2026-11-03');
    expect(found(detectRefunds([bought, back], []))).toEqual([
      ['refund', bought.id, back.id, 'linked'],
    ]);
    const other = refund('8000', '2026-11-03', {
      counterparty: { ...shop, entityId: 'entity-other' },
    });
    expect(found(detectRefunds([bought, other], []))).toEqual([]);
  });

  it('matches by name, ignoring case and spacing, when an ID is missing', () => {
    const bought = purchase('1250', '2026-11-01', {
      counterparty: { name: 'fixture  cafe', kind: 'merchant' },
    });
    const back = refund('1250', '2026-11-02', { counterparty: cafe });
    expect(found(detectRefunds([bought, back], []))).toEqual([
      ['refund', bought.id, back.id, 'linked'],
    ]);
  });

  it.each([
    ['a partial refund', { minor: '3000' }],
    ['a refund to another account', { accountId: 'checking' }],
    ['a refund that does not call itself one', { refundHint: undefined }],
  ])('proposes %s instead of linking it', (_name, patch) => {
    const bought = purchase('8000', '2026-11-01');
    const {
      minor = '8000',
      accountId = 'card',
      ...rest
    } = patch as {
      minor?: string;
      accountId?: string;
    };
    const back = refund(minor, '2026-11-05', { accountId, ...rest });
    expect(found(detectRefunds([bought, back], []))).toEqual([
      ['refund', bought.id, back.id, 'proposed'],
    ]);
  });

  it('proposes, never links, a refund with two purchases it could belong to', () => {
    const first = purchase('8000', '2026-11-01');
    const second = purchase('8000', '2026-11-10');
    const back = refund('8000', '2026-11-12');
    const result = detectRefunds([first, second, back], []);
    // The nearer purchase, for review.
    expect(found(result)).toEqual([['refund', second.id, back.id, 'proposed']]);
    expect(result.create[0].evidence.unique).toBe(false);
  });

  it('proposes, never links, a refund with no counterparty that has one same-account purchase of its amount', () => {
    const bought = purchase('8450', '2026-11-01', { counterparty: undefined });
    const back = refund('8450', '2026-11-06', { counterparty: undefined });
    const result = detectRefunds([bought, back], []);
    expect(found(result)).toEqual([['refund', bought.id, back.id, 'proposed']]);
    expect(result.create[0].evidence).toMatchObject({
      share: 1,
      dateGapDays: 5,
      signals: ['refund-word', 'same-account'],
      unique: true,
    });
    // A purchase that names a merchant still counts.
    const named = purchase('8450', '2026-11-01');
    expect(found(detectRefunds([named, back], []))).toEqual([
      ['refund', named.id, back.id, 'proposed'],
    ]);
  });

  it.each([
    ['without a refund word', { refundHint: undefined }, false],
    ['in another account', { accountId: 'checking' }, false],
    ['of another amount', { minor: '4225' }, false],
    ['after 90 days', { date: '2026-01-31' }, false],
    ['with two purchases of its amount', {}, true],
  ])(
    'leaves a refund with no counterparty to Pays back… %s',
    (_name, patch, twoPurchases) => {
      const bought = purchase('8450', '2025-11-01', {
        counterparty: undefined,
      });
      const rows = [bought];
      if (twoPurchases) {
        rows.push(purchase('8450', '2025-11-03', { counterparty: undefined }));
      }
      const {
        minor = '8450',
        accountId = 'card',
        date = '2025-11-06',
        ...rest
      } = patch as { minor?: string; accountId?: string; date?: string };
      const back = refund(minor, date, {
        counterparty: undefined,
        accountId,
        ...rest,
      });
      expect(found(detectRefunds([...rows, back], []))).toEqual([]);
    },
  );

  it('keeps a refund with no counterparty within the purchase and away from transfers', () => {
    const bought = purchase('8450', '2026-11-01', { counterparty: undefined });
    const back = refund('8450', '2026-11-06', { counterparty: undefined });
    // A purchase in a live transfer match is not a candidate.
    expect(
      found(detectRefunds([bought, back], [], new Set([bought.id]))),
    ).toEqual([]);
    // Nor is one the user's own match has already paid back in full.
    const earlier = refund('8450', '2026-11-03', { counterparty: undefined });
    const result = detectRefunds(
      [bought, earlier, back],
      [match(bought, earlier, 'linked', { decidedBy: 'user' })],
    );
    expect(found(result)).toEqual([]);
    expect(result.change).toEqual([]);
  });

  it('never proposes again a refund with no counterparty the user said was not one', () => {
    const bought = purchase('8450', '2026-11-01', { counterparty: undefined });
    const back = refund('8450', '2026-11-06', { counterparty: undefined });
    const result = detectRefunds(
      [bought, back],
      [match(bought, back, 'rejected', { decidedBy: 'user' })],
    );
    expect(result).toEqual({ create: [], change: [] });
  });

  it('looks back 90 days for a refund, and only backwards', () => {
    const bought = purchase('8000', '2026-08-01');
    expect(
      found(detectRefunds([bought, refund('8000', '2026-10-30')], [])),
    ).toHaveLength(1);
    expect(
      found(detectRefunds([bought, refund('8000', '2026-10-31')], [])),
    ).toEqual([]);
    expect(
      found(detectRefunds([bought, refund('8000', '2026-07-31')], [])),
    ).toEqual([]);
  });

  it('ignores pending, unverified and transfer rows', () => {
    const bought = purchase('8000', '2026-11-01');
    expect(
      found(
        detectRefunds(
          [bought, refund('8000', '2026-11-02', { status: 'pending' })],
          [],
        ),
      ),
    ).toEqual([]);
    expect(
      found(
        detectRefunds(
          [
            bought,
            refund('8000', '2026-11-02', { verification: 'unverified' }),
          ],
          [],
        ),
      ),
    ).toEqual([]);
    const back = refund('8000', '2026-11-02');
    expect(
      found(detectRefunds([bought, back], [], new Set([back.id]))),
    ).toEqual([]);
    const payment = purchase('8000', '2026-11-01', { transferHint: true });
    expect(found(detectRefunds([payment, back], []))).toEqual([]);
  });

  it('proposes a repayment from a person of the whole purchase or an even share, up to a sixth', () => {
    const dinner = tx('card', '-12000', '2026-11-01', { counterparty: cafe });
    for (const [minor, share] of [
      ['12000', 1],
      ['6000', 2],
      ['4000', 3],
      ['2000', 6],
    ] as const) {
      const back = tx('checking', minor, '2026-11-15', {
        counterparty: friend,
      });
      const result = detectRefunds([dinner, back], []);
      expect(found(result)).toEqual([
        ['reimbursement', dinner.id, back.id, 'proposed'],
      ]);
      expect(result.create[0].evidence.share).toBe(share);
    }
    for (const minor of ['1714', '2500']) {
      const back = tx('checking', minor, '2026-11-15', {
        counterparty: friend,
      });
      expect(found(detectRefunds([dinner, back], []))).toEqual([]);
    }
  });

  it('looks back 60 days for a repayment, and never pairs a merchant that is not the purchase', () => {
    const dinner = tx('card', '-6000', '2026-09-01', { counterparty: cafe });
    const late = tx('checking', '3000', '2026-11-01', { counterparty: friend });
    expect(found(detectRefunds([dinner, late], []))).toEqual([]);
    const other = tx('checking', '3000', '2026-09-05', {
      counterparty: { name: 'Other Shop', kind: 'merchant' },
    });
    expect(found(detectRefunds([dinner, other], []))).toEqual([]);
  });

  it('lets several repayments share one purchase, up to its amount', () => {
    const dinner = tx('card', '-12000', '2026-11-01', { counterparty: cafe });
    const backs = ['a', 'b', 'c', 'd', 'e'].map(name =>
      tx('checking', '3000', '2026-11-05', {
        counterparty: { name: `Test Person ${name}`, kind: 'person' },
      }),
    );
    const result = detectRefunds([dinner, ...backs], []);
    // Four quarters make the whole dinner; a fifth does not fit.
    expect(result.create).toHaveLength(4);
  });

  it('never matches a rejected pair again, and never links an inflow the user unmatched', () => {
    const bought = purchase('8000', '2026-11-01');
    const back = refund('8000', '2026-11-05');
    expect(
      found(detectRefunds([bought, back], [match(bought, back, 'rejected')])),
    ).toEqual([]);
    const again = purchase('8000', '2026-11-02');
    const result = detectRefunds(
      [bought, again, back],
      [match(bought, back, 'rejected', { decidedBy: 'user' })],
    );
    expect(found(result)).toEqual([['refund', again.id, back.id, 'proposed']]);
  });

  it("keeps the user's match while its rows still pair, and dissolves it when they do not", () => {
    const bought = purchase('8000', '2026-11-01');
    const back = tx('checking', '2000', '2026-12-30', { counterparty: friend });
    const mine = match(bought, back, 'linked', {
      decidedBy: 'user',
      kind: 'reimbursement',
    });
    // Outside the window, but the user chose it.
    expect(detectRefunds([bought, back], [mine])).toEqual({
      create: [],
      change: [],
    });
    expect(
      detectRefunds([bought, { ...back, status: 'removed' }], [mine]).change,
    ).toEqual([expect.objectContaining({ id: mine.id, status: 'dissolved' })]);
  });

  it('keeps an automatic link, even when a second purchase appears, and dissolves one that no longer pairs', () => {
    const bought = purchase('8000', '2026-11-01');
    const back = refund('8000', '2026-11-05');
    const linked = match(bought, back, 'linked');
    const first = detectRefunds([bought, back], [linked]);
    expect(first.create).toEqual([]);
    expect(first.change).toEqual([
      expect.objectContaining({ id: linked.id, status: 'linked' }),
    ]);
    // The budget has applied it: a purchase read later does not undo it.
    const another = purchase('8000', '2026-11-03');
    const second = detectRefunds([bought, another, back], [linked]);
    expect(second.change).toEqual([
      expect.objectContaining({ id: linked.id, status: 'linked' }),
    ]);
    expect(second.create).toEqual([]);
    const third = detectRefunds([bought], [linked]);
    expect(third.change).toEqual([
      expect.objectContaining({ id: linked.id, status: 'dissolved' }),
    ]);
  });

  it('keeps an automatic refund linked when a later inflow from the shop appears, and matches that inflow elsewhere or nowhere', () => {
    const bought = purchase('3000', '2026-11-01');
    const back = refund('3000', '2026-11-05');
    const linked = match(bought, back, 'linked', {
      evidence: {
        amount: back.amount,
        purchaseAmount: bought.amount,
        share: 1,
        dateGapDays: 4,
        signals: ['same-counterparty', 'refund-word', 'same-account'],
        unique: true,
      },
    });
    const credit = refund('500', '2026-12-01');
    // The purchase is paid back in full: the credit is no candidate for it.
    expect(detectRefunds([bought, back, credit], [linked])).toEqual({
      create: [],
      change: [],
    });
    // Another purchase at the shop with room for it takes it.
    const other = purchase('1000', '2026-11-10');
    const result = detectRefunds([bought, back, other, credit], [linked]);
    expect(result.change).toEqual([]);
    expect(found(result)).toEqual([
      ['refund', other.id, credit.id, 'proposed'],
    ]);
  });

  it("dissolves a purchase's proposals once the user's links pay it back in full", () => {
    const bought = purchase('10000', '2026-11-01');
    const r1 = refund('6000', '2026-11-05', { refundHint: false });
    const r2 = refund('4000', '2026-11-06', { refundHint: false });
    const r3 = tx('checking', '10000', '2026-11-07', {
      counterparty: { name: 'Test Person C', kind: 'person' },
    });
    const p1 = match(bought, r1, 'proposed');
    const p2 = match(bought, r2, 'proposed');
    const mine = match(bought, r3, 'linked', {
      decidedBy: 'user',
      kind: 'reimbursement',
    });
    const result = detectRefunds([bought, r1, r2, r3], [p1, p2, mine]);
    expect(result.create).toEqual([]);
    expect(result.change.map(c => [c.id, c.status]).sort(byFirst)).toEqual(
      [
        [p1.id, 'dissolved'],
        [p2.id, 'dissolved'],
      ].sort(byFirst),
    );
  });

  it("when a purchase is revised down, takes back the user's newest links until the rest fit, and reviews again those that still can", () => {
    // Revised from 70.00 to 50.00 after the user linked three refunds.
    const bought = purchase('5000', '2026-11-01');
    const oldest = refund('3000', '2026-11-05', { refundHint: false });
    const middle = refund('2500', '2026-11-06', { refundHint: false });
    const newest = refund('1500', '2026-11-07', { refundHint: false });
    const user = { decidedBy: 'user' as const };
    const [m1, m2, m3] = [oldest, middle, newest].map(inflow =>
      match(bought, inflow, 'linked', user),
    );
    const result = detectRefunds(
      [bought, oldest, middle, newest],
      [m1, m2, m3],
    );
    expect(result.create).toEqual([]);
    expect(
      result.change.map(c => [c.id, c.status, c.decidedBy]).sort(byFirst),
    ).toEqual(
      [
        // 30.00 + 25.00 is still over 50.00, so both newer links go; 15.00
        // fits what is left and is proposed again, 25.00 does not.
        [m2.id, 'dissolved', 'source-changed'],
        [m3.id, 'proposed', 'source-changed'],
      ].sort(byFirst),
    );
  });
});
