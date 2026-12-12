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

  it('keeps an automatic link, turns it back into a proposal when a second purchase appears, and dissolves one that no longer pairs', () => {
    const bought = purchase('8000', '2026-11-01');
    const back = refund('8000', '2026-11-05');
    const linked = match(bought, back, 'linked');
    const first = detectRefunds([bought, back], [linked]);
    expect(first.create).toEqual([]);
    expect(first.change).toEqual([
      expect.objectContaining({ id: linked.id, status: 'linked' }),
    ]);
    const another = purchase('8000', '2026-11-03');
    const second = detectRefunds([bought, another, back], [linked]);
    expect(second.change).toEqual([
      expect.objectContaining({ id: linked.id, status: 'proposed' }),
    ]);
    expect(second.create).toEqual([]);
    const third = detectRefunds([bought], [linked]);
    expect(third.change).toEqual([
      expect.objectContaining({ id: linked.id, status: 'dissolved' }),
    ]);
  });
});
